import { api } from "./client";
import type { Restaurant } from "./types";

export interface CreateRestaurantInput {
  name: string;
  logoUrl?: string;
  address?: string;
  phone?: string;
  themeColor?: string;
  currency: string;
  openingHours?: Record<string, unknown>;
}

export type UpdateRestaurantInput = Partial<CreateRestaurantInput>;

export const restaurantsApi = {
  list: (token: string) => api.get<Restaurant[]>("/restaurants", token),
  get: (id: string, token: string) =>
    api.get<Restaurant>(`/restaurants/${id}`, token),
  create: (data: CreateRestaurantInput, token: string) =>
    api.post<Restaurant>("/restaurants", data, token),
  update: (id: string, data: UpdateRestaurantInput, token: string) =>
    api.patch<Restaurant>(`/restaurants/${id}`, data, token),
  remove: (id: string, token: string) =>
    api.delete<void>(`/restaurants/${id}`, token),
};
