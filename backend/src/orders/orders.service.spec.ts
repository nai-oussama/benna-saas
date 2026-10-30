import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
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
import { OrdersService } from './orders.service';

const RESTAURANT_ID = 'restaurant-1';
const TABLE_ID = 'table-1';
const SESSION_ID = 'session-1';

function buildUser(overrides: Partial<SafeUser> = {}): SafeUser {
  return {
    id: 'user-1',
    restaurantId: RESTAURANT_ID,
    email: 'staff@example.test',
    name: 'Staff',
    role: StaffRole.MANAGER,
    emailVerifiedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'order-1',
    restaurantId: RESTAURANT_ID,
    tableId: TABLE_ID,
    customerSessionId: SESSION_ID,
    type: OrderType.DINE_IN,
    customerName: null,
    customerPhone: null,
    deliveryAddress: null,
    status: OrderStatus.PENDING,
    total: new Prisma.Decimal('17.00'),
    servedById: null,
    servedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildCartItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cart-item-1',
    customerSessionId: SESSION_ID,
    restaurantId: RESTAURANT_ID,
    menuItemId: 'menu-item-1',
    quantity: 2,
    notes: 'no onions',
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    menuItem: {
      id: 'menu-item-1',
      restaurantId: RESTAURANT_ID,
      categoryId: 'category-1',
      name: 'Burger',
      description: null,
      price: new Prisma.Decimal('8.50'),
      imageUrl: null,
      available: true,
      deletedAt: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    },
    ...overrides,
  };
}

function buildPrismaMock() {
  const tx = {
    order: {
      create: jest.fn(),
      count: jest.fn(),
      // Status changes go through a conditional updateMany (compare-and-set
      // on the current status), not a bare update by id — see
      // OrdersService.updateStatus. count: 1 is "we won the race"; tests
      // that exercise a lost race override it with 0.
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
    },
    cartItem: { deleteMany: jest.fn() },
    table: { update: jest.fn() },
  };

  const prisma = {
    cartItem: { findMany: jest.fn() },
    order: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    restaurant: { findUnique: jest.fn() },
    menuItem: { findMany: jest.fn() },
    // createFromCart re-reads the table to confirm the session's QR
    // token is still the current one (see assertSessionMatchesTable).
    // Defaults to "still valid" so the cases below stay about carts and
    // totals; the rotation path has its own e2e coverage in
    // qr-session-rotation.e2e-spec.ts.
    table: { findFirst: jest.fn().mockResolvedValue({ id: 'table-1' }) },
    $transaction: jest.fn((callback: (txArg: typeof tx) => unknown) =>
      callback(tx),
    ),
    __tx: tx,
  };

  return prisma;
}

function buildMenuItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'menu-item-1',
    restaurantId: RESTAURANT_ID,
    categoryId: 'category-1',
    name: 'Burger',
    description: null,
    price: new Prisma.Decimal('8.50'),
    imageUrl: null,
    available: true,
    deletedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function buildGatewayMock() {
  return {
    emitOrderCreated: jest.fn(),
    emitOrderUpdated: jest.fn(),
  };
}

/**
 * Entitled by default. These tests are about how an order is built, not
 * about billing, and every one of them would otherwise have to know that
 * order creation now asks whether the restaurant has paid. The refusal
 * path is asserted where it can be asserted honestly — against a real
 * expired subscription in test/subscriptions-access.e2e-spec.ts.
 */
function buildSubscriptionsMock() {
  return { assertServable: jest.fn().mockResolvedValue(undefined) };
}

describe('OrdersService', () => {
  const session = {
    sessionId: SESSION_ID,
    restaurantId: RESTAURANT_ID,
    tableId: TABLE_ID,
    qrToken: 'qr-token-1',
  };

  describe('createFromCart', () => {
    it('rejects an empty cart without starting a transaction', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findMany.mockResolvedValue([]);
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(service.createFromCart(session)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects when any cart item has become unavailable or been removed', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findMany.mockResolvedValue([
        buildCartItem({
          menuItem: { ...buildCartItem().menuItem, available: false },
        }),
      ]);
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(service.createFromCart(session)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('computes the total with Decimal arithmetic, snapshots items, clears the cart, and syncs table occupancy', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findMany.mockResolvedValue([
        buildCartItem({ quantity: 2 }), // 2 * 8.50 = 17.00
      ]);
      prisma.__tx.order.create.mockResolvedValue(
        buildOrder({ total: new Prisma.Decimal('17.00') }),
      );
      prisma.__tx.order.count.mockResolvedValue(1);
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      const result = await service.createFromCart(session);

      const [[createCall]] = prisma.__tx.order.create.mock.calls as [
        [
          {
            data: {
              total: Prisma.Decimal;
              restaurantId: string;
              tableId: string;
              customerSessionId: string;
              items: {
                create: {
                  menuItemId: string;
                  name: string;
                  price: Prisma.Decimal;
                  quantity: number;
                  notes: string;
                }[];
              };
            };
          },
        ],
      ];
      expect(createCall.data.total.toFixed(2)).toBe('17.00');
      expect(createCall.data.restaurantId).toBe(RESTAURANT_ID);
      expect(createCall.data.tableId).toBe(TABLE_ID);
      expect(createCall.data.customerSessionId).toBe(SESSION_ID);
      expect(createCall.data.items.create).toHaveLength(1);
      const [snapshottedItem] = createCall.data.items.create;
      expect(snapshottedItem.menuItemId).toBe('menu-item-1');
      expect(snapshottedItem.name).toBe('Burger');
      expect(snapshottedItem.price).toBeInstanceOf(Prisma.Decimal);
      expect(snapshottedItem.price.toFixed(2)).toBe('8.50');
      expect(snapshottedItem.quantity).toBe(2);
      expect(snapshottedItem.notes).toBe('no onions');

      expect(prisma.__tx.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { customerSessionId: SESSION_ID },
      });
      expect(prisma.__tx.table.update).toHaveBeenCalledWith({
        where: { id: TABLE_ID },
        data: { status: TableStatus.OCCUPIED },
      });
      expect(gateway.emitOrderCreated).toHaveBeenCalledWith(result);
    });
  });

  describe('createDeliveryOrder', () => {
    const deliveryDetails = {
      customerName: '  Yasmine  ',
      customerPhone: ' +213 555 01 02 03 ',
      deliveryAddress: ' 12 Rue Didouche Mourad ',
    };

    function buildDeliveryService(prisma: ReturnType<typeof buildPrismaMock>) {
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );
      return { service, gateway };
    }

    it('refuses a restaurant that has not switched delivery on', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue({
        id: RESTAURANT_ID,
        deliveryEnabled: false,
      });
      const { service } = buildDeliveryService(prisma);

      await expect(
        service.createDeliveryOrder(RESTAURANT_ID, {
          items: [{ menuItemId: 'menu-item-1', quantity: 1 }],
          ...deliveryDetails,
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.order.create).not.toHaveBeenCalled();
    });

    it('404s for a restaurant that does not exist', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue(null);
      const { service } = buildDeliveryService(prisma);

      await expect(
        service.createDeliveryOrder(RESTAURANT_ID, {
          items: [{ menuItemId: 'menu-item-1', quantity: 1 }],
          ...deliveryDetails,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects the order when any item is unavailable or from another menu', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue({
        id: RESTAURANT_ID,
        deliveryEnabled: true,
      });
      // Two requested, one returned — the query filters unavailable,
      // deleted and cross-restaurant items out identically.
      prisma.menuItem.findMany.mockResolvedValue([buildMenuItem()]);
      const { service } = buildDeliveryService(prisma);

      await expect(
        service.createDeliveryOrder(RESTAURANT_ID, {
          items: [
            { menuItemId: 'menu-item-1', quantity: 1 },
            { menuItemId: 'menu-item-2', quantity: 1 },
          ],
          ...deliveryDetails,
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.order.create).not.toHaveBeenCalled();
    });

    it('only ever queries available, non-deleted items of that restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue({
        id: RESTAURANT_ID,
        deliveryEnabled: true,
      });
      prisma.menuItem.findMany.mockResolvedValue([buildMenuItem()]);
      prisma.order.create.mockResolvedValue(buildOrder());
      const { service } = buildDeliveryService(prisma);

      await service.createDeliveryOrder(RESTAURANT_ID, {
        items: [{ menuItemId: 'menu-item-1', quantity: 1 }],
        ...deliveryDetails,
      });

      expect(prisma.menuItem.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['menu-item-1'] },
          restaurantId: RESTAURANT_ID,
          available: true,
          deletedAt: null,
        },
      });
    });

    it('prices the order from the menu, not from the request', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue({
        id: RESTAURANT_ID,
        deliveryEnabled: true,
      });
      prisma.menuItem.findMany.mockResolvedValue([
        buildMenuItem({ id: 'menu-item-1', price: new Prisma.Decimal('8.50') }),
        buildMenuItem({
          id: 'menu-item-2',
          name: 'Fries',
          price: new Prisma.Decimal('3.00'),
        }),
      ]);
      prisma.order.create.mockResolvedValue(buildOrder());
      const { service, gateway } = buildDeliveryService(prisma);

      await service.createDeliveryOrder(RESTAURANT_ID, {
        items: [
          { menuItemId: 'menu-item-1', quantity: 2 },
          { menuItemId: 'menu-item-2', quantity: 1 },
        ],
        ...deliveryDetails,
      });

      const [args] = prisma.order.create.mock.calls[0] as [
        Prisma.OrderCreateArgs,
      ];
      // 2 x 8.50 + 1 x 3.00 — no client-supplied figure anywhere.
      expect((args.data.total as Prisma.Decimal).toString()).toBe('20');
      expect(args.data.type).toBe(OrderType.DELIVERY);
      expect(args.data.tableId).toBeNull();
      expect(args.data.customerSessionId).toBeNull();
      // Contact details are trimmed before they reach the kitchen ticket.
      expect(args.data.customerName).toBe('Yasmine');
      expect(args.data.customerPhone).toBe('+213 555 01 02 03');
      expect(args.data.deliveryAddress).toBe('12 Rue Didouche Mourad');
      expect(gateway.emitOrderCreated).toHaveBeenCalled();
    });

    it('merges a repeated item into one line rather than two tickets', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue({
        id: RESTAURANT_ID,
        deliveryEnabled: true,
      });
      prisma.menuItem.findMany.mockResolvedValue([buildMenuItem()]);
      prisma.order.create.mockResolvedValue(buildOrder());
      const { service } = buildDeliveryService(prisma);

      await service.createDeliveryOrder(RESTAURANT_ID, {
        items: [
          { menuItemId: 'menu-item-1', quantity: 2 },
          { menuItemId: 'menu-item-1', quantity: 3, notes: 'no onions' },
        ],
        ...deliveryDetails,
      });

      const [args] = prisma.order.create.mock.calls[0] as [
        Prisma.OrderCreateArgs,
      ];
      const lines = (
        args.data.items as { create: { quantity: number; notes: string }[] }
      ).create;
      expect(lines).toHaveLength(1);
      expect(lines[0].quantity).toBe(5);
      expect(lines[0].notes).toBe('no onions');
      expect((args.data.total as Prisma.Decimal).toString()).toBe('42.5');
    });

    it('never touches table occupancy — a delivery order has no table', async () => {
      const prisma = buildPrismaMock();
      prisma.restaurant.findUnique.mockResolvedValue({
        id: RESTAURANT_ID,
        deliveryEnabled: true,
      });
      prisma.menuItem.findMany.mockResolvedValue([buildMenuItem()]);
      prisma.order.create.mockResolvedValue(buildOrder());
      const { service } = buildDeliveryService(prisma);

      await service.createDeliveryOrder(RESTAURANT_ID, {
        items: [{ menuItemId: 'menu-item-1', quantity: 1 }],
        ...deliveryDetails,
      });

      expect(prisma.__tx.table.update).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('filters by restaurant only when no status filter is given', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findMany.mockResolvedValue([]);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await service.findAll(RESTAURANT_ID);

      expect(prisma.order.findMany).toHaveBeenCalledWith({
        where: { restaurantId: RESTAURANT_ID },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      });
    });

    it('adds a status-in filter when statuses are given', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findMany.mockResolvedValue([]);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await service.findAll(RESTAURANT_ID, [OrderStatus.PENDING]);

      expect(prisma.order.findMany).toHaveBeenCalledWith({
        where: {
          restaurantId: RESTAURANT_ID,
          status: { in: [OrderStatus.PENDING] },
        },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      });
    });
  });

  it('findKitchenQueue fixes the status filter to Pending/Accepted/Preparing/Ready, oldest first', async () => {
    const prisma = buildPrismaMock();
    prisma.order.findMany.mockResolvedValue([]);
    const service = new OrdersService(
      prisma as unknown as PrismaService,
      buildGatewayMock() as unknown as RealtimePublisher,
      buildSubscriptionsMock() as unknown as SubscriptionsService,
    );

    await service.findKitchenQueue(RESTAURANT_ID);

    expect(prisma.order.findMany).toHaveBeenCalledWith({
      where: {
        restaurantId: RESTAURANT_ID,
        status: {
          in: [
            OrderStatus.PENDING,
            OrderStatus.ACCEPTED,
            OrderStatus.PREPARING,
            OrderStatus.READY,
          ],
        },
      },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });
  });

  describe('findOneOrThrow', () => {
    it('throws NotFoundException for an order in a different restaurant', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(null);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.findOneOrThrow('other-restaurant', 'order-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findOneForSession', () => {
    it("throws NotFoundException for an order the session didn't create", async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(null);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.findOneForSession('other-session', 'order-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateStatus', () => {
    it('rejects a transition not in the allowed-transitions map', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.PENDING }),
      );
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.READY,
          buildUser(),
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects Cancelled once the order is past Ready (not in the map)', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.READY }),
      );
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.CANCELLED,
          buildUser(),
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('forbids Kitchen Staff from setting Served even though it would be a valid transition for a Manager', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.READY }),
      );
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.SERVED,
          buildUser({ role: StaffRole.KITCHEN_STAFF }),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('allows Kitchen Staff to move Pending -> Accepted', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.PENDING }),
      );
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(
        buildOrder({ status: OrderStatus.ACCEPTED }),
      );
      prisma.__tx.order.count.mockResolvedValue(1);
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      const result = await service.updateStatus(
        RESTAURANT_ID,
        'order-1',
        OrderStatus.ACCEPTED,
        buildUser({ role: StaffRole.KITCHEN_STAFF }),
      );

      expect(result.status).toBe(OrderStatus.ACCEPTED);
      expect(gateway.emitOrderUpdated).toHaveBeenCalledWith(result);
    });

    it('allows a Manager to mark Served -> Paid and resyncs table occupancy to FREE once no active orders remain', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.SERVED }),
      );
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(
        buildOrder({ status: OrderStatus.PAID }),
      );
      prisma.__tx.order.count.mockResolvedValue(0);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await service.updateStatus(
        RESTAURANT_ID,
        'order-1',
        OrderStatus.PAID,
        buildUser({ role: StaffRole.MANAGER }),
      );

      expect(prisma.__tx.table.update).toHaveBeenCalledWith({
        where: { id: TABLE_ID },
        data: { status: TableStatus.FREE },
      });
    });

    it('lets a Server mark Ready -> Served and records who served it', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.READY }),
      );
      prisma.__tx.order.findUniqueOrThrow.mockResolvedValue(
        buildOrder({ status: OrderStatus.SERVED, servedById: 'server-1' }),
      );
      prisma.__tx.order.count.mockResolvedValue(1);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await service.updateStatus(
        RESTAURANT_ID,
        'order-1',
        OrderStatus.SERVED,
        buildUser({ id: 'server-1', role: StaffRole.SERVER }),
      );

      const [[updateCall]] = prisma.__tx.order.updateMany.mock.calls as [
        [
          {
            where: { id: string; restaurantId: string; status: OrderStatus };
            data: { servedById?: string; servedAt?: Date };
          },
        ],
      ];

      // The current status in the WHERE is the whole double-serve guard:
      // it makes the write a compare-and-set rather than a blind update.
      expect(updateCall.where).toEqual({
        id: 'order-1',
        restaurantId: RESTAURANT_ID,
        status: OrderStatus.READY,
      });
      expect(updateCall.data.servedById).toBe('server-1');
      expect(updateCall.data.servedAt).toBeInstanceOf(Date);
    });

    it('refuses to serve an order a second time, naming the server who already took it', async () => {
      const prisma = buildPrismaMock();
      // Both servers read the same Ready order and both pass the
      // transition check — reads don't lock.
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.READY }),
      );
      // The conditional update matches nothing: the other server's write
      // already moved it off Ready.
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 0 });
      prisma.__tx.order.findFirst.mockResolvedValue({
        ...buildOrder({ status: OrderStatus.SERVED, servedById: 'server-1' }),
        servedBy: { name: 'Amina' },
      });
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.SERVED,
          buildUser({ id: 'server-2', role: StaffRole.SERVER }),
        ),
      ).rejects.toThrow(/already served by Amina/);

      // The loser must not tell the table anything happened.
      expect(gateway.emitOrderUpdated).not.toHaveBeenCalled();
    });

    it('names the server who took it when the order is already Served, rather than reporting SERVED -> SERVED', async () => {
      const prisma = buildPrismaMock();
      // The everyday double-serve: not a simultaneous tap, just a second
      // server arriving at an order that already went out. This is caught
      // before the transition table, which would otherwise reject it with
      // an unhelpful "cannot transition an order from SERVED to SERVED".
      prisma.order.findFirst
        .mockResolvedValueOnce(
          buildOrder({ status: OrderStatus.SERVED, servedById: 'server-1' }),
        )
        .mockResolvedValueOnce({
          ...buildOrder({ status: OrderStatus.SERVED, servedById: 'server-1' }),
          servedBy: { name: 'Amina' },
        });
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.SERVED,
          buildUser({ id: 'server-2', role: StaffRole.SERVER }),
        ),
      ).rejects.toThrow(/already served by Amina/);
      // Rejected before any write is attempted.
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('reports a lost race on any other transition without claiming it was served', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.PENDING }),
      );
      prisma.__tx.order.updateMany.mockResolvedValue({ count: 0 });
      prisma.__tx.order.findFirst.mockResolvedValue({
        ...buildOrder({ status: OrderStatus.CANCELLED }),
        servedBy: null,
      });
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.ACCEPTED,
          buildUser(),
        ),
      ).rejects.toThrow(/just moved this order to CANCELLED/);
    });

    it('forbids a Server from cancelling an order — refusing an order is a management call', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(
        buildOrder({ status: OrderStatus.PENDING }),
      );
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          RESTAURANT_ID,
          'order-1',
          OrderStatus.CANCELLED,
          buildUser({ role: StaffRole.SERVER }),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for an order in a different restaurant before any transition check', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(null);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimePublisher,
        buildSubscriptionsMock() as unknown as SubscriptionsService,
      );

      await expect(
        service.updateStatus(
          'other-restaurant',
          'order-1',
          OrderStatus.ACCEPTED,
          buildUser(),
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
