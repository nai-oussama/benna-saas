import { api } from "./client";
import type { Category } from "./types";

export const categoriesApi = {
  list: (restaurantId: string, token: string) =>
    api.get<Category[]>(`/restaurants/${restaurantId}/categories`, token),
  create: (
    restaurantId: string,
    data: { name: string; displayOrder?: number },
    token: string,
  ) =>
    api.post<Category>(
      `/restaurants/${restaurantId}/categories`,
      data,
      token,
    ),
  update: (
    restaurantId: string,
    id: string,
    data: { name?: string; displayOrder?: number },
    token: string,
  ) =>
    api.patch<Category>(
      `/restaurants/${restaurantId}/categories/${id}`,
      data,
      token,
    ),
  remove: (restaurantId: string, id: string, token: string) =>
    api.delete<void>(`/restaurants/${restaurantId}/categories/${id}`, token),
};
