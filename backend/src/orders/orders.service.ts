import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Order,
  OrderStatus,
  Prisma,
  StaffRole,
  TableStatus,
} from '@prisma/client';
import { PrismaService } from '../database';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SafeUser } from '../users/safe-user';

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
// Manager/Owner can additionally mark Served, Paid, and Cancelled." —
// Manager/Owner/SYSTEM_ADMIN may set any status the transitions map
// allows; Kitchen Staff is restricted to this subset of target statuses.
const KITCHEN_STAFF_ALLOWED_TARGETS = new Set<OrderStatus>([
  OrderStatus.ACCEPTED,
  OrderStatus.PREPARING,
  OrderStatus.READY,
]);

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

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeGateway: RealtimeGateway,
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
  }): Promise<OrderWithItems> {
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

    this.realtimeGateway.emitOrderCreated(order);

    return order;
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

    const allowedNext = ALLOWED_TRANSITIONS[order.status];
    if (!allowedNext.includes(newStatus)) {
      throw new ConflictException(
        `Cannot transition an order from ${order.status} to ${newStatus}`,
      );
    }

    if (
      actor.role === StaffRole.KITCHEN_STAFF &&
      !KITCHEN_STAFF_ALLOWED_TARGETS.has(newStatus)
    ) {
      throw new ForbiddenException(
        `Kitchen staff cannot set order status to ${newStatus}`,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.order.update({
        where: { id },
        data: { status: newStatus },
        include: { items: true },
      });

      await this.syncTableOccupancy(tx, order.tableId);

      return result;
    });

    this.realtimeGateway.emitOrderUpdated(updated);

    return updated;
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
