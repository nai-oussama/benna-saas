import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  StaffRole,
  Subscription,
  SubscriptionEventType,
  SubscriptionStatus,
} from '@prisma/client';
import { SubscriptionRequiredException } from '../common/exceptions/subscription-required.exception';
import { PrismaService } from '../database';
import { BillingPlanService } from './billing-plan';
import { addDays, hasElapsed, wholeDaysUntil } from './billing-period.util';
import {
  BusinessIdentityInput,
  BusinessSignal,
  businessSignalsOf,
} from './business-identity.util';

/**
 * Anything Prisma can run a query on: the injected client, or a
 * transaction handle. Provisioning has to be able to join the caller's
 * transaction (a restaurant and its subscription are created together or
 * not at all), while everything else runs standalone.
 */
export type PrismaLike = PrismaService | Prisma.TransactionClient;

/** Who is doing the thing, for the audit trail. Null for the system. */
export interface EventActor {
  id: string;
  email: string;
  role: StaffRole;
}

export interface ProvisionInput extends BusinessIdentityInput {
  restaurantId: string;
}

/**
 * A subscription plus the two things that can only be known by
 * comparing it against the clock.
 */
export interface ResolvedSubscription {
  subscription: Subscription;
  /** The stored status, corrected for elapsed time. */
  status: SubscriptionStatus;
  /** Whether paid features may be used right now. */
  entitled: boolean;
  /** Whole days left in whichever window is running, 0 if none is. */
  daysRemaining: number;
}

const EXPIRED_MESSAGE =
  'Your subscription has expired. Your data is safe — subscribe to the PRO plan to continue using paid features.';

const SUSPENDED_MESSAGE =
  'This restaurant’s subscription is suspended. Contact support to restore access.';

const MISSING_MESSAGE =
  'This restaurant has no active subscription. Subscribe to the PRO plan to continue.';

// What a *diner* is told, which is deliberately not what the Owner is
// told. The three messages above name the plan, the price and what to do
// about it — useful to the person who can pay, and both confusing and
// none of their business to somebody who has just scanned a QR code at a
// table. This one says the only thing that helps them: ask a human.
const UNAVAILABLE_TO_CUSTOMERS_MESSAGE =
  'This restaurant is not taking orders right now. Please ask a member of staff.';

/**
 * The subscription lifecycle: TRIAL -> ACTIVE -> EXPIRED/SUSPENDED, plus
 * the one-trial-per-business rule that guards the entry to it.
 *
 * Two things here are worth reading before changing anything:
 *
 * 1. **Expiry is lazy, not scheduled.** Nothing sweeps the table at
 *    midnight. `resolve()` compares the stored row against `now` on
 *    every read, returns the corrected status, and writes the correction
 *    back (with an audit event) when it finds one. A cron job would add
 *    an entire moving part to get the same answer a fraction of a second
 *    earlier, and would leave the API wrong in the window between the
 *    deadline and the sweep — which is precisely the window that
 *    matters.
 *
 * 2. **The trial is claimed against the business, not the account.** See
 *    business-identity.util.ts for what that means and what it does and
 *    does not stop.
 */
@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plan: BillingPlanService,
  ) {}

  /**
   * Creates the subscription that a brand-new restaurant starts life
   * with — a 15-day trial if this business has never had one, and an
   * already-expired subscription if it has.
   *
   * Takes a Prisma client so it can run inside the caller's transaction:
   * a restaurant that exists without a subscription row would be locked
   * out of every paid feature by SubscriptionGuard (which is
   * fail-closed), so the two writes must succeed or fail together.
   *
   * Refusing the trial is never an error. The restaurant is created
   * exactly as it would have been; it simply starts at EXPIRED and has
   * to pay to open. Throwing here would instead take a legitimate
   * signup — a second branch of a chain, say — and turn it into a failed
   * registration with nothing to show for it.
   */
  async provision(
    client: PrismaLike,
    input: ProvisionInput,
    now: Date = new Date(),
  ): Promise<Subscription> {
    const signals = businessSignalsOf(input);
    const conflict = await this.findClaimConflict(client, signals);

    if (conflict) {
      const subscription = await client.subscription.create({
        data: {
          restaurantId: input.restaurantId,
          status: SubscriptionStatus.EXPIRED,
        },
      });

      await this.record(client, {
        restaurantId: input.restaurantId,
        subscriptionId: subscription.id,
        type: SubscriptionEventType.TRIAL_DENIED,
        detail: `Free trial already used by this business (matched on ${conflict.type}).`,
        metadata: { signalType: conflict.type },
      });

      return subscription;
    }

    const subscription = await client.subscription.create({
      data: {
        restaurantId: input.restaurantId,
        status: SubscriptionStatus.TRIAL,
        trialStartedAt: now,
        trialEndsAt: addDays(now, this.plan.trialDays),
      },
    });

    await this.claimTrial(client, input.restaurantId, signals);

    // The claim write above is best-effort against a concurrent signup
    // (see claimTrial). If we lost that race, the trial we just granted
    // has to be taken back before it is used, not after.
    const lostRace = await this.findClaimConflict(
      client,
      signals,
      input.restaurantId,
    );

    if (lostRace) {
      const downgraded = await client.subscription.update({
        where: { id: subscription.id },
        data: {
          status: SubscriptionStatus.EXPIRED,
          trialStartedAt: null,
          trialEndsAt: null,
        },
      });

      await this.record(client, {
        restaurantId: input.restaurantId,
        subscriptionId: subscription.id,
        type: SubscriptionEventType.TRIAL_DENIED,
        detail: `Free trial already used by this business (matched on ${lostRace.type}).`,
        metadata: { signalType: lostRace.type, concurrent: true },
      });

      return downgraded;
    }

    await this.record(client, {
      restaurantId: input.restaurantId,
      subscriptionId: subscription.id,
      type: SubscriptionEventType.TRIAL_STARTED,
      detail: `${this.plan.trialDays}-day free trial started.`,
      metadata: {
        trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
        signals: signals.map((signal) => signal.type),
      },
    });

    return subscription;
  }

  /**
   * The subscription as it stands *now*, with an expired trial or paid
   * period reported as EXPIRED even though the stored row still says
   * TRIAL or ACTIVE — and written back so the row catches up.
   *
   * The write is a guarded UPDATE (`where: { id, status: previous }`), so
   * two concurrent requests noticing the same lapse produce one
   * transition and one audit row, not two.
   */
  async resolve(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<ResolvedSubscription> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { restaurantId },
    });

    if (!subscription) {
      throw new NotFoundException('This restaurant has no subscription.');
    }

    return this.materialize(subscription, now);
  }

  /** As resolve(), but null instead of throwing when there is no row. */
  async resolveOrNull(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<ResolvedSubscription | null> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { restaurantId },
    });

    return subscription ? this.materialize(subscription, now) : null;
  }

  /**
   * The gate every paid feature passes through (see SubscriptionGuard).
   *
   * Fail-closed in both directions: a restaurant whose window has closed
   * is refused, and so is one with no subscription row at all. The
   * second case should be unreachable — every creation path provisions
   * one in the same transaction — which is exactly why it must not be
   * treated as "fine, let them through".
   */
  async assertEntitled(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const resolved = await this.resolveOrNull(restaurantId, now);

    if (!resolved) {
      this.logger.warn(
        `Restaurant ${restaurantId} has no subscription row; denying paid features.`,
      );
      throw new SubscriptionRequiredException(MISSING_MESSAGE);
    }

    if (resolved.entitled) {
      return;
    }

    throw new SubscriptionRequiredException(
      resolved.status === SubscriptionStatus.SUSPENDED
        ? SUSPENDED_MESSAGE
        : EXPIRED_MESSAGE,
    );
  }

  /**
   * The same gate as assertEntitled, worded for the customer-facing
   * surface: the QR scan and both order-creation paths.
   *
   * A separate method rather than a message parameter so the call sites
   * read as what they are — "may this restaurant serve customers?" — and
   * so a staff-facing billing message can never reach a diner's phone by
   * someone forgetting an argument.
   */
  async assertServable(
    restaurantId: string,
    now: Date = new Date(),
  ): Promise<void> {
    const resolved = await this.resolveOrNull(restaurantId, now);

    if (resolved?.entitled) {
      return;
    }

    if (!resolved) {
      this.logger.warn(
        `Restaurant ${restaurantId} has no subscription row; refusing to serve customers.`,
      );
    }

    throw new SubscriptionRequiredException(UNAVAILABLE_TO_CUSTOMERS_MESSAGE);
  }

  /**
   * Extends the paid period after a payment is approved, and moves the
   * subscription to ACTIVE.
   *
   * The new expiry is measured from whichever is later: now, or the
   * current expiry. A restaurant that renews a week early keeps that
   * week — paying on time must never cost days — while one that renews
   * after lapsing starts a fresh month from today rather than being
   * charged for the time it was switched off.
   */
  async extendPaidPeriod(
    client: PrismaLike,
    subscription: Subscription,
    until: Date,
    now: Date = new Date(),
  ): Promise<Subscription> {
    return client.subscription.update({
      where: { id: subscription.id },
      data: {
        status: SubscriptionStatus.ACTIVE,
        startedAt: subscription.startedAt ?? now,
        expiresAt: until,
      },
    });
  }

  /** Every audit row for a restaurant, newest first. */
  async history(restaurantId: string, take = 100) {
    return this.prisma.subscriptionEvent.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  /**
   * Appends to the audit trail. Never updates, never deletes: every call
   * site adds a row and nothing in the application removes one.
   *
   * `actorEmail`/`actorRole` are copied alongside the foreign key on
   * purpose — the FK is SetNull, so a deleted admin account would
   * otherwise erase who approved a payment.
   */
  async record(
    client: PrismaLike,
    input: {
      restaurantId: string;
      subscriptionId?: string | null;
      paymentId?: string | null;
      type: SubscriptionEventType;
      actor?: EventActor | null;
      detail?: string | null;
      metadata?: Prisma.InputJsonValue;
    },
  ): Promise<void> {
    await client.subscriptionEvent.create({
      data: {
        restaurantId: input.restaurantId,
        subscriptionId: input.subscriptionId ?? null,
        paymentId: input.paymentId ?? null,
        type: input.type,
        actorId: input.actor?.id ?? null,
        actorEmail: input.actor?.email ?? null,
        actorRole: input.actor?.role ?? null,
        detail: input.detail ?? null,
        metadata: input.metadata,
      },
    });
  }

  /**
   * Switches a restaurant off independently of its dates, or back on
   * again. Admin-only at the route level; the state is deliberately not
   * reachable by the passage of time, so only an admin can clear it.
   */
  async setSuspended(
    restaurantId: string,
    suspended: boolean,
    actor: EventActor,
    reason?: string,
  ): Promise<ResolvedSubscription> {
    const { subscription } = await this.resolve(restaurantId);

    if (suspended) {
      const updated = await this.prisma.subscription.update({
        where: { id: subscription.id },
        data: { status: SubscriptionStatus.SUSPENDED },
      });

      await this.record(this.prisma, {
        restaurantId,
        subscriptionId: subscription.id,
        type: SubscriptionEventType.SUBSCRIPTION_SUSPENDED,
        actor,
        detail: reason ?? null,
      });

      return this.materialize(updated, new Date());
    }

    // Reinstating restores the dates that were already on the row rather
    // than granting anything: a subscription suspended after it had
    // already expired comes back expired, which is the honest outcome.
    const restored = await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        status: subscription.expiresAt
          ? SubscriptionStatus.ACTIVE
          : subscription.trialEndsAt
            ? SubscriptionStatus.TRIAL
            : SubscriptionStatus.EXPIRED,
      },
    });

    await this.record(this.prisma, {
      restaurantId,
      subscriptionId: subscription.id,
      type: SubscriptionEventType.SUBSCRIPTION_REINSTATED,
      actor,
      detail: reason ?? null,
    });

    return this.materialize(restored, new Date());
  }

  /**
   * The stored row read against the clock, with any lapse persisted.
   * The single place that decides what a subscription *means*.
   */
  private async materialize(
    subscription: Subscription,
    now: Date,
  ): Promise<ResolvedSubscription> {
    if (subscription.status === SubscriptionStatus.TRIAL) {
      if (!hasElapsed(subscription.trialEndsAt, now)) {
        return {
          subscription,
          status: SubscriptionStatus.TRIAL,
          entitled: true,
          daysRemaining: wholeDaysUntil(subscription.trialEndsAt, now),
        };
      }

      const lapsed = await this.lapse(
        subscription,
        SubscriptionEventType.TRIAL_EXPIRED,
        'Free trial ended.',
      );

      return {
        subscription: lapsed,
        status: SubscriptionStatus.EXPIRED,
        entitled: false,
        daysRemaining: 0,
      };
    }

    if (subscription.status === SubscriptionStatus.ACTIVE) {
      if (!hasElapsed(subscription.expiresAt, now)) {
        return {
          subscription,
          status: SubscriptionStatus.ACTIVE,
          entitled: true,
          daysRemaining: wholeDaysUntil(subscription.expiresAt, now),
        };
      }

      const lapsed = await this.lapse(
        subscription,
        SubscriptionEventType.SUBSCRIPTION_EXPIRED,
        'Paid period ended.',
      );

      return {
        subscription: lapsed,
        status: SubscriptionStatus.EXPIRED,
        entitled: false,
        daysRemaining: 0,
      };
    }

    // EXPIRED and SUSPENDED entitle nothing, and neither becomes
    // entitled again by waiting.
    return {
      subscription,
      status: subscription.status,
      entitled: false,
      daysRemaining: 0,
    };
  }

  /**
   * Writes an observed lapse back to the row. Guarded on the status we
   * read, so concurrent readers produce exactly one transition and one
   * audit event between them; the loser simply returns the row as the
   * winner left it.
   */
  private async lapse(
    subscription: Subscription,
    type: SubscriptionEventType,
    detail: string,
  ): Promise<Subscription> {
    const { count } = await this.prisma.subscription.updateMany({
      where: { id: subscription.id, status: subscription.status },
      data: { status: SubscriptionStatus.EXPIRED },
    });

    if (count > 0) {
      await this.record(this.prisma, {
        restaurantId: subscription.restaurantId,
        subscriptionId: subscription.id,
        type,
        detail,
      });
    }

    return { ...subscription, status: SubscriptionStatus.EXPIRED };
  }

  /**
   * The first stored claim matching any of this business's signals,
   * ignoring claims the given restaurant made itself.
   */
  private async findClaimConflict(
    client: PrismaLike,
    signals: BusinessSignal[],
    exceptRestaurantId?: string,
  ): Promise<BusinessSignal | null> {
    if (signals.length === 0) {
      return null;
    }

    const claims = await client.trialClaim.findMany({
      where: {
        OR: signals.map((signal) => ({
          type: signal.type,
          value: signal.value,
        })),
        ...(exceptRestaurantId
          ? { NOT: { restaurantId: exceptRestaurantId } }
          : {}),
      },
      select: { type: true, value: true },
    });

    return claims[0] ?? null;
  }

  /**
   * Records that this business has now used its trial — one row per
   * signal it presented.
   *
   * `skipDuplicates` rather than a plain insert because the unique index
   * on (type, value) is the real guarantee and must not be able to abort
   * the caller's transaction: a losing race is handled by re-reading (see
   * provision), not by an exception unwinding a half-created restaurant.
   */
  private async claimTrial(
    client: PrismaLike,
    restaurantId: string,
    signals: BusinessSignal[],
  ): Promise<void> {
    if (signals.length === 0) {
      return;
    }

    await client.trialClaim.createMany({
      data: signals.map((signal) => ({
        type: signal.type,
        value: signal.value,
        restaurantId,
      })),
      skipDuplicates: true,
    });
  }
}
