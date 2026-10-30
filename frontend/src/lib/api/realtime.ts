import { api } from "./client";

/** A Supabase Realtime topic the API has authorized this caller to hear,
 * and when to ask for the next one (see backend realtime-topics.ts). */
export interface RealtimeTicket {
  topic: string;
  expiresAt: string;
}

export const realtimeApi = {
  /** The restaurant's staff feed — every order and table-call event. */
  staffTicket: (restaurantId: string, token: string) =>
    api.post<RealtimeTicket>(
      `/restaurants/${restaurantId}/realtime-ticket`,
      {},
      token,
    ),
  /** Customer side: rides the QR-scan session cookie, so only this
   * session's own order or call can be followed. */
  orderTicket: (orderId: string) =>
    api.post<RealtimeTicket>(`/realtime/orders/${orderId}/ticket`, {}),
  serverCallTicket: (callId: string) =>
    api.post<RealtimeTicket>(`/realtime/server-calls/${callId}/ticket`, {}),
};
