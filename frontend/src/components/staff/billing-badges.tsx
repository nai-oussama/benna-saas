import { Badge } from "@/components/ui/badge";
import type { PaymentStatus, SubscriptionStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/**
 * The two status badges billing needs, kept together so the colour
 * language stays consistent between the Owner's page and the admin
 * queue — the same state must never be amber in one and red in the other.
 *
 * The palette is the project's own (see globals.css): brand yellow for
 * "running, but on a clock", green for settled, red for stopped. Yellow
 * is used deliberately and sparingly here rather than as a surface wash,
 * which is what keeps it reading as a signal.
 */

const SUBSCRIPTION_STYLES: Record<
  SubscriptionStatus,
  { label: string; className: string }
> = {
  TRIAL: {
    label: "Free trial",
    className:
      "bg-brand-yellow/20 text-brand-yellow-foreground dark:text-brand-yellow border-brand-yellow/40",
  },
  ACTIVE: {
    label: "Active",
    className:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  },
  EXPIRED: {
    label: "Expired",
    className: "bg-destructive/10 text-destructive border-destructive/30",
  },
  SUSPENDED: {
    label: "Suspended",
    className: "bg-destructive/15 text-destructive border-destructive/40",
  },
};

const PAYMENT_STYLES: Record<PaymentStatus, { label: string; className: string }> =
  {
    PENDING: {
      label: "Awaiting review",
      className:
        "bg-brand-yellow/20 text-brand-yellow-foreground dark:text-brand-yellow border-brand-yellow/40",
    },
    APPROVED: {
      label: "Approved",
      className:
        "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    },
    REJECTED: {
      label: "Rejected",
      className: "bg-destructive/10 text-destructive border-destructive/30",
    },
  };

export function SubscriptionStatusBadge({
  status,
  className,
}: {
  status: SubscriptionStatus;
  className?: string;
}) {
  const style = SUBSCRIPTION_STYLES[status];

  return (
    <Badge variant="outline" className={cn(style.className, className)}>
      {style.label}
    </Badge>
  );
}

export function PaymentStatusBadge({
  status,
  className,
}: {
  status: PaymentStatus;
  className?: string;
}) {
  const style = PAYMENT_STYLES[status];

  return (
    <Badge variant="outline" className={cn(style.className, className)}>
      {style.label}
    </Badge>
  );
}
