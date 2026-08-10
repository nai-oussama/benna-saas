"use client";

import { useCallback } from "react";
import Link from "next/link";
import { ChevronRight, ReceiptText } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { ListSkeleton } from "@/components/shared/loading-skeletons";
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
        <ListSkeleton count={3} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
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
        <EmptyState
          icon={ReceiptText}
          title="No orders yet"
          description="Anything you order from this table will show up here so you can track it."
          action={
            <Button nativeButton={false} render={<Link href="/menu" />}>
              Browse the menu
            </Button>
          }
        />
      )}
    </div>
  );
}
