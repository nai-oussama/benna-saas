import { SetMetadata } from '@nestjs/common';

export const ALLOW_WITHOUT_SUBSCRIPTION_KEY = 'allowWithoutSubscription';

/**
 * Opts a route out of SubscriptionGuard, which otherwise refuses every
 * authenticated tenant-scoped route to a restaurant whose trial or paid
 * period has run out.
 *
 * Deny-by-default, with this as the escape hatch — the same shape as
 * @Public() against JwtAuthGuard, and for the same reason: a gate you
 * have to remember to apply is a gate that will be missed on the next
 * feature, whereas one you have to remember to *lift* fails safe.
 *
 * The list of things that legitimately carry it is short and each has a
 * reason:
 *   - billing itself, or an expired restaurant could never pay;
 *   - authentication, or nobody could sign in to find out they've
 *     expired;
 *   - reading one's own restaurant profile, which the dashboard shell
 *     loads on every page including the subscription page.
 */
export const AllowWithoutSubscription = () =>
  SetMetadata(ALLOW_WITHOUT_SUBSCRIPTION_KEY, true);
