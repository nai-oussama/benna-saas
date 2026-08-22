import { SubscriptionPlan, SubscriptionStatus } from '@prisma/client';
import { PlanView } from './billing-plan';
import { PaymentView } from './payment-view';
import { ResolvedSubscription } from './subscriptions.service';

/**
 * Everything the subscription page needs, in one response.
 *
 * Assembled server-side rather than left to the client to derive.
 * "Is this restaurant entitled?" and "how many days are left?" are
 * answers about the clock, and a client computing them from raw dates
 * would be computing them against *its own* clock — a phone whose time
 * is wrong by two days would then show a trial that the API disagrees
 * with. The dates are still included, for display; the decisions are
 * ours.
 */
export interface SubscriptionView {
  restaurantId: string;
  plan: SubscriptionPlan;
  /** Corrected for elapsed time — see SubscriptionsService.resolve. */
  status: SubscriptionStatus;
  /** Whether paid features work right now. */
  entitled: boolean;
  /** Days left in whichever window is running; 0 when none is. */
  daysRemaining: number;

  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  /** True when this restaurant was granted a trial at all — false means
   * its business identity had already used one (see TrialClaim). */
  trialGranted: boolean;

  startedAt: Date | null;
  expiresAt: Date | null;

  /** What the next payment must be for, priced now. */
  amountDue: number;
  currency: string;

  /** The receipt awaiting review, if any. */
  pendingPayment: PaymentView | null;
  /** The most recent payment in any state — carries the rejection
   * reason the Owner needs to see. */
  latestPayment: PaymentView | null;
}

export function toSubscriptionView(
  resolved: ResolvedSubscription,
  plan: PlanView,
  amountDue: number,
  payments: PaymentView[],
): SubscriptionView {
  const { subscription } = resolved;

  return {
    restaurantId: subscription.restaurantId,
    plan: subscription.plan,
    status: resolved.status,
    entitled: resolved.entitled,
    daysRemaining: resolved.daysRemaining,
    trialStartedAt: subscription.trialStartedAt,
    trialEndsAt: subscription.trialEndsAt,
    trialGranted: subscription.trialStartedAt !== null,
    startedAt: subscription.startedAt,
    expiresAt: subscription.expiresAt,
    amountDue,
    currency: plan.currency,
    pendingPayment: payments.find((p) => p.status === 'PENDING') ?? null,
    latestPayment: payments[0] ?? null,
  };
}
