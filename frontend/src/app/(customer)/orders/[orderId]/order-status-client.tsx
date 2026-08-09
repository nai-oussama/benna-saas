"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Wifi, WifiOff } from "lucide-react";
import { OrderReviewSection } from "@/components/customer/order-review-section";
import { OrderStatusTimeline } from "@/components/customer/order-status-timeline";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { customerOrdersApi } from "@/lib/api/customer-orders";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useAsync } from "@/lib/hooks/use-async";
import { formatDateTime, formatMoney } from "@/lib/format";
import { createSocket } from "@/lib/socket";

export function OrderStatusClient({ orderId }: { orderId: string }) {
  const { restaurant } = useCustomer();
  const currency = restaurant?.currency ?? "USD";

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
          <p className="font-heading text-lg font-semibold">Order status</p>
          <p className="text-xs text-muted-foreground">
            Placed {formatDateTime(order.createdAt)}
          </p>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {isConnected ? (
            <>
              <Wifi className="size-3.5 text-emerald-600" />
              Live
            </>
          ) : (
            <>
              <WifiOff className="size-3.5" />
              Connecting…
            </>
          )}
        </span>
      </div>

      <OrderStatusTimeline status={order.status} />

      <div className="rounded-xl border p-4">
        <p className="mb-2 text-sm font-medium">Order details</p>
        <ul className="flex flex-col gap-1.5 text-sm">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-2">
              <span>
                {item.quantity}× {item.name}
              </span>
              <span className="text-muted-foreground">
                {formatMoney(
                  (Number(item.price) * item.quantity).toFixed(2),
                  currency,
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex justify-between border-t pt-2 text-sm font-medium">
          <span>Total</span>
          <span>{formatMoney(order.total, currency)}</span>
        </div>
      </div>

      {order.status === "PAID" ? (
        <OrderReviewSection orderId={order.id} />
      ) : null}
    </div>
  );
}
