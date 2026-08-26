import type { MetadataRoute } from "next";
import { discoveryApi } from "@/lib/api/discovery";
import { absoluteUrl } from "@/lib/seo/site";

/**
 * Re-generated hourly rather than pinned at build time. Restaurants sign
 * up continuously, and a sitemap frozen at the last deploy would leave
 * every one of them undiscovered until the next unrelated code change.
 */
export const revalidate = 3600;

/**
 * The API caps `limit` at 50 (MAX_DISCOVERY_LIMIT in the backend's
 * list-restaurants DTO) and defaults to 24, so this asks for the largest
 * page it will honour. Once the platform passes 50 restaurants the
 * sitemap silently stops listing the rest, and this needs either a
 * paginated discovery endpoint or generateSitemaps() splitting the output
 * into chunks. Flagged here because the failure is invisible: the sitemap
 * stays valid, it just quietly gets less complete.
 */
const SITEMAP_RESTAURANT_LIMIT = 50;

/**
 * Serves /sitemap.xml.
 *
 * Reaches for restaurants through `discoveryApi` — the same public,
 * unauthenticated source `generateMetadata` in restaurants/[id] uses, so
 * a profile that is listable is exactly a profile that is indexable, and
 * the two cannot drift apart.
 *
 * /staff/* is absent for the reason robots.ts disallows it, and the
 * customer routes (/menu, /cart, /orders, /t/<token>) are absent because
 * they require a table session that only a QR scan creates — they render
 * nothing to an anonymous crawler.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), changeFrequency: "monthly", priority: 1 },
    { url: absoluteUrl("/discover"), changeFrequency: "daily", priority: 0.9 },
    {
      url: absoluteUrl("/restaurants"),
      changeFrequency: "daily",
      priority: 0.8,
    },
  ];

  // A sitemap that 500s is worse than one missing its dynamic half: the
  // static routes above are always true, and a crawler that gets an error
  // has no reason to come back soon. If the API is unreachable this
  // degrades to the three routes that need no API at all.
  let restaurants: Awaited<ReturnType<typeof discoveryApi.listRestaurants>> =
    [];
  try {
    restaurants = await discoveryApi.listRestaurants({
      limit: SITEMAP_RESTAURANT_LIMIT,
    });
  } catch {
    return staticRoutes;
  }

  return [
    ...staticRoutes,
    // No lastModified: RestaurantSummary carries no updatedAt, and
    // stamping every entry with "now" on each regeneration would tell
    // crawlers the whole catalogue changes hourly — a claim that gets
    // the signal ignored rather than trusted.
    ...restaurants.map((restaurant) => ({
      url: absoluteUrl(`/restaurants/${restaurant.id}`),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
