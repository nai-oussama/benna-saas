"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, Check } from "lucide-react";
import { toast } from "sonner";
import { ConfirmActionDialog } from "@/components/staff/confirm-action-dialog";
import { ApiError, isSessionExpired } from "@/lib/api/client";
import { customerServerCallsApi } from "@/lib/api/server-calls";
import type { ServerCall } from "@/lib/api/types";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useT } from "@/lib/i18n/i18n-provider";
import { createSocket } from "@/lib/socket";

/**
 * "Call the server" — the button for everything the app can't do for a
 * diner: nothing on the menu appeals, the food came out wrong, they want
 * to ask about an allergy or pay in cash.
 *
 * Lives in the customer header rather than floating over the page, so
 * it's reachable from the menu, the cart and the order-status screen
 * alike without ever landing on top of the cart's checkout bar.
 *
 * Pressing it is safe to repeat: the API collapses repeat presses at the
 * same table into the one open call, so a nervous second tap doesn't
 * summon two servers.
 */
export function CallServerButton() {
  const { table } = useCustomer();
  const t = useT();
  const [call, setCall] = useState<ServerCall | null>(null);

  const isWaiting = call?.status === "OPEN";
  const isAnswered = call?.status === "ACKNOWLEDGED";

  // Restores the banner after a refresh or a screen change — without it,
  // a diner who reloads the page would think their call never landed and
  // press again.
  useEffect(() => {
    let cancelled = false;

    customerServerCallsApi
      .mine()
      .then((existing) => {
        if (!cancelled) {
          setCall(existing);
        }
      })
      // A customer with no session yet (or an expired one) simply has no
      // calls; the page's own session handling covers that case.
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const callId = call?.id ?? null;

  // Stable across renders (setCall is a useState setter), so the socket
  // effect below depends only on the call id and doesn't tear the
  // connection down every time the call object is replaced.
  const refresh = useCallback(() => {
    customerServerCallsApi
      .mine()
      .then(setCall)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    // Nothing to watch until there's an open call: an answered one is
    // already in its final state.
    if (!callId || !isWaiting) return;

    const socket = createSocket();
    socket.connect();

    socket.on("connect", () => {
      socket.emit("serverCall:subscribe", { callId });
    });
    // The event carries only ids, so re-read the call itself for the name
    // of whoever picked it up.
    socket.on("serverCall:updated", refresh);

    return () => {
      socket.disconnect();
    };
  }, [callId, isWaiting, refresh]);

  async function handleCall() {
    try {
      const raised = await customerServerCallsApi.raise();
      setCall(raised);
      toast.success(t.customer.callServer.notified);
    } catch (err) {
      toast.error(
        isSessionExpired(err)
          ? t.customer.callServer.rescan
          : err instanceof ApiError
            ? err.message
            : t.customer.callServer.failed,
      );
    }
  }

  // Answered calls stay visible as a quiet confirmation rather than
  // snapping back to the plain button — the diner should be able to see
  // that somebody is coming, and who.
  if (isAnswered) {
    return (
      <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary">
        <Check aria-hidden className="size-3.5" />
        {call?.acknowledgedByName
          ? t.customer.callServer.onTheWayNamed(call.acknowledgedByName)
          : t.customer.callServer.onTheWay}
      </span>
    );
  }

  if (isWaiting) {
    return (
      <span
        className="flex shrink-0 items-center gap-1.5 rounded-full bg-brand-yellow/20 px-3 py-1.5 text-xs font-medium text-brand-yellow-foreground"
        // Announced once when it appears, so a screen-reader user gets the
        // same confirmation the visual badge gives.
        role="status"
      >
        <BellRing aria-hidden className="size-3.5 animate-pulse" />
        {t.customer.callServer.called}
      </span>
    );
  }

  return (
    <ConfirmActionDialog
      triggerContent={
        <>
          <BellRing />
          {t.customer.callServer.button}
        </>
      }
      triggerVariant="outline"
      triggerSize="sm"
      title={
        table
          ? t.customer.callServer.titleWithTable(table.tableNumber)
          : t.customer.callServer.titleWithoutTable
      }
      description={t.customer.callServer.description}
      confirmLabel={t.customer.callServer.confirm}
      // Not a destructive action: this asks for help, it doesn't undo
      // anything, so it gets the normal button rather than the red one.
      destructive={false}
      onConfirm={handleCall}
    />
  );
}
