import { api } from "./client";
import type { ServerCall } from "./types";

/**
 * Staff side of "call the server", nested under the owning restaurant
 * like orders. Reading the board is open to any signed-in staff;
 * acknowledging is limited server-side to the roles that can walk to the
 * table (Server, Manager, Owner, Admin).
 */
export const serverCallsApi = {
  listOpen: (restaurantId: string, token: string) =>
    api.get<ServerCall[]>(`/restaurants/${restaurantId}/server-calls`, token),
  acknowledge: (restaurantId: string, id: string, token: string) =>
    api.post<ServerCall>(
      `/restaurants/${restaurantId}/server-calls/${id}/acknowledge`,
      {},
      token,
    ),
};

/**
 * Customer side. No token — these ride the QR-scan session cookie, which
 * is also where the restaurant and table come from, so there is nothing
 * to pass and no table but your own to buzz.
 */
export const customerServerCallsApi = {
  // Idempotent: pressing again while a call is already open returns that
  // same call rather than raising a second one.
  raise: () => api.post<ServerCall>("/server-calls", {}),
  mine: () => api.get<ServerCall | null>("/server-calls/mine"),
};
