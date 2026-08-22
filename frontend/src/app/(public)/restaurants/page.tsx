import type { Metadata } from "next";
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
 */
export default async function RestaurantsPage({
  searchParams,
}: PageProps<"/restaurants">) {
  const { search, sort, delivery } = await searchParams;

  return (
    <RestaurantsBrowser
      initialSearch={typeof search === "string" ? search : ""}
      initialSort={sort === "nearest" ? "nearest" : "rating"}
      initialDeliveryOnly={delivery === "true"}
    />
  );
}
