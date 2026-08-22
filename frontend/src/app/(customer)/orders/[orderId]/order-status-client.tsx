"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { OrderReviewSection } from "@/components/customer/order-review-section";
import { OrderStatusTimeline } from "@/components/customer/order-status-timeline";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { LiveIndicator } from "@/components/shared/live-indicator";
import { customerOrdersApi } from "@/lib/api/customer-orders";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useAsync } from "@/lib/hooks/use-async";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { DEFAULT_CURRENCY } from "@/lib/format";
import { createSocket } from "@/lib/socket";

export function OrderStatusClient({ orderId }: { orderId: string }) {
  const { restaurant } = useCustomer();
  const t = useT();
  const format = useFormatters();
  const currency = restaurant?.currency ?? DEFAULT_CURRENCY;

  const fetchOrder = useCallback(
    () => customerOrdersApi.get(orderId),
    [orderId],
  );
  const { data: order, error, errorStatusCode, isLoading, refetch } =
    useAsync(fetchOrder);

  const [isConnected, setIsConnected] = useState(false);
  const refetchRef = useRef(refetch);

  useEffect(() => {
    refetchRef.current = refetch;
  });

  useEffect(() => {
    const socket = createSocket();
    socket.connect();

    socket.on("connect", () => {
      setIsConnected(true);
      socket.emit("order:subscribe", { orderId });
    });
    socket.on("disconnect", () => setIsConnected(false));
    // On reconnect, re-subscribing above also re-fetches current state
    // via REST rather than trusting any buffered socket history.
    socket.on("order:subscribed", () => refetchRef.current());
    socket.on("order:updated", () => refetchRef.current());

    return () => {
      socket.disconnect();
    };
  }, [orderId]);

  if (errorStatusCode === 401 || errorStatusCode === 404) {
    return <SessionExpiredState />;
  }

  if (isLoading && !order) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <p className="py-16 text-center text-sm text-destructive">{error}</p>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-heading text-lg font-semibold">
            {t.customer.orderStatus.title}
          </p>
          <p className="text-xs text-muted-foreground">
            {t.customer.orderStatus.placedAt(format.dateTime(order.createdAt))}
          </p>
        </div>
        <LiveIndicator isConnected={isConnected} />
      </div>

      <OrderStatusTimeline status={order.status} />

      <div className="rounded-xl border p-4">
        <p className="mb-2 text-sm font-medium">
          {t.customer.orderStatus.details}
        </p>
        <ul className="flex flex-col gap-1.5 text-sm">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-2">
              <span>
                {item.quantity}× {item.name}
              </span>
              <span className="text-muted-foreground">
                {format.money(
                  (Number(item.price) * item.quantity).toFixed(2),
                  currency,
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex justify-between border-t pt-2 text-sm font-medium">
          <span>{t.common.total}</span>
          <span>{format.money(order.total, currency)}</span>
        </div>
      </div>

      {order.status === "PAID" ? (
        <OrderReviewSection orderId={order.id} />
      ) : null}
    </div>
  );
}
