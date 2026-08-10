import { Check } from "lucide-react";
import type { OrderStatus } from "@/lib/api/types";
import { formatOrderStatus } from "@/lib/format";
import { cn } from "@/lib/utils";

const TIMELINE_STATUSES: OrderStatus[] = [
  "PENDING",
  "ACCEPTED",
  "PREPARING",
  "READY",
  "SERVED",
  "PAID",
];

/** What the diner is actually waiting on at each step, in their terms. */
const STEP_HINTS: Record<OrderStatus, string> = {
  PENDING: "Sent to the kitchen — waiting to be accepted.",
  ACCEPTED: "The kitchen has your order.",
  PREPARING: "Your food is being made.",
  READY: "Ready — a server is bringing it over.",
  SERVED: "Enjoy your meal!",
  PAID: "Paid. Thanks for dining with us.",
  CANCELLED: "",
};

export function OrderStatusTimeline({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div
        role="status"
        className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-sm font-medium text-destructive"
      >
        This order was cancelled.
      </div>
    );
  }

  const currentIndex = TIMELINE_STATUSES.indexOf(status);

  return (
    <ol className="flex flex-col gap-0">
      {TIMELINE_STATUSES.map((step, index) => {
        const isComplete = index < currentIndex;
        const isCurrent = index === currentIndex;
        const isLast = index === TIMELINE_STATUSES.length - 1;

        return (
          <li
            key={step}
            aria-current={isCurrent ? "step" : undefined}
            className="flex gap-3"
          >
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "relative flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-xs transition-colors",
                  isComplete && "border-primary bg-primary text-primary-foreground",
                  // The live step gets a ring instead of a fill so it
                  // reads as "here now" rather than "done", which is the
                  // one distinction the whole timeline exists to make.
                  isCurrent &&
                    "border-primary bg-background font-semibold text-primary ring-4 ring-primary/15",
                  !isComplete && !isCurrent && "border-border text-muted-foreground",
                )}
              >
                {isComplete ? <Check className="size-3.5" /> : index + 1}
                {isCurrent ? (
                  <span
                    aria-hidden
                    className="absolute inset-0 animate-ping rounded-full bg-primary/20 motion-reduce:hidden"
                  />
                ) : null}
              </span>
              {!isLast ? (
                <span
                  aria-hidden
                  className={cn(
                    "w-0.5 flex-1 py-0.5 transition-colors",
                    isComplete ? "bg-primary" : "bg-border",
                  )}
                  style={{ minHeight: 20 }}
                />
              ) : null}
            </div>
            <div className={cn("pb-5", isLast && "pb-0")}>
              <p
                className={cn(
                  "text-sm font-medium",
                  isCurrent && "text-primary",
                  !isComplete && !isCurrent && "text-muted-foreground",
                )}
              >
                {formatOrderStatus(step)}
              </p>
              {isCurrent ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {STEP_HINTS[step]}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
