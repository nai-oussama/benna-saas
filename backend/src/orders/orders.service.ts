import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  Order,
  OrderStatus,
  OrderType,
  Prisma,
  StaffRole,
  TableStatus,
} from '@prisma/client';
import { PrismaService } from '../database';
import { RealtimePublisher } from '../realtime/realtime.publisher';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { SafeUser } from '../users/safe-user';
import { STAFF_ROLE_LABELS } from '../users/staff-roles';
import {
  CreateDeliveryOrderDto,
  DeliveryOrderItemDto,
} from './dto/create-delivery-order.dto';

// See "Status Transition Rules (MVP Decision)" — a small lookup table,
// not a state-machine library. Any transition not listed here is
// rejected. Note Cancelled only appears before Ready, matching "cancel
// only permitted before Ready" without any extra code to enforce it.
const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING]: [OrderStatus.ACCEPTED, OrderStatus.CANCELLED],
  [OrderStatus.ACCEPTED]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.READY, OrderStatus.CANCELLED],
  [OrderStatus.READY]: [OrderStatus.SERVED],
  [OrderStatus.SERVED]: [OrderStatus.PAID],
  [OrderStatus.PAID]: [],
  [OrderStatus.CANCELLED]: [],
};

// "Kitchen Staff can move Pending -> Accepted -> Preparing -> Ready.
// Manager/Owner can additionally mark Served, Paid, and Cancelled."
//
// A role listed here may only move an order to one of its target
// statuses; a role absent from the map (Manager, Owner, System Admin) may
// set anything the transitions table above allows. The two restricted
// roles are the two that work one end of the lifecycle each:
//
//   - Kitchen Staff own the pass: accept a ticket, cook it, call it ready.
//     They never touch an order after it leaves the kitchen.
//   - Servers own the floor: they carry a Ready order out (Served) and
//     settle up afterwards (Paid). Paid is included deliberately — the
//     waiter who brought the food is the one the table hands payment to,
//     and without it every table would sit Occupied until a manager
//     happened to notice (Table.status is derived from active orders).
//     Neither role can cancel: refusing an order is a management call.
const ROLE_ALLOWED_TARGETS: Partial<
  Record<StaffRole, ReadonlySet<OrderStatus>>
> = {
  [StaffRole.KITCHEN_STAFF]: new Set([
    OrderStatus.ACCEPTED,
    OrderStatus.PREPARING,
    OrderStatus.READY,
  ]),
  [StaffRole.SERVER]: new Set([OrderStatus.SERVED, OrderStatus.PAID]),
};

// "Kitchen sees: Pending orders, Preparing orders, Ready orders" — Accepted
// is included too since it's the real intermediate state between them in
// the transitions map; the frontend groups it visually as it sees fit.
const KITCHEN_QUEUE_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
];

const ACTIVE_TABLE_STATUSES: OrderStatus[] = Object.values(OrderStatus).filter(
  (status) => status !== OrderStatus.PAID && status !== OrderStatus.CANCELLED,
);

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

interface RequestedLine {
  quantity: number;
  notes: string | null;
}

/**
 * Collapses repeats of the same menu item into one line, summing the
 * quantities. Notes from the first occurrence that carries any win — an
 * arbitrary rule, but a deterministic one, and merging note text would
 * produce instructions nobody wrote.
 */
function mergeRequestedItems(
  items: DeliveryOrderItemDto[],
): Map<string, RequestedLine> {
  const merged = new Map<string, RequestedLine>();

  for (const item of items) {
    const existing = merged.get(item.menuItemId);
    const notes = item.notes?.trim() || null;

    if (existing) {
      existing.quantity += item.quantity;
      existing.notes = existing.notes ?? notes;
    } else {
      merged.set(item.menuItemId, { quantity: item.quantity, notes });
    }
  }

  return merged;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimePublisher: RealtimePublisher,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  // Built entirely from the customer's own cart — there is no
  // client-submitted item list or total (see schema docs). The cart is
  // cleared and Table.status resynced in the same transaction as the
  // order create, so a crash partway through can't leave the cart
  // "double-spent" or the table's occupancy flag stale.
  async createFromCart(session: {
    sessionId: string;
    restaurantId: string;
    tableId: string;
    qrToken: string;
  }): Promise<OrderWithItems> {
    // The session must still match the code that opened it.
    //
    // Regenerating a table's QR is the only remedy staff have when one
    // has been photographed, posted, or walked off with — and it used to
    // stop new scans while doing nothing to sessions already open, which
    // kept ordering to that table for the rest of the cookie's four
    // hours. That is precisely the window the person regenerating it is
    // trying to close, so the check belongs here, on the action with a
    // real-world consequence, rather than on every menu page view.
    await this.assertSessionMatchesTable(session);

    // Taking an order is the paid product, so an unpaid restaurant stops
    // taking them. Checked here rather than in SubscriptionGuard because
    // this caller is a diner with a session cookie, not a staff token —
    // the guard has no restaurantId to read. Everything already placed
    // stays visible and workable; only new orders stop.
    await this.subscriptions.assertServable(session.restaurantId);

    const cartItems = await this.prisma.cartItem.findMany({
      where: { customerSessionId: session.sessionId },
      include: { menuItem: true },
    });

    if (cartItems.length === 0) {
      throw new BadRequestException('Cart is empty');
    }

    const unavailable = cartItems.filter(
      (item) => !item.menuItem.available || item.menuItem.deletedAt !== null,
    );
    if (unavailable.length > 0) {
      throw new ConflictException(
        `These items are no longer available: ${unavailable
          .map((item) => item.menuItem.name)
          .join(', ')}`,
      );
    }

    let total = new Prisma.Decimal(0);
    for (const item of cartItems) {
      total = total.plus(item.menuItem.price.times(item.quantity));
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          restaurantId: session.restaurantId,
          tableId: session.tableId,
          customerSessionId: session.sessionId,
          status: OrderStatus.PENDING,
          total,
          items: {
            create: cartItems.map((item) => ({
              menuItemId: item.menuItemId,
              name: item.menuItem.name,
              price: item.menuItem.price,
              quantity: item.quantity,
              notes: item.notes,
            })),
          },
        },
        include: { items: true },
      });

      await tx.cartItem.deleteMany({
        where: { customerSessionId: session.sessionId },
      });

      await this.syncTableOccupancy(tx, session.tableId);

      return created;
    });

    this.realtimePublisher.emitOrderCreated(order);

    return order;
  }

  /**
   * A delivery order from the public listing: no QR scan, no session, no
   * table. The only thing the client is trusted for is *which* items and
   * how many — names and prices are read from the menu here, the same
   * price-snapshotting discipline as the dine-in path, so a forged price
   * in the request body has nothing to attach to.
   *
   * Guarded on the restaurant's own delivery choice: a restaurant listed
   * as showcase-only must not be reachable for delivery just because
   * someone kept the URL, so this re-checks deliveryEnabled server-side
   * rather than trusting that the button was hidden in the UI.
   */
  async createDeliveryOrder(
    restaurantId: string,
    dto: CreateDeliveryOrderDto,
  ): Promise<OrderWithItems> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, deliveryEnabled: true },
    });

    if (!restaurant) {
      throw new NotFoundException(`Restaurant ${restaurantId} not found`);
    }

    if (!restaurant.deliveryEnabled) {
      throw new ConflictException(
        'This restaurant is not taking delivery orders',
      );
    }

    // Same rule as the dine-in path, and the same reason it can't live
    // in the guard: this route is @Public().
    await this.subscriptions.assertServable(restaurantId);

    // Merged before anything else so the same item added twice arrives as
    // one line of quantity 2 — two rows for one menu item would print as
    // two separate tickets in the kitchen.
    const requested = mergeRequestedItems(dto.items);

    const menuItems = await this.prisma.menuItem.findMany({
      where: {
        id: { in: [...requested.keys()] },
        restaurantId,
        available: true,
        deletedAt: null,
      },
    });

    // One lookup covers all three failure modes at once — an id from
    // another restaurant's menu, an item marked unavailable, and one
    // that's been deleted are all simply "not in the result set". The
    // response says only that the item isn't orderable, never which of
    // the three it was: whether a given UUID exists on some other
    // restaurant's menu isn't a stranger's business.
    if (menuItems.length !== requested.size) {
      throw new ConflictException(
        'Some items are no longer available. Refresh the menu and try again.',
      );
    }

    let total = new Prisma.Decimal(0);
    for (const menuItem of menuItems) {
      const line = requested.get(menuItem.id);
      if (line) {
        total = total.plus(menuItem.price.times(line.quantity));
      }
    }

    const order = await this.prisma.order.create({
      data: {
        restaurantId,
        // No table and no session: this customer never scanned anything.
        tableId: null,
        customerSessionId: null,
        type: OrderType.DELIVERY,
        customerName: dto.customerName.trim(),
        customerPhone: dto.customerPhone.trim(),
        deliveryAddress: dto.deliveryAddress.trim(),
        status: OrderStatus.PENDING,
        total,
        items: {
          create: menuItems.map((menuItem) => ({
            menuItemId: menuItem.id,
            name: menuItem.name,
            price: menuItem.price,
            quantity: requested.get(menuItem.id)?.quantity ?? 1,
            notes: requested.get(menuItem.id)?.notes ?? null,
          })),
        },
      },
      include: { items: true },
    });

    // Same event as a dine-in order: it lands in the kitchen queue and on
    // the orders board without either of them needing to know how it got
    // there. No table occupancy to sync — there's no table.
    this.realtimePublisher.emitOrderCreated(order);

    return order;
  }

  /**
   * Refuses a session whose table has been rotated, deleted, or moved to
   * another restaurant since the scan.
   *
   * All three collapse into one lookup on purpose, and all three answer
   * the same way: a diner cannot act on this from their side, and the
   * only useful instruction is to scan again. `qrToken` is part of the
   * WHERE rather than compared afterwards — the same "never fetch by id
   * then check" discipline the tenant-scoped services use.
   */
  private async assertSessionMatchesTable(session: {
    restaurantId: string;
    tableId: string;
    qrToken: string;
  }): Promise<void> {
    const table = await this.prisma.table.findFirst({
      where: {
        id: session.tableId,
        restaurantId: session.restaurantId,
        qrToken: session.qrToken,
      },
      select: { id: true },
    });

    if (!table) {
      throw new UnauthorizedException(
        'This table’s QR code has changed. Please scan it again.',
      );
    }
  }

  // Staff list, optionally filtered by status — the general order
  // history/browsing view. Most recent first.
  findAll(restaurantId: string, statuses?: OrderStatus[]): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: {
        restaurantId,
        ...(statuses && statuses.length > 0
          ? { status: { in: statuses } }
          : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Kitchen Dashboard: oldest first (FIFO prep queue), fixed to the
  // kitchen-relevant statuses regardless of any ?status= the general
  // list endpoint supports.
  findKitchenQueue(restaurantId: string): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { restaurantId, status: { in: KITCHEN_QUEUE_STATUSES } },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  // Filters by id AND restaurantId together — see "Multi-Tenant Isolation
  // Strategy". Never "find by id, then check restaurantId after".
  async findOneOrThrow(
    restaurantId: string,
    id: string,
  ): Promise<OrderWithItems> {
    const order = await this.prisma.order.findFirst({
      where: { id, restaurantId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundException(`Order ${id} not found`);
    }

    return order;
  }

  // Customer-facing: "a session cannot fetch an order it didn't create" —
  // scoped by customerSessionId, the same discipline as staff
  // tenant-scoping applied to a session instead of a restaurantId.
  findAllForSession(customerSessionId: string): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { customerSessionId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOneForSession(
    customerSessionId: string,
    id: string,
  ): Promise<OrderWithItems> {
    const order = await this.prisma.order.findFirst({
      where: { id, customerSessionId },
      include: { items: true },
    });

    if (!order) {
      throw new NotFoundException(`Order ${id} not found`);
    }

    return order;
  }

  async updateStatus(
    restaurantId: string,
    id: string,
    newStatus: OrderStatus,
    actor: SafeUser,
  ): Promise<OrderWithItems> {
    const order = await this.findOneOrThrow(restaurantId, id);

    // Checked ahead of the generic transition rule because it's the one
    // rejection worth explaining rather than merely refusing. Someone
    // asking to serve an order that has already gone out is usually
    // standing there holding a second copy of it — "Cannot transition an
    // order from SERVED to SERVED" tells them nothing, while the name of
    // the colleague who already took it tells them exactly what happened.
    //
    // This is the everyday shape of a double-serve: not two taps in the
    // same millisecond, but two servers a few seconds apart. The
    // compare-and-set below covers the genuinely simultaneous case; this
    // covers the common one.
    if (
      newStatus === OrderStatus.SERVED &&
      order.status !== OrderStatus.READY
    ) {
      if (
        order.status === OrderStatus.SERVED ||
        order.status === OrderStatus.PAID
      ) {
        throw await this.alreadyServedError(this.prisma, restaurantId, id);
      }
    }

    const allowedNext = ALLOWED_TRANSITIONS[order.status];
    if (!allowedNext.includes(newStatus)) {
      throw new ConflictException(
        `Cannot transition an order from ${order.status} to ${newStatus}`,
      );
    }

    const allowedForRole = ROLE_ALLOWED_TARGETS[actor.role];
    if (allowedForRole && !allowedForRole.has(newStatus)) {
      throw new ForbiddenException(
        `${STAFF_ROLE_LABELS[actor.role]} cannot set order status to ${newStatus}`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Compare-and-set on the status we just read, not a plain update by
      // id. This is what stops an order being served twice.
      //
      // Two servers both looking at the same Ready ticket will both pass
      // the transition check above — the check reads, and reads don't
      // lock. A bare `update({ where: { id } })` would then let both
      // writes land: two SERVED events, the second one's servedById
      // quietly overwriting the first, and no way afterwards to tell that
      // the food went out twice (or, worse, that each server assumed the
      // other had gone).
      //
      // Putting `status` in the WHERE makes the update itself the
      // arbiter. Postgres locks the row for the first writer; the second
      // blocks, then re-evaluates the WHERE against the now-committed row
      // and matches nothing. Exactly one caller gets count = 1 and
      // proceeds; the loser gets count = 0 and is told who beat them.
      const claimed = await tx.order.updateMany({
        where: { id, restaurantId, status: order.status },
        data: {
          status: newStatus,
          // Written in the same statement that wins the claim, so the
          // attribution can't disagree with the status.
          ...(newStatus === OrderStatus.SERVED
            ? { servedById: actor.id, servedAt: new Date() }
            : {}),
        },
      });

      if (claimed.count === 0) {
        throw await this.lostRaceError(tx, restaurantId, id, newStatus);
      }

      const result = await tx.order.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });

      // Delivery orders have no table to mark free or occupied.
      if (order.tableId) {
        await this.syncTableOccupancy(tx, order.tableId);
      }

      return result;
    });

    this.realtimePublisher.emitOrderUpdated(updated);

    return updated;
  }

  /**
   * Explains a lost compare-and-set to the staff member who lost it.
   *
   * Re-reads inside the same transaction, so it reports what the winner
   * actually committed rather than the stale value we started from. The
   * Served case gets its own wording because it's the one with a physical
   * consequence: a second waiter about to walk out with a duplicate plate
   * needs to read "Amina already took this to the table", not a generic
   * "cannot transition".
   */
  private async lostRaceError(
    tx: Prisma.TransactionClient,
    restaurantId: string,
    id: string,
    attempted: OrderStatus,
  ): Promise<Error> {
    if (attempted === OrderStatus.SERVED) {
      return this.alreadyServedError(tx, restaurantId, id);
    }

    const current = await tx.order.findFirst({
      where: { id, restaurantId },
      select: { status: true },
    });

    if (!current) {
      return new NotFoundException(`Order ${id} not found`);
    }

    return new ConflictException(
      `Someone else just moved this order to ${current.status}. Refresh and try again.`,
    );
  }

  /**
   * The "this already went out" message, naming the colleague who took
   * it. Shared by both routes into a double-serve — the sequential one
   * caught up front in updateStatus, and the simultaneous one caught by
   * the compare-and-set — so the two can't drift into saying different
   * things about the same situation.
   *
   * Takes the client to read through so the transaction path re-reads
   * inside its own transaction and sees what the winner committed.
   */
  private async alreadyServedError(
    client: Prisma.TransactionClient,
    restaurantId: string,
    id: string,
  ): Promise<Error> {
    const current = await client.order.findFirst({
      where: { id, restaurantId },
      include: { servedBy: { select: { name: true } } },
    });

    if (!current) {
      return new NotFoundException(`Order ${id} not found`);
    }

    return new ConflictException(
      current.servedBy
        ? `This order was already served by ${current.servedBy.name} — don't take it out again.`
        : "This order has already been served — don't take it out again.",
    );
  }

  // Recomputed from scratch rather than toggled, so it stays correct even
  // with multiple concurrent orders per table (e.g. two separate parties)
  // — see schema docs.
  private async syncTableOccupancy(
    tx: Prisma.TransactionClient,
    tableId: string,
  ): Promise<void> {
    const activeOrderCount = await tx.order.count({
      where: { tableId, status: { in: ACTIVE_TABLE_STATUSES } },
    });

    await tx.table.update({
      where: { id: tableId },
      data: {
        status: activeOrderCount > 0 ? TableStatus.OCCUPIED : TableStatus.FREE,
      },
    });
  }
}
