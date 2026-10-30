import { createHmac } from 'node:crypto';

/**
 * Names of the Supabase Realtime channels the API broadcasts on.
 *
 * Supabase Realtime is reached from the browser with the public anon key,
 * so a channel name is all a listener needs: the name *is* the
 * credential. That makes these names capabilities, and three properties
 * follow:
 *
 *   - **Unguessable.** Each carries an HMAC under REALTIME_CHANNEL_SECRET,
 *     so knowing a restaurantId or orderId gets you nothing.
 *   - **Issued only after the same checks as before.** RealtimeController
 *     hands one out to exactly the callers the old Socket.IO gateway
 *     admitted to the matching room — a live staff session for that
 *     restaurant, or the customer session that owns the order or call.
 *   - **Short-lived.** The epoch is part of the signed input, so a name
 *     stops receiving anything one epoch after it was issued. That is what
 *     takes the place of the gateway re-checking a session: a dismissed
 *     employee, or a token whose password was changed, can't renew, and
 *     the name they hold goes quiet within two epochs at most.
 *
 * Every message sent on these channels is only a "something changed"
 * signal carrying an id — clients re-read the actual state over the
 * authorized REST API — so even a leaked name reveals timing, not orders.
 */

/** 15 minutes. Bounds how long a revoked listener keeps hearing anything. */
export const TOPIC_EPOCH_MS = 15 * 60 * 1000;

export type TopicKind = 'kitchen' | 'order' | 'serverCall';

export function epochAt(nowMs: number): number {
  return Math.floor(nowMs / TOPIC_EPOCH_MS);
}

export function topicFor(
  secret: string,
  kind: TopicKind,
  id: string,
  epoch: number,
): string {
  const signature = createHmac('sha256', secret)
    .update(`${kind}:${id}:${epoch}`)
    .digest('base64url')
    .slice(0, 32);

  return `${kind}:${id}:${signature}`;
}

/** What a client is handed: the topic, and when to ask for the next one. */
export interface RealtimeTicket {
  topic: string;
  /** ISO timestamp; the end of the epoch the topic was issued for. */
  expiresAt: string;
}

export function ticketFor(
  secret: string,
  kind: TopicKind,
  id: string,
  nowMs: number,
): RealtimeTicket {
  const epoch = epochAt(nowMs);

  return {
    topic: topicFor(secret, kind, id, epoch),
    expiresAt: new Date((epoch + 1) * TOPIC_EPOCH_MS).toISOString(),
  };
}

/**
 * Where a broadcast goes: the current epoch's topic and the previous
 * one's. A client renews when its ticket expires, so for a moment after
 * each rollover it is still listening on the old name; sending to both
 * means nothing is missed in that gap.
 */
export function broadcastTopics(
  secret: string,
  kind: TopicKind,
  id: string,
  nowMs: number,
): string[] {
  const epoch = epochAt(nowMs);

  return [
    topicFor(secret, kind, id, epoch),
    topicFor(secret, kind, id, epoch - 1),
  ];
}
