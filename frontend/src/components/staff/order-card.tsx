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
          <span className="font-medium">Table {tableLabel}</span>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-xs text-muted-foreground">
          {formatRelativeTime(order.createdAt)}
        </p>
        <ul className="flex flex-col gap-1 text-sm">
          {order.items.map((item) => (
            <li key={item.id}>
              <div className="flex justify-between gap-2">
                <span>
                  {item.quantity}× {item.name}
                </span>
                <span className="text-muted-foreground">
                  {formatMoney(
                    (Number(item.price) * item.quantity).toFixed(2),
                    currency,
                  )}
                </span>
              </div>
              {item.notes ? (
                <p className="text-xs text-muted-foreground">{item.notes}</p>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t pt-2 text-sm font-medium">
          <span>Total</span>
          <span>{formatMoney(order.total, currency)}</span>
        </div>
        {footer}
      </CardContent>
    </Card>
  );
}
