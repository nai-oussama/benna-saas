import { Badge } from "@/components/ui/badge";
import { formatOrderStatus } from "@/lib/format";
import type { OrderStatus } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<OrderStatus, string> = {
  PENDING:
    "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-400",
  ACCEPTED:
    "bg-blue-100 text-blue-900 dark:bg-blue-500/15 dark:text-blue-400",
  PREPARING:
    "bg-violet-100 text-violet-900 dark:bg-violet-500/15 dark:text-violet-400",
  READY:
    "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-400",
  SERVED:
    "bg-teal-100 text-teal-900 dark:bg-teal-500/15 dark:text-teal-400",
  PAID: "bg-secondary text-secondary-foreground",
  CANCELLED:
    "bg-destructive/10 text-destructive dark:bg-destructive/20",
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge className={cn("border-transparent", STATUS_STYLES[status])}>
      {formatOrderStatus(status)}
    </Badge>
  );
}
