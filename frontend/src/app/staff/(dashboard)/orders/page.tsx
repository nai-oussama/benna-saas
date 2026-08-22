"use client";

import { useCallback, useState } from "react";
import { Loader2, ReceiptText, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { OrderCard } from "@/components/staff/order-card";
import { PageHeader } from "@/components/staff/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { CardGridSkeleton } from "@/components/shared/loading-skeletons";
import { ApiError } from "@/lib/api/client";
import { restaurantsApi } from "@/lib/api/restaurants";
import { staffOrdersApi } from "@/lib/api/staff-orders";
import { tablesApi } from "@/lib/api/tables";
import {
  ALLOWED_ORDER_TRANSITIONS,
  ROLE_ALLOWED_ORDER_TARGETS,
  type Order,
  type OrderStatus,
  type StaffRole,
} from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { cn } from "@/lib/utils";
import { formatOrderStatus } from "@/lib/format";

const FILTERS: { value: OrderStatus | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "PREPARING", label: "Preparing" },
  { value: "READY", label: "Ready" },
  { value: "SERVED", label: "Served" },
  { value: "PAID", label: "Paid" },
  { value: "CANCELLED", label: "Cancelled" },
];

function allowedTargetsFor(order: Order, role: StaffRole): OrderStatus[] {
  const targets = ALLOWED_ORDER_TRANSITIONS[order.status];
  const allowedForRole = ROLE_ALLOWED_ORDER_TARGETS[role];
  return allowedForRole
    ? targets.filter((target) => allowedForRole.has(target))
    : targets;
}

export default function StaffOrdersPage() {
  const { token, user } = useAuth();
  const restaurantId = useStaffRestaurantId();
  const [filter, setFilter] = useState<OrderStatus | "ALL">("ALL");

  const fetchOrders = useCallback(
    () =>
      staffOrdersApi.list(
        restaurantId,
        token as string,
        filter === "ALL" ? undefined : [filter],
      ),
    [restaurantId, token, filter],
  );
  const { data: orders, error, isLoading, refetch } = useAsync(fetchOrders);

  const fetchTables = useCallback(
    () => tablesApi.list(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: tables } = useAsync(fetchTables);

  const fetchRestaurant = useCallback(
    () => restaurantsApi.get(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: restaurant } = useAsync(fetchRestaurant);
  const currency = restaurant?.currency ?? "USD";
  const tableLabel = new Map((tables ?? []).map((t) => [t.id, t.tableNumber]));

  const [updatingId, setUpdatingId] = useState<string | null>(null);

  async function handleUpdate(order: Order, status: OrderStatus) {
    if (!token) return;
    setUpdatingId(order.id);
    try {
      await staffOrdersApi.updateStatus(restaurantId, order.id, status, token);
      refetch();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Failed to update order.",
      );
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Orders"
        description="All orders for your restaurant."
        action={
          <Button variant="outline" size="sm" onClick={refetch}>
            <RefreshCw />
            Refresh
          </Button>
        }
      />

      <div
        role="group"
        aria-label="Filter orders by status"
        className="mb-4 flex flex-wrap gap-1.5"
      >
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              filter === f.value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <CardGridSkeleton />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : orders && orders.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {orders.map((order) => {
            const targets = user ? allowedTargetsFor(order, user.role) : [];
            return (
              <OrderCard
                key={order.id}
                order={order}
                // Delivery orders have no tableId; OrderCard shows the
                // customer instead and ignores this.
                tableLabel={
                  order.tableId ? (tableLabel.get(order.tableId) ?? "?") : ""
                }
                currency={currency}
                footer={
                  targets.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {targets.map((target) => (
                        <Button
                          key={target}
                          size="sm"
                          variant={target === "CANCELLED" ? "destructive" : "outline"}
                          disabled={updatingId === order.id}
                          onClick={() => handleUpdate(order, target)}
                        >
                          {updatingId === order.id ? (
                            <Loader2 className="animate-spin" />
                          ) : null}
                          Mark {formatOrderStatus(target)}
                        </Button>
                      ))}
                    </div>
                  ) : null
                }
              />
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={ReceiptText}
          title={filter === "ALL" ? "No orders yet" : "Nothing in this status"}
          description={
            filter === "ALL"
              ? "Orders placed from a table's QR code will appear here as they come in."
              : `No orders are currently ${formatOrderStatus(filter).toLowerCase()}.`
          }
          action={
            filter === "ALL" ? null : (
              <Button variant="outline" onClick={() => setFilter("ALL")}>
                Show all orders
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
