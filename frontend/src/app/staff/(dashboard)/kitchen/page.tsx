"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Wifi, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { OrderCard } from "@/components/staff/order-card";
import { PageHeader } from "@/components/staff/page-header";
import { ApiError } from "@/lib/api/client";
import { restaurantsApi } from "@/lib/api/restaurants";
import { staffOrdersApi } from "@/lib/api/staff-orders";
import { tablesApi } from "@/lib/api/tables";
import type { Order, OrderStatus } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { createSocket } from "@/lib/socket";

const COLUMNS: { status: OrderStatus; label: string; nextStatus?: OrderStatus; actionLabel?: string }[] = [
  { status: "PENDING", label: "Pending", nextStatus: "ACCEPTED", actionLabel: "Accept" },
  { status: "ACCEPTED", label: "Accepted", nextStatus: "PREPARING", actionLabel: "Start preparing" },
  { status: "PREPARING", label: "Preparing", nextStatus: "READY", actionLabel: "Mark ready" },
  { status: "READY", label: "Ready", nextStatus: undefined, actionLabel: undefined },
];

export default function KitchenDashboardPage() {
  const { token } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchQueue = useCallback(
    () => staffOrdersApi.kitchenQueue(restaurantId, token as string),
    [restaurantId, token],
  );
  const { data: orders, error, isLoading, refetch } = useAsync(fetchQueue);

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

  const [isConnected, setIsConnected] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const refetchRef = useRef(refetch);

  useEffect(() => {
    refetchRef.current = refetch;
  });

  useEffect(() => {
    if (!token) return;

    const socket = createSocket();
    socket.connect();

    function subscribe() {
      socket.emit("kitchen:subscribe", { restaurantId, token });
    }

    socket.on("connect", () => {
      setIsConnected(true);
      subscribe();
    });
    socket.on("disconnect", () => setIsConnected(false));
    // Re-fetches current state via REST on (re)subscribe rather than
    // relying on any buffered socket history — matters most after a
    // reconnect, where events fired while disconnected would otherwise
    // be silently missed.
    socket.on("kitchen:subscribed", () => refetchRef.current());
    socket.on("order:created", () => refetchRef.current());
    socket.on("order:updated", () => refetchRef.current());
    socket.on("error", (payload: { message: string }) => {
      toast.error(payload.message);
    });

    return () => {
      socket.disconnect();
    };
  }, [restaurantId, token]);

  async function handleAdvance(order: Order, nextStatus: OrderStatus) {
    if (!token) return;
    setUpdatingId(order.id);
    try {
      await staffOrdersApi.updateStatus(restaurantId, order.id, nextStatus, token);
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
        title="Kitchen"
        description="Orders sorted oldest first. Move each order forward as it's worked."
        action={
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
        }
      />

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((column) => {
            const columnOrders = (orders ?? []).filter(
              (o) => o.status === column.status,
            );
            return (
              <div key={column.status} className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-sm font-semibold">{column.label}</h2>
                  <span className="text-xs text-muted-foreground">
                    {columnOrders.length}
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {columnOrders.length === 0 ? (
                    <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                      No orders
                    </p>
                  ) : (
                    columnOrders.map((order) => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        tableLabel={tableLabel.get(order.tableId) ?? "?"}
                        currency={currency}
                        footer={
                          column.nextStatus && column.actionLabel ? (
                            <Button
                              size="sm"
                              className="w-full"
                              disabled={updatingId === order.id}
                              onClick={() =>
                                handleAdvance(order, column.nextStatus as OrderStatus)
                              }
                            >
                              {updatingId === order.id ? (
                                <Loader2 className="animate-spin" />
                              ) : null}
                              {column.actionLabel}
                            </Button>
                          ) : null
                        }
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
