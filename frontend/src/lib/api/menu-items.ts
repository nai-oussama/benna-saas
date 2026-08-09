import { api } from "./client";
import type { MenuItem } from "./types";

export interface CreateMenuItemInput {
  name: string;
  description?: string;
  price: number;
  imageUrl?: string;
  available?: boolean;
  categoryId: string;
}

export type UpdateMenuItemInput = Partial<CreateMenuItemInput>;

export const menuItemsApi = {
  list: (restaurantId: string, token: string) =>
    api.get<MenuItem[]>(`/restaurants/${restaurantId}/menu-items`, token),
  create: (restaurantId: string, data: CreateMenuItemInput, token: string) =>
    api.post<MenuItem>(
      `/restaurants/${restaurantId}/menu-items`,
      data,
      token,
    ),
  update: (
    restaurantId: string,
    id: string,
    data: UpdateMenuItemInput,
    token: string,
  ) =>
    api.patch<MenuItem>(
      `/restaurants/${restaurantId}/menu-items/${id}`,
      data,
      token,
    ),
  remove: (restaurantId: string, id: string, token: string) =>
    api.delete<void>(`/restaurants/${restaurantId}/menu-items/${id}`, token),
};
