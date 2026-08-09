import { Prisma } from '@prisma/client';
import { PrismaService } from '../database';
import { AnalyticsService } from './analytics.service';

const RESTAURANT_ID = 'restaurant-1';

interface AggregateArgs {
  where: { restaurantId: string; status: string; createdAt: { gte: Date } };
  _count?: boolean;
}

interface GroupByArgs {
  orderBy: { _sum: { quantity: 'asc' | 'desc' } };
}

function buildPrismaMock() {
  return {
    order: { aggregate: jest.fn() },
    orderItem: { groupBy: jest.fn() },
    menuItem: { findMany: jest.fn() },
  };
}

describe('AnalyticsService', () => {
  it("computes today's revenue/count/average and monthly revenue from DB-side aggregates", async () => {
    const prisma = buildPrismaMock();
    prisma.order.aggregate.mockImplementation((args: AggregateArgs) =>
      args._count
        ? Promise.resolve({
            _sum: { total: new Prisma.Decimal('50.00') },
            _count: 5,
          })
        : Promise.resolve({ _sum: { total: new Prisma.Decimal('300.00') } }),
    );
    prisma.orderItem.groupBy.mockResolvedValue([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.getManagerDashboard(RESTAURANT_ID);

    expect(dashboard.todaysRevenue.toFixed(2)).toBe('50.00');
    expect(dashboard.todaysOrdersCount).toBe(5);
    expect(dashboard.averageOrderValue.toFixed(2)).toBe('10.00');
    expect(dashboard.monthlyRevenue.toFixed(2)).toBe('300.00');
  });

  it('avoids a divide-by-zero: average order value is 0 when there are no orders today', async () => {
    const prisma = buildPrismaMock();
    prisma.order.aggregate.mockResolvedValue({
      _sum: { total: null },
      _count: 0,
    });
    prisma.orderItem.groupBy.mockResolvedValue([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.getManagerDashboard(RESTAURANT_ID);

    expect(dashboard.todaysRevenue.toFixed(2)).toBe('0.00');
    expect(dashboard.averageOrderValue.toFixed(2)).toBe('0.00');
    expect(dashboard.monthlyRevenue.toFixed(2)).toBe('0.00');
  });

  it('scopes every query to PAID orders for the given restaurant, with UTC day/month boundaries', async () => {
    const prisma = buildPrismaMock();
    prisma.order.aggregate.mockResolvedValue({
      _sum: { total: null },
      _count: 0,
    });
    prisma.orderItem.groupBy.mockResolvedValue([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    await service.getManagerDashboard(RESTAURANT_ID);

    const calls = prisma.order.aggregate.mock.calls as [AggregateArgs][];
    for (const [args] of calls) {
      expect(args.where.restaurantId).toBe(RESTAURANT_ID);
      expect(args.where.status).toBe('PAID');
    }

    const todayCallArgs = calls.find(([args]) => args._count)?.[0];
    const monthCallArgs = calls.find(([args]) => !args._count)?.[0];
    expect(todayCallArgs).toBeDefined();
    expect(monthCallArgs).toBeDefined();

    expect(todayCallArgs?.where.createdAt.gte.getUTCHours()).toBe(0);
    expect(todayCallArgs?.where.createdAt.gte.getUTCMinutes()).toBe(0);
    expect(monthCallArgs?.where.createdAt.gte.getUTCDate()).toBe(1);
    expect(monthCallArgs?.where.createdAt.gte.getUTCHours()).toBe(0);
  });

  it('returns best/worst selling items grouped by menuItemId, joined to current MenuItem names', async () => {
    const prisma = buildPrismaMock();
    prisma.order.aggregate.mockResolvedValue({
      _sum: { total: null },
      _count: 0,
    });
    prisma.orderItem.groupBy.mockImplementation((args: GroupByArgs) =>
      args.orderBy._sum.quantity === 'desc'
        ? Promise.resolve([
            { menuItemId: 'item-1', _sum: { quantity: 20 } },
            { menuItemId: 'item-2', _sum: { quantity: 5 } },
          ])
        : Promise.resolve([
            { menuItemId: 'item-2', _sum: { quantity: 5 } },
            { menuItemId: 'item-1', _sum: { quantity: 20 } },
          ]),
    );
    prisma.menuItem.findMany.mockResolvedValue([
      { id: 'item-1', name: 'Pizza' },
      { id: 'item-2', name: 'Soup' },
    ]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.getManagerDashboard(RESTAURANT_ID);

    expect(dashboard.bestSellingItems).toEqual([
      { menuItemId: 'item-1', name: 'Pizza', quantitySold: 20 },
      { menuItemId: 'item-2', name: 'Soup', quantitySold: 5 },
    ]);
    expect(dashboard.worstSellingItems).toEqual([
      { menuItemId: 'item-2', name: 'Soup', quantitySold: 5 },
      { menuItemId: 'item-1', name: 'Pizza', quantitySold: 20 },
    ]);
  });

  it('falls back to "Unknown item" if the MenuItem lookup somehow misses (defensive only)', async () => {
    const prisma = buildPrismaMock();
    prisma.order.aggregate.mockResolvedValue({
      _sum: { total: null },
      _count: 0,
    });
    prisma.orderItem.groupBy.mockResolvedValue([
      { menuItemId: 'ghost-item', _sum: { quantity: 3 } },
    ]);
    prisma.menuItem.findMany.mockResolvedValue([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.getManagerDashboard(RESTAURANT_ID);

    expect(dashboard.bestSellingItems[0].name).toBe('Unknown item');
  });

  it('skips the MenuItem lookup entirely when nothing was sold this period', async () => {
    const prisma = buildPrismaMock();
    prisma.order.aggregate.mockResolvedValue({
      _sum: { total: null },
      _count: 0,
    });
    prisma.orderItem.groupBy.mockResolvedValue([]);
    const service = new AnalyticsService(prisma as unknown as PrismaService);

    const dashboard = await service.getManagerDashboard(RESTAURANT_ID);

    expect(dashboard.bestSellingItems).toEqual([]);
    expect(prisma.menuItem.findMany).not.toHaveBeenCalled();
  });
});
