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
  // Public listing profile — see the discovery endpoints. Latitude and
  // longitude are only accepted as a pair.
  description?: string;
  cuisine?: string;
  coverImageUrl?: string;
  latitude?: number;
  longitude?: number;
  /** The restaurant's delivery-vs-showcase choice for its public listing.
   * False is a real value here, not an empty field — always send the
   * boolean rather than dropping it when off. */
  deliveryEnabled?: boolean;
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
  /** Its own endpoint because it has its own permission: a Manager can
   * flip delivery on or off (a shift-level call) without being able to
   * edit the rest of the profile, which stays Owner-only. */
  setDeliveryEnabled: (id: string, deliveryEnabled: boolean, token: string) =>
    api.patch<Restaurant>(
      `/restaurants/${id}/delivery`,
      { deliveryEnabled },
      token,
    ),
  remove: (id: string, token: string) =>
    api.delete<void>(`/restaurants/${id}`, token),
};
