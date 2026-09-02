"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, CheckCheck, HandPlatter, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { LiveIndicator } from "@/components/shared/live-indicator";
import { CardGridSkeleton } from "@/components/shared/loading-skeletons";
import { OrderCard } from "@/components/staff/order-card";
import { PageHeader } from "@/components/staff/page-header";
import { ApiError } from "@/lib/api/client";
import { restaurantsApi } from "@/lib/api/restaurants";
import { serverCallsApi } from "@/lib/api/server-calls";
import { staffOrdersApi } from "@/lib/api/staff-orders";
import { tablesApi } from "@/lib/api/tables";
import type { Order, OrderStatus, ServerCall } from "@/lib/api/types";
import { useAuth } from "@/lib/auth/auth-context";
import { RoleGate } from "@/lib/auth/require-auth";
import { useStaffRestaurantId } from "@/lib/auth/use-staff-restaurant";
import { useAsync } from "@/lib/hooks/use-async";
import { formatRelativeTime } from "@/lib/format";
import { createSocket } from "@/lib/socket";

// The floor's two jobs, and nothing else: tables asking for a person, and
// food waiting to be carried out or settled up. Deliberately not the
// kitchen board — a server can't cook and shouldn't be offered buttons
// the API will refuse.
const SERVICE_ORDER_STATUSES: OrderStatus[] = ["READY", "SERVED"];

function ServerCallCard({
  call,
  isBusy,
  onAcknowledge,
}: {
  call: ServerCall;
  isBusy: boolean;
  onAcknowledge: () => void;
}) {
  return (
    <Card size="sm">
      <CardContent className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-yellow/20 text-brand-yellow-foreground">
            <BellRing aria-hidden className="size-4 animate-pulse" />
          </span>
          <div className="min-w-0">
            <p className="font-heading font-semibold">
              Table {call.tableNumber}
            </p>
            <p className="text-xs text-muted-foreground">
              Waiting {formatRelativeTime(call.createdAt)}
            </p>
          </div>
        </div>
        <Button size="sm" disabled={isBusy} onClick={onAcknowledge}>
          {isBusy ? <Loader2 className="animate-spin" /> : <CheckCheck />}
          I&apos;ve got this
        </Button>
      </CardContent>
    </Card>
  );
}

function ServiceBoard() {
  const { token, user, getAccessToken } = useAuth();
  const restaurantId = useStaffRestaurantId();

  const fetchCalls = useCallback(
    () => serverCallsApi.listOpen(restaurantId, token as string),
    [restaurantId, token],
  );
  const {
    data: calls,
    error: callsError,
    isLoading: callsLoading,
    refetch: refetchCalls,
  } = useAsync(fetchCalls);

  const fetchOrders = useCallback(
    () =>
      staffOrdersApi.list(restaurantId, token as string, SERVICE_ORDER_STATUSES),
    [restaurantId, token],
  );
  const {
    data: orders,
    error: ordersError,
    isLoading: ordersLoading,
    refetch: refetchOrders,
  } = useAsync(fetchOrders);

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
  const [busyId, setBusyId] = useState<string | null>(null);

  // Kept in refs so the socket effect can call the latest version without
  // listing them as dependencies and tearing the connection down on every
  // render — same pattern as the Kitchen board.
  const refetchCallsRef = useRef(refetchCalls);
  const refetchOrdersRef = useRef(refetchOrders);

  useEffect(() => {
    refetchCallsRef.current = refetchCalls;
    refetchOrdersRef.current = refetchOrders;
  });

  useEffect(() => {
    if (!token) return;

    const socket = createSocket();
    socket.connect();

    function refetchAll() {
      refetchCallsRef.current();
      refetchOrdersRef.current();
    }

    // Read fresh at emit time, never closed over.
    //
    // This is the one place a stale token genuinely breaks something.
    // The gateway authorizes a subscribe *once* and then streams
    // indefinitely, so presenting an expired token here does not produce
    // an error the user would notice — it produces a board that connects,
    // looks healthy, and silently never updates.
    //
    // It used to be safe to capture `token` in this closure because a
    // staff token lasted twelve hours. A Supabase access token lasts one,
    // and is replaced in the background, so the value captured when this
    // effect ran is routinely not the value that is valid when the socket
    // reconnects hours later.
    async function subscribe() {
      const fresh = await getAccessToken();

      if (!fresh) {
        return;
      }

      socket.emit("kitchen:subscribe", { restaurantId, token: fresh });
    }

    socket.on("connect", () => {
      setIsConnected(true);
      // The per-restaurant staff room carries both order and table-call
      // events, so one subscribe covers this whole board.
      void subscribe();
    });
    socket.on("disconnect", () => setIsConnected(false));
    // Re-read over REST on (re)subscribe rather than trusting buffered
    // socket history — after a reconnect, anything that happened while
    // disconnected would otherwise be missed.
    socket.on("kitchen:subscribed", refetchAll);
    socket.on("order:created", () => refetchOrdersRef.current());
    socket.on("order:updated", () => refetchOrdersRef.current());
    socket.on("serverCall:created", () => refetchCallsRef.current());
    // Fires when *any* server claims a call — that's what drops it off
    // everybody else's board without them touching anything.
    socket.on("serverCall:updated", () => refetchCallsRef.current());
    socket.on("error", (payload: { message: string }) => {
      toast.error(payload.message);
    });

    return () => {
      socket.disconnect();
    };
  }, [restaurantId, token, getAccessToken]);

  async function handleAcknowledge(call: ServerCall) {
    if (!token) return;
    setBusyId(call.id);
    try {
      await serverCallsApi.acknowledge(restaurantId, call.id, token);
      toast.success(`Table ${call.tableNumber} is yours`);
    } catch (err) {
      // The expected failure is a colleague claiming it a half-second
      // earlier, and the API's message names them — so show it verbatim
      // rather than a generic "failed".
      toast.error(
        err instanceof ApiError ? err.message : "Failed to take that call.",
      );
    } finally {
      setBusyId(null);
      refetchCalls();
    }
  }

  async function handleAdvance(order: Order, nextStatus: OrderStatus) {
    if (!token) return;
    setBusyId(order.id);
    try {
      await staffOrdersApi.updateStatus(
        restaurantId,
        order.id,
        nextStatus,
        token,
      );
    } catch (err) {
      // Same reasoning: "already served by Amina" is the whole point of
      // the guard and needs to reach the person about to duplicate it.
      toast.error(
        err instanceof ApiError ? err.message : "Failed to update the order.",
      );
    } finally {
      setBusyId(null);
      refetchOrders();
    }
  }

  const readyOrders = (orders ?? []).filter((o) => o.status === "READY");
  const servedOrders = (orders ?? []).filter((o) => o.status === "SERVED");

  return (
    <div>
      <PageHeader
        title="Service"
        description="Tables asking for you, and food waiting to go out."
        action={<LiveIndicator isConnected={isConnected} />}
      />

      <section className="mb-8">
        <h2 className="mb-2 px-1 text-sm font-semibold">
          Table calls
          {calls && calls.length > 0 ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {calls.length} waiting
            </span>
          ) : null}
        </h2>

        {callsLoading ? (
          <CardGridSkeleton count={2} />
        ) : callsError ? (
          <Alert variant="destructive">
            <AlertDescription>{callsError}</AlertDescription>
          </Alert>
        ) : calls && calls.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {calls.map((call) => (
              <ServerCallCard
                key={call.id}
                call={call}
                isBusy={busyId === call.id}
                onAcknowledge={() => handleAcknowledge(call)}
              />
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No tables are waiting. You&apos;ll see them here the moment
            someone presses the button.
          </p>
        )}
      </section>

      <section>
        <h2 className="mb-2 px-1 text-sm font-semibold">Orders</h2>

        {ordersLoading ? (
          <CardGridSkeleton count={3} />
        ) : ordersError ? (
          <Alert variant="destructive">
            <AlertDescription>{ordersError}</AlertDescription>
          </Alert>
        ) : readyOrders.length === 0 && servedOrders.length === 0 ? (
          <EmptyState
            icon={HandPlatter}
            title="Nothing to carry out"
            description="Orders appear here as soon as the kitchen marks them ready."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-medium text-muted-foreground">
                  Ready to serve
                </h3>
                <span className="text-xs text-muted-foreground">
                  {readyOrders.length}
                </span>
              </div>
              {readyOrders.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Nothing waiting at the pass
                </p>
              ) : (
                readyOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    tableLabel={
                      order.tableId ? (tableLabel.get(order.tableId) ?? "?") : ""
                    }
                    currency={currency}
                    footer={
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={busyId === order.id}
                        onClick={() => handleAdvance(order, "SERVED")}
                      >
                        {busyId === order.id ? (
                          <Loader2 className="animate-spin" />
                        ) : null}
                        Mark served
                      </Button>
                    }
                  />
                ))
              )}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-medium text-muted-foreground">
                  Served — awaiting payment
                </h3>
                <span className="text-xs text-muted-foreground">
                  {servedOrders.length}
                </span>
              </div>
              {servedOrders.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Nothing to settle up
                </p>
              ) : (
                servedOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    tableLabel={
                      order.tableId ? (tableLabel.get(order.tableId) ?? "?") : ""
                    }
                    currency={currency}
                    // Whoever carried it out is named on the card, so a
                    // second server can see at a glance that this table is
                    // already covered.
                    servedByYou={
                      !!user && !!order.servedById && order.servedById === user.id
                    }
                    footer={
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={busyId === order.id}
                        onClick={() => handleAdvance(order, "PAID")}
                      >
                        {busyId === order.id ? (
                          <Loader2 className="animate-spin" />
                        ) : null}
                        Mark paid
                      </Button>
                    }
                  />
                ))
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function StaffServicePage() {
  return (
    <RoleGate roles={["SERVER", "MANAGER", "OWNER"]}>
      <ServiceBoard />
    </RoleGate>
  );
}
