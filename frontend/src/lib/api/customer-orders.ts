import { api } from "./client";
import type { Order } from "./types";

export const customerOrdersApi = {
  create: () => api.post<Order>("/orders"),
  list: () => api.get<Order[]>("/orders"),
  get: (id: string) => api.get<Order>(`/orders/${id}`),
};
