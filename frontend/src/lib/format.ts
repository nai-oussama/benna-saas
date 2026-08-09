/** Formats a Decimal-as-string (or number) API value as localized currency. */
export function formatMoney(value: string | number, currency: string): string {
  const amount = typeof value === "string" ? Number(value) : value;

  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    // Unknown/invalid currency code — fall back to a plain 2-decimal number
    // rather than throwing and blanking the whole page.
    return amount.toFixed(2);
  }
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(
    date,
  );
}

/** "3 min ago" style relative time, refreshed by re-render (e.g. a ticking clock). */
export function formatRelativeTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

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
  MANAGER: "Manager",
  OWNER: "Owner",
  SYSTEM_ADMIN: "System Admin",
};

export function formatRole(role: string): string {
  return ROLE_LABELS[role] ?? role;
}
