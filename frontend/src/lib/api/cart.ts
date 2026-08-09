import { api } from "./client";
import type { CartItemRecord, CartSummary } from "./types";

export const cartApi = {
  get: () => api.get<CartSummary>("/cart"),
  addItem: (menuItemId: string, quantity?: number, notes?: string) =>
    api.post<CartItemRecord>("/cart/items", { menuItemId, quantity, notes }),
  updateItem: (id: string, data: { quantity?: number; notes?: string }) =>
    api.patch<CartItemRecord>(`/cart/items/${id}`, data),
  removeItem: (id: string) => api.delete<void>(`/cart/items/${id}`),
};
