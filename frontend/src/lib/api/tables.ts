import { api } from "./client";
import type { Table } from "./types";

export const tablesApi = {
  list: (restaurantId: string, token: string) =>
    api.get<Table[]>(`/restaurants/${restaurantId}/tables`, token),
  get: (restaurantId: string, id: string, token: string) =>
    api.get<Table>(`/restaurants/${restaurantId}/tables/${id}`, token),
  create: (restaurantId: string, tableNumber: string, token: string) =>
    api.post<Table>(
      `/restaurants/${restaurantId}/tables`,
      { tableNumber },
      token,
    ),
  update: (
    restaurantId: string,
    id: string,
    data: { tableNumber?: string },
    token: string,
  ) =>
    api.patch<Table>(
      `/restaurants/${restaurantId}/tables/${id}`,
      data,
      token,
    ),
  remove: (restaurantId: string, id: string, token: string) =>
    api.delete<void>(`/restaurants/${restaurantId}/tables/${id}`, token),
  regenerateQr: (restaurantId: string, id: string, token: string) =>
    api.post<Table>(
      `/restaurants/${restaurantId}/tables/${id}/regenerate-qr`,
      undefined,
      token,
    ),
};
