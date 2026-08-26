import type { Metadata } from "next";
import { discoveryApi } from "@/lib/api/discovery";
import type { RestaurantSummary } from "@/lib/api/types";
import { RestaurantsBrowser } from "./restaurants-browser";

export const metadata: Metadata = {
  title: "Restaurants",
  description:
    "Every restaurant on the platform, sorted by how close they are or how well diners rated them.",
};

/**
 * Filters live in the URL so a set of results can be shared, bookmarked
 * and reloaded — the client component below takes these as its starting
 * state and keeps the URL in step as they change.
 *
 * Because they live in the URL, the server can answer the same question
 * the browser used to ask on mount: it runs the first search itself and
 * hands the results down, so the listing is in the initial HTML rather
 * than appearing a round trip after hydration. The browser takes over
 * from the first interaction onward.
 *
 * Distance is the one thing the server cannot know — coordinates come
 * from a permission prompt that only exists client-side. A `sort=nearest`
 * URL is therefore server-rendered in the API's fallback order and
 * re-fetched once the visitor grants location.
 */
export default async function RestaurantsPage({
  searchParams,
}: PageProps<"/restaurants">) {
  const { search, sort, delivery } = await searchParams;

  const initialSearch = typeof search === "string" ? search : "";
  const initialSort = sort === "nearest" ? "nearest" : "rating";
  const initialDeliveryOnly = delivery === "true";

  // A failed listing must not take the page down — the browser below
  // renders the same inline error-with-retry it always did for this case.
  let initialRestaurants: RestaurantSummary[] | null = null;
  try {
    initialRestaurants = await discoveryApi.listRestaurants({
      search: initialSearch,
      sort: initialSort,
      delivery: initialDeliveryOnly ? true : undefined,
    });
  } catch {
    initialRestaurants = null;
  }

  return (
    <RestaurantsBrowser
      initialSearch={initialSearch}
      initialSort={initialSort}
      initialDeliveryOnly={initialDeliveryOnly}
      initialRestaurants={initialRestaurants}
    />
  );
}
