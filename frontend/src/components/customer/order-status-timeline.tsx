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

export function OrderStatusTimeline({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-sm font-medium text-destructive">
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
          <li key={step} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-xs",
                  isComplete || isCurrent
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {isComplete ? <Check className="size-3.5" /> : index + 1}
              </span>
              {!isLast ? (
                <span
                  className={cn(
                    "w-0.5 flex-1 py-0.5",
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
                )}
              >
                {formatOrderStatus(step)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
