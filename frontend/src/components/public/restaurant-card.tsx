"use client";

import Link from "next/link";
import { Bike, MapPin } from "lucide-react";
import { RatingSummary } from "@/components/public/rating-summary";
import { RestaurantCover } from "@/components/public/restaurant-cover";
import type { RestaurantSummary } from "@/lib/api/types";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";

/**
 * One restaurant in the public listing. The whole card is the link — a
 * card with a separate "View" button inside it gives a thumb two targets
 * where it wants one, and this list is read on a phone first.
 *
 * Ordering is what the platform sells, but it can't start here: an order
 * belongs to a table, and only a QR scan establishes which one. So the
 * card promises exactly what the next screen delivers — the menu, the
 * rating, and how far away it is.
 */
export function RestaurantCard({
  restaurant,
}: {
  restaurant: RestaurantSummary;
}) {
  const t = useT();
  const format = useFormatters();

  return (
    <Link
      href={`/restaurants/${restaurant.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border bg-card transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <div className="relative aspect-16/10 overflow-hidden">
        <RestaurantCover
          name={restaurant.name}
          coverImageUrl={restaurant.coverImageUrl}
          logoUrl={restaurant.logoUrl}
          imageClassName="transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
        {restaurant.distanceKm !== null ? (
          <span className="absolute top-2.5 start-2.5 rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium tabular-nums shadow-sm backdrop-blur">
            {t.public.card.away(format.distance(restaurant.distanceKm))}
          </span>
        ) : null}
        {/* Only the affirmative case gets a badge. "Doesn't deliver" is
            the norm and the default, and labelling every other card with
            it would read as a flaw rather than a plain fact. */}
        {restaurant.deliveryEnabled ? (
          <span className="absolute top-2.5 end-2.5 flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground shadow-sm">
            <Bike aria-hidden className="size-3.5" />
            {t.public.card.delivery}
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-heading text-base leading-snug font-semibold">
            {restaurant.name}
          </h3>
          <RatingSummary
            rating={restaurant.rating}
            reviewCount={restaurant.reviewCount}
            className="shrink-0 pt-0.5"
          />
        </div>

        {restaurant.cuisine ? (
          <p className="text-xs font-medium tracking-wide text-primary uppercase">
            {restaurant.cuisine}
          </p>
        ) : null}

        {restaurant.description ? (
          <p className="line-clamp-2 text-sm text-muted-foreground">
            {restaurant.description}
          </p>
        ) : null}

        {restaurant.address ? (
          <p className="mt-auto flex items-start gap-1.5 pt-1 text-xs text-muted-foreground">
            <MapPin aria-hidden className="mt-px size-3.5 shrink-0" />
            <span className="line-clamp-1">{restaurant.address}</span>
          </p>
        ) : null}
      </div>
    </Link>
  );
}
