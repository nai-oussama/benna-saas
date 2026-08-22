/**
 * Currency shown before a restaurant's own `currency` field has loaded.
 * Every real amount is formatted with the value the API returns — this is
 * only the first-paint placeholder, so it should match the currency most
 * restaurants on this deployment actually use.
 */
export const DEFAULT_CURRENCY = "DZD";

/**
 * Every function here takes an optional `locale` — a BCP 47 tag. Passing
 * nothing keeps the old behaviour (the viewer's browser locale), which is
 * what the English-only staff dashboard still wants. The customer and
 * public surfaces pass the language the visitor actually chose, via
 * `useFormatters()` in lib/i18n; without that, picking Arabic would
 * translate the words and leave the dates in whatever the phone's OS is
 * set to.
 */

/**
 * Currencies whose conventional presentation doesn't match what the
 * viewer's own locale would produce. An en-US browser renders DZD as
 * "DZD 1,200.00"; in Algeria the same amount is written "1 200,00 DA",
 * so we pin the locale for those codes rather than deferring to the
 * viewer's. Anything not listed here uses the given (or viewer's) locale.
 *
 * Arabic keeps its own tag rather than being pinned to French, so the
 * amount carries the Arabic currency mark (د.ج) instead of "DA".
 */
function currencyLocale(currency: string, locale?: string): string | undefined {
  if (currency !== "DZD") {
    return locale;
  }

  return locale?.startsWith("ar") ? "ar-DZ" : "fr-DZ";
}

/** Formats a Decimal-as-string (or number) API value as localized currency. */
export function formatMoney(
  value: string | number,
  currency: string,
  locale?: string,
): string {
  const amount = typeof value === "string" ? Number(value) : value;

  try {
    return new Intl.NumberFormat(currencyLocale(currency, locale), {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    // Unknown/invalid currency code — fall back to a plain 2-decimal number
    // rather than throwing and blanking the whole page.
    return amount.toFixed(2);
  }
}

/**
 * Distance to a restaurant, rounded the way someone judging "can I walk
 * there?" reads it: metres below a kilometre (to the nearest 50 m, since
 * a browser fix isn't accurate enough to justify "137 m"), one decimal
 * below 10 km, whole kilometres above that.
 */
export function formatDistance(km: number, locale?: string): string {
  // Unit-formatted rather than concatenated, so Arabic reads "500 م" and
  // "2٫5 كم" with the unit on the correct side, instead of an English
  // "m"/"km" glued to the end of a right-to-left string.
  const value = km < 1 ? Math.max(50, Math.round((km * 1000) / 50) * 50) : km;
  const unit = km < 1 ? "meter" : "kilometer";
  const fractionDigits = km < 1 || km >= 10 ? 0 : 1;

  try {
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit,
      unitDisplay: "short",
      maximumFractionDigits: fractionDigits,
    }).format(km < 1 ? value : Number(value.toFixed(fractionDigits)));
  } catch {
    return km < 1
      ? `${value} m`
      : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
  }
}

export function formatDateTime(value: string | Date, locale?: string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatTime(value: string | Date, locale?: string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(date);
}

/** "3 min ago" style relative time, refreshed by re-render (e.g. a ticking clock). */
export function formatRelativeTime(
  value: string | Date,
  locale?: string,
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  const thresholds: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
  ];

  let duration = diffSeconds;
  let unit: Intl.RelativeTimeFormatUnit = "second";

  for (const [limit, nextUnit] of thresholds) {
    if (Math.abs(duration) < limit) {
      break;
    }
    duration = Math.trunc(duration / limit);
    unit = nextUnit;
  }

  return formatter.format(duration, unit);
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  READY: "Ready",
  SERVED: "Served",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

export function formatOrderStatus(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

const ROLE_LABELS: Record<string, string> = {
  KITCHEN_STAFF: "Kitchen Staff",
  SERVER: "Server",
  MANAGER: "Manager",
  OWNER: "Owner",
  SYSTEM_ADMIN: "System Admin",
};

export function formatRole(role: string): string {
  return ROLE_LABELS[role] ?? role;
}
