import type { Metadata } from "next";
import { loadRestaurant } from "./load-restaurant";
import { RestaurantProfileClient } from "./restaurant-profile-client";

/**
 * These pages get shared as links, so the tab title and preview should name
 * the actual restaurant. The lookup is a public GET with no session, and a
 * failure here (API down, id not found) must not take the page with it —
 * the client component below renders the real not-found/error state.
 *
 * `loadRestaurant` is memoized per request, so this shares one API call
 * with the page body rather than doubling it.
 */
export async function generateMetadata({
  params,
}: PageProps<"/restaurants/[id]">): Promise<Metadata> {
  const { id } = await params;
  const result = await loadRestaurant(id);

  if (result.status !== "ok") {
    return { title: "Restaurant" };
  }

  const { restaurant } = result;

  return {
    title: restaurant.name,
    description:
      restaurant.description ??
      `See the menu, ratings and address for ${restaurant.name}.`,
  };
}

/**
 * Fetches on the server and hands the result down, so the restaurant's
 * name, description, full menu and reviews are in the initial HTML. The
 * component below stays a client component — it owns the delivery basket
 * and the localized copy — but it no longer fetches anything.
 */
export default async function RestaurantProfilePage({
  params,
}: PageProps<"/restaurants/[id]">) {
  const { id } = await params;
  const result = await loadRestaurant(id);

  return <RestaurantProfileClient result={result} />;
}
