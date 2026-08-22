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
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { DEFAULT_CURRENCY } from "@/lib/format";

export default function CustomerOrdersPage() {
  const { restaurant } = useCustomer();
  const t = useT();
  const format = useFormatters();
  const currency = restaurant?.currency ?? DEFAULT_CURRENCY;

  const fetchOrders = useCallback(() => customerOrdersApi.list(), []);
  const { data: orders, error, errorStatusCode, isLoading } =
    useAsync(fetchOrders);

  if (errorStatusCode === 401) {
    return <SessionExpiredState />;
  }

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      <h1 className="font-heading text-lg font-semibold">
        {t.customer.orders.title}
      </h1>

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
                  {format.dateTime(order.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">
                  {format.money(order.total, currency)}
                </span>
                {/* Points along the reading direction, so it flips in Arabic. */}
                <ChevronRight className="size-4 text-muted-foreground rtl:rotate-180" />
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={ReceiptText}
          title={t.customer.orders.empty}
          description={t.customer.orders.emptyDescription}
          action={
            <Button nativeButton={false} render={<Link href="/menu" />}>
              {t.customer.orders.browseMenu}
            </Button>
          }
        />
      )}
    </div>
  );
}
