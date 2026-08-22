import { Injectable, NotFoundException } from '@nestjs/common';
import { SubscriptionPlan, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../database';
import { SubscriptionsService } from './subscriptions.service';

/**
 * One row of the platform's billing overview: a restaurant, where its
 * subscription stands, and whether anything of its is waiting on a
 * human.
 */
export interface AdminSubscriptionView {
  restaurantId: string;
  restaurantName: string;
  phone: string | null;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  entitled: boolean;
  daysRemaining: number;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  startedAt: Date | null;
  expiresAt: Date | null;
  pendingPayments: number;
}

/**
 * The read side of platform administration: "who is on trial, who is
 * paying, who has lapsed, and who is waiting on me?".
 *
 * Split out from SubscriptionsService because it answers questions
 * *across* tenants, which every other billing method is carefully
 * scoped never to do. Keeping the cross-tenant reads in a service only
 * the SYSTEM_ADMIN controller injects makes that boundary something you
 * can see in the imports rather than something to remember.
 */
@Injectable()
export class BillingAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async listSubscriptions(): Promise<AdminSubscriptionView[]> {
    const restaurants = await this.prisma.restaurant.findMany({
      select: {
        id: true,
        name: true,
        phone: true,
        subscription: true,
        _count: { select: { payments: { where: { status: 'PENDING' } } } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const now = new Date();
    const views: AdminSubscriptionView[] = [];

    for (const restaurant of restaurants) {
      // resolve() rather than the row we just read, so a trial that
      // lapsed since the last request is reported (and written back) as
      // EXPIRED here too — the admin list must not be the one place in
      // the app showing a stale TRIAL.
      const resolved = restaurant.subscription
        ? await this.subscriptions.resolveOrNull(restaurant.id, now)
        : null;

      views.push({
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        phone: restaurant.phone,
        plan: resolved?.subscription.plan ?? SubscriptionPlan.PRO,
        // A restaurant with no subscription row at all is reported as
        // EXPIRED rather than omitted: it is exactly the case an admin
        // needs to see, and it is how the guard already treats it.
        status: resolved?.status ?? SubscriptionStatus.EXPIRED,
        entitled: resolved?.entitled ?? false,
        daysRemaining: resolved?.daysRemaining ?? 0,
        trialStartedAt: resolved?.subscription.trialStartedAt ?? null,
        trialEndsAt: resolved?.subscription.trialEndsAt ?? null,
        startedAt: resolved?.subscription.startedAt ?? null,
        expiresAt: resolved?.subscription.expiresAt ?? null,
        pendingPayments: restaurant._count.payments,
      });
    }

    return views;
  }

  async subscriptionOf(restaurantId: string): Promise<AdminSubscriptionView> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        phone: true,
        _count: { select: { payments: { where: { status: 'PENDING' } } } },
      },
    });

    if (!restaurant) {
      throw new NotFoundException(`Restaurant ${restaurantId} not found`);
    }

    const resolved = await this.subscriptions.resolve(restaurantId);

    return {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      phone: restaurant.phone,
      plan: resolved.subscription.plan,
      status: resolved.status,
      entitled: resolved.entitled,
      daysRemaining: resolved.daysRemaining,
      trialStartedAt: resolved.subscription.trialStartedAt,
      trialEndsAt: resolved.subscription.trialEndsAt,
      startedAt: resolved.subscription.startedAt,
      expiresAt: resolved.subscription.expiresAt,
      pendingPayments: restaurant._count.payments,
    };
  }
}
