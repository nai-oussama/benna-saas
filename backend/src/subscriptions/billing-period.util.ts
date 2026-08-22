/**
 * Date arithmetic for the trial window and the paid period.
 *
 * Everything here works on absolute instants — `Date` objects, which are
 * UTC milliseconds since the epoch — and never on a local calendar day.
 * That is the whole reason this file exists rather than the arithmetic
 * being inlined at three call sites.
 *
 * "Timezone-safe" here means something specific and testable: the answer
 * to "has this trial expired?" must not depend on the server's TZ, on
 * the reader's, or on a daylight-saving change in between. A trial
 * started at 23:30 Africa/Algiers ends 15×24 hours later, full stop —
 * not "on the 15th day, whenever that day starts wherever you are",
 * which is the reading that produces a trial 23 hours long for one
 * customer and 25 for the next.
 *
 * Algeria (UTC+1, no DST) would forgive a sloppier implementation
 * today. A single restaurant in a DST zone, or a server moved to UTC,
 * would not.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** `days` × 24 hours after `from`. No calendar involved. */
export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * MS_PER_DAY);
}

/**
 * `months` calendar months after `from`, in UTC.
 *
 * A month is genuinely a calendar unit — a subscription bought on the
 * 3rd should renew on the 3rd, not 30 days later drifting a day earlier
 * each time — so this one *is* calendar arithmetic, done entirely with
 * the UTC getters so it can't shift by an hour across a DST boundary.
 *
 * The 31st of a month is clamped to the last day of the target month
 * (31 January + 1 month = 28 February), rather than JavaScript's default
 * of rolling over into 3 March. Rolling over would hand the customer
 * days they didn't buy and, worse, would make the renewal date wander.
 */
export function addMonths(from: Date, months: number): Date {
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth();
  const day = from.getUTCDate();

  const targetMonthLastDay = new Date(
    Date.UTC(year, month + months + 1, 0),
  ).getUTCDate();

  return new Date(
    Date.UTC(
      year,
      month + months,
      Math.min(day, targetMonthLastDay),
      from.getUTCHours(),
      from.getUTCMinutes(),
      from.getUTCSeconds(),
      from.getUTCMilliseconds(),
    ),
  );
}

/**
 * Whether `deadline` has passed at `now`.
 *
 * The boundary is inclusive of the deadline instant itself: at exactly
 * `trialEndsAt` the trial is over. Somebody has to own the tie, and
 * "the period you were sold has elapsed" is the honest reading of it.
 *
 * A null deadline is *not* expired. That case is a subscription with no
 * trial and no paid period, whose entitlement is decided by its status
 * alone (see SubscriptionsService.resolve) — treating null as "expired
 * long ago" here would work by accident today and mislead later.
 */
export function hasElapsed(
  deadline: Date | null | undefined,
  now: Date,
): boolean {
  return (
    deadline !== null &&
    deadline !== undefined &&
    now.getTime() >= deadline.getTime()
  );
}

/**
 * Whole days left until `deadline`, rounded *up*, floored at zero.
 *
 * Rounded up because this number is shown to a person as "N days left":
 * with 6 hours to go, "0 days left" reads as "it's already gone" while
 * the account still works. Ceiling makes the last partial day count as a
 * day, and the counter reaches 0 exactly when the trial actually ends.
 */
export function wholeDaysUntil(
  deadline: Date | null | undefined,
  now: Date,
): number {
  if (!deadline) {
    return 0;
  }

  const remainingMs = deadline.getTime() - now.getTime();

  return remainingMs <= 0 ? 0 : Math.ceil(remainingMs / MS_PER_DAY);
}
