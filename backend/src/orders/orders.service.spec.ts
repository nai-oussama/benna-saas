import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
    status: OrderStatus.PENDING,
    total: new Prisma.Decimal('17.00'),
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
    order: { create: jest.fn(), count: jest.fn(), update: jest.fn() },
    cartItem: { deleteMany: jest.fn() },
    table: { update: jest.fn() },
  };

  const prisma = {
    cartItem: { findMany: jest.fn() },
    order: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    $transaction: jest.fn((callback: (txArg: typeof tx) => unknown) =>
      callback(tx),
    ),
    __tx: tx,
  };

  return prisma;
}

function buildGatewayMock() {
  return {
    emitOrderCreated: jest.fn(),
    emitOrderUpdated: jest.fn(),
  };
}

describe('OrdersService', () => {
  const session = {
    sessionId: SESSION_ID,
    restaurantId: RESTAURANT_ID,
    tableId: TABLE_ID,
  };

  describe('createFromCart', () => {
    it('rejects an empty cart without starting a transaction', async () => {
      const prisma = buildPrismaMock();
      prisma.cartItem.findMany.mockResolvedValue([]);
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimeGateway,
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
        gateway as unknown as RealtimeGateway,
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
        gateway as unknown as RealtimeGateway,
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

  describe('findAll', () => {
    it('filters by restaurant only when no status filter is given', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findMany.mockResolvedValue([]);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimeGateway,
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
        buildGatewayMock() as unknown as RealtimeGateway,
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
      buildGatewayMock() as unknown as RealtimeGateway,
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
        buildGatewayMock() as unknown as RealtimeGateway,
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
        buildGatewayMock() as unknown as RealtimeGateway,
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
        buildGatewayMock() as unknown as RealtimeGateway,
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
        buildGatewayMock() as unknown as RealtimeGateway,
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
        buildGatewayMock() as unknown as RealtimeGateway,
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
      prisma.__tx.order.update.mockResolvedValue(
        buildOrder({ status: OrderStatus.ACCEPTED }),
      );
      prisma.__tx.order.count.mockResolvedValue(1);
      const gateway = buildGatewayMock();
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        gateway as unknown as RealtimeGateway,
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
      prisma.__tx.order.update.mockResolvedValue(
        buildOrder({ status: OrderStatus.PAID }),
      );
      prisma.__tx.order.count.mockResolvedValue(0);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimeGateway,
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

    it('throws NotFoundException for an order in a different restaurant before any transition check', async () => {
      const prisma = buildPrismaMock();
      prisma.order.findFirst.mockResolvedValue(null);
      const service = new OrdersService(
        prisma as unknown as PrismaService,
        buildGatewayMock() as unknown as RealtimeGateway,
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
