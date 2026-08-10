import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The single empty-state treatment for both the customer and staff apps.
 * Every list view that can legitimately be empty renders this instead of
 * a bare line of muted text, so "nothing here yet" reads as a designed
 * state and carries the next action wherever one exists.
 *
 * The dashed border is what separates this from an error: it reads as a
 * container waiting to be filled, not as something that went wrong.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center",
        className,
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Icon className="size-5" />
      </div>
      <p className="mt-4 font-heading text-sm font-semibold">{title}</p>
      {description ? (
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
