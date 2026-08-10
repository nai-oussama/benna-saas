import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database';

export interface TopSellingItem {
  menuItemId: string;
  name: string;
  quantitySold: number;
}

export interface ManagerDashboard {
  todaysRevenue: Prisma.Decimal;
  todaysOrdersCount: number;
  averageOrderValue: Prisma.Decimal;
  monthlyRevenue: Prisma.Decimal;
  bestSellingItems: TopSellingItem[];
  worstSellingItems: TopSellingItem[];
}

// See documentation/database/phase-4-reviews-schema.md for why these
// specific windows/statuses were chosen — the requirements name the
// metrics but don't pin exact definitions.
const TOP_ITEMS_LIMIT = 5;

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getManagerDashboard(restaurantId: string): Promise<ManagerDashboard> {
    const todayStart = startOfTodayUtc();
    const monthStart = startOfMonthUtc();

    // DB-side aggregation (SUM/COUNT), not "fetch every row and reduce
    // client-side" — scales with order volume instead of degrading.
    const [todaysAgg, monthlyAgg, bestSellingItems, worstSellingItems] =
      await Promise.all([
        this.prisma.order.aggregate({
          where: {
            restaurantId,
            status: OrderStatus.PAID,
            createdAt: { gte: todayStart },
          },
          _sum: { total: true },
          _count: true,
        }),
        this.prisma.order.aggregate({
          where: {
            restaurantId,
            status: OrderStatus.PAID,
            createdAt: { gte: monthStart },
          },
          _sum: { total: true },
        }),
        this.getTopSellingItems(restaurantId, monthStart, 'desc'),
        this.getTopSellingItems(restaurantId, monthStart, 'asc'),
      ]);

    const todaysRevenue = todaysAgg._sum.total ?? new Prisma.Decimal(0);
    const todaysOrdersCount = todaysAgg._count;
    const averageOrderValue =
      todaysOrdersCount > 0
        ? todaysRevenue.dividedBy(todaysOrdersCount)
        : new Prisma.Decimal(0);
    const monthlyRevenue = monthlyAgg._sum.total ?? new Prisma.Decimal(0);

    return {
      todaysRevenue,
      todaysOrdersCount,
      averageOrderValue,
      monthlyRevenue,
      bestSellingItems,
      worstSellingItems,
    };
  }

  private async getTopSellingItems(
    restaurantId: string,
    monthStart: Date,
    direction: 'asc' | 'desc',
  ): Promise<TopSellingItem[]> {
    const grouped = await this.prisma.orderItem.groupBy({
      by: ['menuItemId'],
      where: {
        order: {
          restaurantId,
          status: OrderStatus.PAID,
          createdAt: { gte: monthStart },
        },
      },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: direction } },
      take: TOP_ITEMS_LIMIT,
    });

    if (grouped.length === 0) {
      return [];
    }

    // Joined back to the *current* MenuItem name for display, not the
    // historical snapshot on OrderItem — the item may have been renamed
    // since some of the orders being aggregated were placed. The `id`
    // list is already tenant-scoped (derived from a restaurantId-filtered
    // groupBy above), but restaurantId is repeated here defensively so
    // this query still fails a "does every tenant-model query filter by
    // restaurantId" check on its own, independent of the query above it.
    const menuItems = await this.prisma.menuItem.findMany({
      where: {
        id: { in: grouped.map((group) => group.menuItemId) },
        restaurantId,
      },
      select: { id: true, name: true },
    });
    const nameById = new Map(menuItems.map((item) => [item.id, item.name]));

    return grouped.map((group) => ({
      menuItemId: group.menuItemId,
      name: nameById.get(group.menuItemId) ?? 'Unknown item',
      quantitySold: group._sum.quantity ?? 0,
    }));
  }
}

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

function startOfMonthUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
