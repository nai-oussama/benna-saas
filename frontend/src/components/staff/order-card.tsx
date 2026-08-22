import { Bike, HandPlatter, MapPin, Phone } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { OrderStatusBadge } from "@/components/shared/order-status-badge";
import { formatMoney, formatRelativeTime } from "@/lib/format";
import type { Order } from "@/lib/api/types";

/**
 * One order, dine-in or delivery. A delivery order has no table — where
 * the table number would be it carries the customer's name, and the
 * address and phone the kitchen needs to actually send it out. Those
 * details are the whole difference between the two, so they sit at the
 * top of the card rather than being tucked below the items.
 */
export function OrderCard({
  order,
  tableLabel,
  currency,
  footer,
  servedByYou = false,
}: {
  order: Order;
  /** Ignored for delivery orders, which have no table. */
  tableLabel: string;
  currency: string;
  footer?: React.ReactNode;
  /** Marks an order the signed-in server carried out themselves. Only
   * meaningful on the Service board, where several servers look at the
   * same list and each needs to pick their own tables out of it. */
  servedByYou?: boolean;
}) {
  const isDelivery = order.type === "DELIVERY";

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 font-heading font-semibold">
            {isDelivery ? (
              <>
                <Bike aria-hidden className="size-4 shrink-0 text-primary" />
                <span className="truncate">
                  {order.customerName ?? "Delivery"}
                </span>
              </>
            ) : (
              `Table ${tableLabel}`
            )}
          </span>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-xs text-muted-foreground">
          {formatRelativeTime(order.createdAt)}
        </p>
        {servedByYou ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <HandPlatter aria-hidden className="size-3.5 shrink-0" />
            You served this table
          </p>
        ) : null}

        {isDelivery ? (
          <div className="flex flex-col gap-1 rounded-lg bg-muted/60 p-2 text-xs">
            {order.deliveryAddress ? (
              <p className="flex items-start gap-1.5">
                <MapPin aria-hidden className="mt-px size-3.5 shrink-0 text-muted-foreground" />
                <span>{order.deliveryAddress}</span>
              </p>
            ) : null}
            {order.customerPhone ? (
              <p className="flex items-start gap-1.5">
                <Phone aria-hidden className="mt-px size-3.5 shrink-0 text-muted-foreground" />
                {/* Tappable: staff read these on a phone behind the pass,
                    and calling the customer back is the common case. */}
                <a
                  href={`tel:${order.customerPhone}`}
                  className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {order.customerPhone}
                </a>
              </p>
            ) : null}
          </div>
        ) : null}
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
