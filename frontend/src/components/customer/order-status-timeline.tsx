"use client";

import { Check } from "lucide-react";
import type { OrderStatus } from "@/lib/api/types";
import { useT } from "@/lib/i18n/i18n-provider";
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
  const t = useT();

  if (status === "CANCELLED") {
    return (
      <div
        role="status"
        className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-sm font-medium text-destructive"
      >
        {t.customer.orderStatus.cancelled}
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
                {t.orderStatus[step]}
              </p>
              {isCurrent ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t.customer.orderStatus.hints[step]}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
