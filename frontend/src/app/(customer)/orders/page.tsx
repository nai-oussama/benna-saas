"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { OrderStatusBadge } from "@/components/shared/order-status-badge";
import { SessionExpiredState } from "@/components/customer/session-expired";
import { customerOrdersApi } from "@/lib/api/customer-orders";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useAsync } from "@/lib/hooks/use-async";
import { formatDateTime, formatMoney } from "@/lib/format";

export default function CustomerOrdersPage() {
  const { restaurant } = useCustomer();
  const currency = restaurant?.currency ?? "USD";

  const fetchOrders = useCallback(() => customerOrdersApi.list(), []);
  const { data: orders, error, errorStatusCode, isLoading } =
    useAsync(fetchOrders);

  if (errorStatusCode === 401) {
    return <SessionExpiredState />;
  }

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      <h1 className="font-heading text-lg font-semibold">Your orders</h1>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-16 text-center text-sm text-destructive">{error}</p>
      ) : orders && orders.length > 0 ? (
        <div className="flex flex-col gap-2">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/orders/${order.id}`}
              className="flex items-center justify-between gap-3 rounded-xl border p-3 hover:bg-muted/50"
            >
              <div>
                <div className="mb-1 flex items-center gap-2">
                  <OrderStatusBadge status={order.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(order.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">
                  {formatMoney(order.total, currency)}
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">
          You haven&apos;t placed any orders yet.
        </p>
      )}
    </div>
  );
}
