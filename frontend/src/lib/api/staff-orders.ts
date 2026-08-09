import { api } from "./client";
import type { Order, OrderStatus } from "./types";

export const staffOrdersApi = {
  list: (restaurantId: string, token: string, statuses?: OrderStatus[]) => {
    const query =
      statuses && statuses.length > 0
        ? `?status=${statuses.join(",")}`
        : "";
    return api.get<Order[]>(
      `/restaurants/${restaurantId}/orders${query}`,
      token,
    );
  },
  kitchenQueue: (restaurantId: string, token: string) =>
    api.get<Order[]>(`/restaurants/${restaurantId}/orders/kitchen`, token),
  get: (restaurantId: string, id: string, token: string) =>
    api.get<Order>(`/restaurants/${restaurantId}/orders/${id}`, token),
  updateStatus: (
    restaurantId: string,
    id: string,
    status: OrderStatus,
    token: string,
  ) =>
    api.patch<Order>(
      `/restaurants/${restaurantId}/orders/${id}/status`,
      { status },
      token,
    ),
};
