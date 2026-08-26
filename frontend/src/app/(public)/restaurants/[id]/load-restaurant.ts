import { cache } from "react";
import { ApiError } from "@/lib/api/client";
import { discoveryApi } from "@/lib/api/discovery";
import type { RestaurantProfile } from "@/lib/api/types";

const NOT_FOUND_STATUS = 404;

/**
 * The three outcomes the profile page renders. Modelled as data rather
 * than thrown, because two of them are ordinary answers — a mistyped id
 * and an API that is briefly down are both things the page has a designed
 * state for, not crashes for an error boundary.
 */
export type RestaurantLoad =
  | { status: "ok"; restaurant: RestaurantProfile }
  | { status: "not-found" }
  /** `message` is the API's own text when it gave one; absent otherwise,
   * so the client can fall back to a localized generic. */
  | { status: "error"; message?: string };

/**
 * Loads one restaurant profile for the page *and* its metadata.
 *
 * Wrapped in React's `cache` so `generateMetadata` and the page body
 * share a single request instead of each issuing their own — they run in
 * the same render pass and ask for the exact same id. Next memoizes
 * `fetch` across those two on its own, but this memoizes the resolved
 * outcome, which keeps the error branches from being re-derived and
 * survives any future change to how `api.get` issues the request.
 */
export const loadRestaurant = cache(
  async (id: string): Promise<RestaurantLoad> => {
    try {
      return { status: "ok", restaurant: await discoveryApi.getRestaurant(id) };
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === NOT_FOUND_STATUS) {
        return { status: "not-found" };
      }
      return {
        status: "error",
        message: error instanceof ApiError ? error.message : undefined,
      };
    }
  },
);
