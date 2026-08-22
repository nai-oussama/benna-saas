import type { Metadata } from "next";
import { discoveryApi } from "@/lib/api/discovery";
import { RestaurantProfileClient } from "./restaurant-profile-client";

/**
 * These pages get shared as links, so the tab title and preview should name
 * the actual restaurant. The lookup is a public GET with no session, and a
 * failure here (API down, id not found) must not take the page with it —
 * the client component below renders the real not-found/error state.
 */
export async function generateMetadata({
  params,
}: PageProps<"/restaurants/[id]">): Promise<Metadata> {
  const { id } = await params;

  try {
    const restaurant = await discoveryApi.getRestaurant(id);
    return {
      title: restaurant.name,
      description:
        restaurant.description ??
        `See the menu, ratings and address for ${restaurant.name}.`,
    };
  } catch {
    return { title: "Restaurant" };
  }
}

export default async function RestaurantProfilePage({
  params,
}: PageProps<"/restaurants/[id]">) {
  const { id } = await params;
  return <RestaurantProfileClient restaurantId={id} />;
}
