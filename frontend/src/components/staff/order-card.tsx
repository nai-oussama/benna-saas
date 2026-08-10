import { Card, CardContent } from "@/components/ui/card";
import { OrderStatusBadge } from "@/components/shared/order-status-badge";
import { formatMoney, formatRelativeTime } from "@/lib/format";
import type { Order } from "@/lib/api/types";

export function OrderCard({
  order,
  tableLabel,
  currency,
  footer,
}: {
  order: Order;
  tableLabel: string;
  currency: string;
  footer?: React.ReactNode;
}) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-heading font-semibold">
            Table {tableLabel}
          </span>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-xs text-muted-foreground">
          {formatRelativeTime(order.createdAt)}
        </p>
        <ul className="flex flex-col gap-1 text-sm">
          {order.items.map((item) => (
            <li key={item.id}>
              <div className="flex justify-between gap-2">
                <span className="min-w-0">
                  {/* The quantity is the number kitchen staff scan for
                      first, so it gets the weight rather than the name. */}
                  <span className="font-semibold tabular-nums">
                    {item.quantity}×
                  </span>{" "}
                  {item.name}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatMoney(
                    (Number(item.price) * item.quantity).toFixed(2),
                    currency,
                  )}
                </span>
              </div>
              {item.notes ? (
                <p className="mt-0.5 border-l-2 border-brand-yellow/60 pl-2 text-xs text-muted-foreground">
                  {item.notes}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t pt-2 text-sm font-medium">
          <span>Total</span>
          <span className="tabular-nums">
            {formatMoney(order.total, currency)}
          </span>
        </div>
        {footer}
      </CardContent>
    </Card>
  );
}
