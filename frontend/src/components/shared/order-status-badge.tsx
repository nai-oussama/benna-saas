"use client";

import { Badge } from "@/components/ui/badge";
import type { OrderStatus } from "@/lib/api/types";
import { useOptionalT } from "@/lib/i18n/i18n-provider";
import { cn } from "@/lib/utils";

/**
 * Deliberately narrow palette, drawn from the brand ramp (yellow →
 * amber → red) plus one green, rather than a different hue per status:
 * - yellow/amber carry "needs attention" and "in progress", matching the
 *   brand accent instead of introducing arbitrary blues/violets;
 * - green is the one non-brand hue kept, because "Ready" is a go signal
 *   that kitchen staff scan for at a glance and green is universally
 *   read that way;
 * - completed/terminal states fall back to neutrals so live orders are
 *   what stands out in a long list;
 * - cancelled uses the destructive token, not the brand red, so it never
 *   reads as a primary action.
 */
const STATUS_STYLES: Record<OrderStatus, string> = {
  PENDING:
    "bg-brand-yellow/20 text-amber-900 dark:bg-brand-yellow/15 dark:text-brand-yellow",
  ACCEPTED:
    "bg-amber-500/15 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
  PREPARING:
    "bg-orange-500/15 text-orange-900 dark:bg-orange-500/15 dark:text-orange-300",
  READY:
    "bg-emerald-500/15 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  SERVED: "bg-secondary text-secondary-foreground",
  PAID: "bg-muted text-muted-foreground",
  CANCELLED: "bg-destructive/10 text-destructive dark:bg-destructive/20",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  // Optional rather than required: this badge is also rendered by the
  // staff dashboard, which is English-only and has no I18nProvider above
  // it. It falls back to English there instead of throwing.
  const t = useOptionalT();

  return (
    <Badge className={cn("border-transparent", STATUS_STYLES[status])}>
      {t.orderStatus[status]}
    </Badge>
  );
}
