"use client";

import Link from "next/link";
import { useCallback } from "react";
import { ArrowRight, Store } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { RestaurantGridSkeleton } from "@/components/shared/loading-skeletons";
import { RestaurantCard } from "@/components/public/restaurant-card";
import { discoveryApi } from "@/lib/api/discovery";
import { useAsync } from "@/lib/hooks/use-async";
import { useT } from "@/lib/i18n/i18n-provider";

const PREVIEW_COUNT = 6;

/**
 * The landing page's proof that there's something here: the best-reviewed
 * restaurants on the platform, fetched client-side like every other view
 * in this app so there's one API path and one set of error states.
 *
 * A failed request renders nothing rather than an alert — the listing page
 * is one tap away and owns the retry, and a broken strip shouldn't be the
 * first thing a visitor sees on the front page.
 */
export function TopRatedRestaurants() {
  const t = useT();
  const fetchTopRated = useCallback(
    () => discoveryApi.listRestaurants({ sort: "rating", limit: PREVIEW_COUNT }),
    [],
  );
  const { data: restaurants, error, isLoading } = useAsync(fetchTopRated);

  if (error) {
    return null;
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-xl font-semibold tracking-tight">
            {t.public.discover.bestReviewed}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t.public.discover.bestReviewedDescription}
          </p>
        </div>
        <Link
          href="/restaurants"
          className="flex shrink-0 items-center gap-1 rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t.public.discover.seeAll}
          {/* Points along the reading direction, so it flips in Arabic. */}
          <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
        </Link>
      </div>

      {isLoading ? (
        <RestaurantGridSkeleton count={3} />
      ) : restaurants && restaurants.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((restaurant) => (
            <RestaurantCard key={restaurant.id} restaurant={restaurant} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Store}
          title={t.public.listing.noneListed}
          description={t.public.listing.emptyDefault}
        />
      )}
    </section>
  );
}
