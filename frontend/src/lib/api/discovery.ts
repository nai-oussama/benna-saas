import { api } from "./client";
import type { Order, RestaurantProfile, RestaurantSummary } from "./types";

export type RestaurantSort = "nearest" | "rating";

export interface DiscoverQuery {
  search?: string;
  sort?: RestaurantSort;
  /** Sent only after the visitor accepts the browser location prompt. */
  latitude?: number;
  longitude?: number;
  /** true = only restaurants that deliver, false = only showcase-only
   * ones, omitted = both. */
  delivery?: boolean;
  limit?: number;
}

function buildQuery({
  search,
  sort,
  latitude,
  longitude,
  delivery,
  limit,
}: DiscoverQuery): string {
  const params = new URLSearchParams();

  if (search?.trim()) {
    params.set("search", search.trim());
  }
  if (sort) {
    params.set("sort", sort);
  }
  // Coordinates are only meaningful as a pair, and the API rejects a lone
  // one — so send both or neither.
  if (latitude !== undefined && longitude !== undefined) {
    params.set("lat", String(latitude));
    params.set("lng", String(longitude));
  }
  // Omitted entirely when undefined — the API reads a missing `delivery`
  // as "show both kinds", which is not the same as delivery=false.
  if (delivery !== undefined) {
    params.set("delivery", String(delivery));
  }
  if (limit !== undefined) {
    params.set("limit", String(limit));
  }

  const queryString = params.toString();
  return queryString ? `?${queryString}` : "";
}

export interface DeliveryOrderItemInput {
  menuItemId: string;
  quantity: number;
  notes?: string;
}

export interface CreateDeliveryOrderInput {
  items: DeliveryOrderItemInput[];
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
}

/** The unauthenticated half of the customer app: browsing restaurants
 * before (or without) scanning a table QR code, and — where the restaurant
 * offers it — ordering delivery. No session cookie or staff token is
 * involved in any of these calls. */
export const discoveryApi = {
  listRestaurants: (query: DiscoverQuery = {}) =>
    api.get<RestaurantSummary[]>(`/discover/restaurants${buildQuery(query)}`),

  // Encoded because this one is called from a Server Component
  // (`restaurants/[id]/page.tsx` -> generateMetadata), so the id is a
  // route parameter reaching a fetch that runs on the Next.js server.
  // resolveApiUrl would refuse a traversal outright; encoding turns it
  // into an ordinary "no such restaurant" instead of a thrown error.
  getRestaurant: (id: string) =>
    api.get<RestaurantProfile>(
      `/discover/restaurants/${encodeURIComponent(id)}`,
    ),

  /** Only item ids and quantities are sent — prices and names come from
   * the menu server-side, so there is nothing here to tamper with. There
   * is deliberately no matching read endpoint: the order carries the
   * customer's name, phone and address. */
  placeDeliveryOrder: (
    restaurantId: string,
    input: CreateDeliveryOrderInput,
  ) =>
    api.post<Order>(
      `/discover/restaurants/${restaurantId}/delivery-orders`,
      input,
    ),
};
