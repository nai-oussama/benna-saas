import type { RealtimeChannel } from "@supabase/supabase-js";
import type { RealtimeTicket } from "@/lib/api/realtime";
import { getSupabaseClient } from "@/lib/supabase/client";

const RETRY_MS = 15_000;

export interface LiveFeedOptions {
  /** Asks the API for a topic. Called again whenever the last one expires,
   * so a staff page should read a fresh access token inside it. */
  getTicket: () => Promise<RealtimeTicket>;
  /** Handlers by event name. Every event is only a "something changed"
   * signal — re-read the real state over REST. */
  events: Record<string, () => void>;
  /** On every (re)subscribe: catch up on anything missed while away. */
  onSubscribed?: () => void;
  onStatusChange?: (connected: boolean) => void;
  /** A ticket the API refused (expired session, wrong restaurant...). */
  onError?: (error: unknown) => void;
}

/**
 * Live updates over Supabase Realtime, replacing the Socket.IO
 * connection.
 *
 * A topic name is the credential here — Realtime is reached with the
 * public anon key — so each one is handed out by the API after the same
 * checks the old socket gateway made, and expires after 15 minutes. This
 * keeps renewing it: the new channel is joined before the old one is
 * left, and the API broadcasts to both for an epoch, so nothing falls in
 * the gap.
 *
 * Returns an unsubscribe function for an effect's cleanup.
 */
export function subscribeLiveFeed(options: LiveFeedOptions): () => void {
  const supabase = getSupabaseClient();
  let stopped = false;
  let current: RealtimeChannel | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Report a refusal once per outage, not on every 15-second retry.
  let failing = false;

  function schedule(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void connect(), ms);
  }

  async function connect() {
    if (stopped) return;

    let ticket: RealtimeTicket;
    try {
      ticket = await options.getTicket();
    } catch (error) {
      if (stopped) return;
      options.onStatusChange?.(false);
      if (!failing) options.onError?.(error);
      failing = true;
      schedule(RETRY_MS);
      return;
    }

    if (stopped) return;
    failing = false;

    let channel = supabase.channel(ticket.topic);
    for (const [event, handler] of Object.entries(options.events)) {
      channel = channel.on("broadcast", { event }, () => handler());
    }

    const previous = current;
    current = channel;

    channel.subscribe((status) => {
      if (stopped || current !== channel) return;

      if (status === "SUBSCRIBED") {
        options.onStatusChange?.(true);
        options.onSubscribed?.();
        if (previous) void supabase.removeChannel(previous);
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        options.onStatusChange?.(false);
        schedule(RETRY_MS);
      }
    });

    // Renew at expiry, spread over a few seconds so a room full of
    // tablets doesn't ask in the same instant.
    const renewIn =
      new Date(ticket.expiresAt).getTime() - Date.now() + Math.random() * 5000;
    schedule(Math.max(renewIn, 1000));
  }

  void connect();

  return () => {
    stopped = true;
    clearTimeout(timer);
    if (current) void supabase.removeChannel(current);
    current = null;
  };
}
