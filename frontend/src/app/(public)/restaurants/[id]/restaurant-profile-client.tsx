"use client";

import Link from "next/link";
import { useCallback } from "react";
import {
  ArrowLeft,
  Bike,
  Clock,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  QrCode,
  SearchX,
  UtensilsCrossed,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { StarRatingDisplay } from "@/components/shared/star-rating";
import { RatingSummary } from "@/components/public/rating-summary";
import { RestaurantCover } from "@/components/public/restaurant-cover";
import {
  DeliveryOrderPanel,
  useDeliveryBasket,
  type DeliveryBasket,
} from "@/components/public/delivery-order-panel";
import { discoveryApi } from "@/lib/api/discovery";
import type { RestaurantProfile } from "@/lib/api/types";
import { useAsync } from "@/lib/hooks/use-async";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";
import { useT } from "@/lib/i18n/i18n-provider";
import { useFormatters } from "@/lib/i18n/use-formatters";

export function RestaurantProfileClient({
  restaurantId,
}: {
  restaurantId: string;
}) {
  const t = useT();
  const fetchRestaurant = useCallback(
    () => discoveryApi.getRestaurant(restaurantId),
    [restaurantId],
  );
  // Called unconditionally, above the loading/error returns below — it's a
  // hook, so it can't sit behind the `restaurant.deliveryEnabled` check
  // that decides whether the basket is actually shown.
  const basket = useDeliveryBasket();
  const {
    data: restaurant,
    error,
    errorStatusCode,
    isLoading,
    refetch,
  } = useAsync(fetchRestaurant);

  if (isLoading) {
    return <ProfileSkeleton />;
  }

  if (errorStatusCode === 404) {
    return (
      <Shell>
        <EmptyState
          icon={SearchX}
          title={t.public.profile.notFound}
          description={t.public.profile.notFoundDescription}
          action={
            <Button
              nativeButton={false}
              render={<Link href="/restaurants" />}
              variant="outline"
            >
              {t.public.profile.browseRestaurants}
            </Button>
          }
        />
      </Shell>
    );
  }

  if (error || !restaurant) {
    return (
      <Shell>
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {error ?? t.common.somethingWentWrong}
            <Button variant="outline" size="sm" onClick={refetch}>
              {t.common.tryAgain}
            </Button>
          </AlertDescription>
        </Alert>
      </Shell>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="relative h-48 w-full overflow-hidden sm:h-64">
        <RestaurantCover
          name={restaurant.name}
          coverImageUrl={restaurant.coverImageUrl}
          logoUrl={restaurant.logoUrl}
        />
        {/* Scrim only under the back link, so the photo stays a photo. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-linear-to-b from-black/45 to-transparent"
        />
        <Link
          href="/restaurants"
          className="absolute top-4 start-4 flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {/* Points back along the reading direction, so it flips in Arabic. */}
          <ArrowLeft aria-hidden className="size-3.5 rtl:rotate-180" />
          {t.public.profile.allRestaurants}
        </Link>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6">
        <header className="flex flex-col gap-3">
          {restaurant.cuisine ? (
            <p className="text-xs font-medium tracking-widest text-primary uppercase">
              {restaurant.cuisine}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="font-heading text-3xl font-semibold tracking-tight">
              {restaurant.name}
            </h1>
            <RatingSummary
              rating={restaurant.rating}
              reviewCount={restaurant.reviewCount}
            />
            {restaurant.deliveryEnabled ? (
              <span className="flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground">
                <Bike aria-hidden className="size-3.5" />
                {t.public.profile.delivers}
              </span>
            ) : null}
          </div>
          {restaurant.description ? (
            <p className="max-w-2xl text-sm text-muted-foreground">
              {restaurant.description}
            </p>
          ) : null}
        </header>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex flex-col gap-10">
            <MenuPreview
              restaurant={restaurant}
              basket={restaurant.deliveryEnabled ? basket : null}
              t={t}
            />
            <Reviews restaurant={restaurant} t={t} />
          </div>
          <Sidebar restaurant={restaurant} basket={basket} t={t} />
        </div>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
      {children}
    </div>
  );
}

/**
 * The full menu, priced. Whether it's orderable depends on what the
 * restaurant offers: when delivery is on, each item gets an Add button
 * that fills the delivery basket. When it isn't, there is deliberately no
 * add control at all — dine-in ordering needs a cart, a cart needs a
 * session, and a session only exists after scanning a table's QR code, so
 * a button here could not work. Showing one would be the single dishonest
 * thing on the page.
 */
function MenuPreview({
  restaurant,
  basket,
  t,
}: {
  restaurant: RestaurantProfile;
  basket: DeliveryBasket | null;
  // Threaded down from the exported component above rather than re-read
  // per helper: these are private to this file and it already has it.
  t: Dictionary;
}) {
  const format = useFormatters();

  return (
    <section className="flex flex-col gap-5">
      <h2 className="font-heading text-xl font-semibold tracking-tight">
        {t.public.profile.menu}
      </h2>

      {restaurant.menu.length === 0 ? (
        <EmptyState
          icon={UtensilsCrossed}
          title={t.public.profile.menuComingSoon}
          description={t.public.profile.menuComingSoonDescription}
        />
      ) : (
        <div className="flex flex-col gap-8">
          {restaurant.menu.map((category) => (
            <div key={category.id} className="flex flex-col gap-3">
              <h3 className="font-heading text-base font-semibold">
                {category.name}
              </h3>
              <ul className="flex flex-col gap-3">
                {category.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex gap-3 rounded-xl border bg-card p-3"
                  >
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- external, unpredictable-origin URLs; next/image would require configuring every possible remote host.
                      <img
                        src={item.imageUrl}
                        alt=""
                        className="size-16 shrink-0 rounded-lg object-cover"
                      />
                    ) : null}
                    <div className="flex flex-1 flex-col gap-1">
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-sm font-medium">{item.name}</span>
                        <span className="shrink-0 text-sm font-medium tabular-nums">
                          {format.money(item.price, restaurant.currency)}
                        </span>
                      </div>
                      {item.description ? (
                        <p className="text-xs text-muted-foreground">
                          {item.description}
                        </p>
                      ) : null}
                      {basket ? (
                        <div className="mt-1 flex items-center gap-2">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => basket.add(item)}
                          >
                            <Plus />
                            Add
                          </Button>
                          {basket.quantityOf(item.id) > 0 ? (
                            <span className="text-xs font-medium text-primary tabular-nums">
                              {basket.quantityOf(item.id)} in basket
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Reviews({
  restaurant,
  t,
}: {
  restaurant: RestaurantProfile;
  t: Dictionary;
}) {
  const format = useFormatters();

  return (
    <section className="flex flex-col gap-5">
      <h2 className="font-heading text-xl font-semibold tracking-tight">
        {t.public.profile.reviews}
      </h2>

      {restaurant.reviews.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={t.public.profile.noReviews}
          description={t.public.profile.noReviewsDescription}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {restaurant.reviews.map((review) => (
            <li
              key={review.id}
              className="flex flex-col gap-2 rounded-xl border bg-card p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <StarRatingDisplay rating={review.rating} />
                <time
                  dateTime={review.createdAt}
                  className="text-xs text-muted-foreground"
                >
                  {format.dateTime(review.createdAt)}
                </time>
              </div>
              {review.comment ? (
                <p className="text-sm text-muted-foreground">
                  {review.comment}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Sidebar({
  restaurant,
  basket,
  t,
}: {
  restaurant: RestaurantProfile;
  basket: DeliveryBasket;
  t: Dictionary;
}) {
  const openingHours = readOpeningHours(restaurant.openingHours);
  const hasContactDetails = Boolean(
    restaurant.address || restaurant.phone || openingHours,
  );

  return (
    <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
      {/* Ordering, when the restaurant offers it. Shown above the QR card
          because it's the one thing on this page a visitor can act on
          right now, without standing in the restaurant. */}
      {restaurant.deliveryEnabled ? (
        <DeliveryOrderPanel
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          currency={restaurant.currency}
          basket={basket}
        />
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-brand-yellow/15 text-brand-yellow">
          <QrCode aria-hidden className="size-4.5" />
        </div>
        <h2 className="font-heading text-base font-semibold">
          {restaurant.deliveryEnabled
            ? t.public.profile.eatingIn
            : t.public.profile.orderingAt(restaurant.name)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t.public.profile.scanDescription}
        </p>
      </div>

      {hasContactDetails ? (
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5 text-sm">
          {restaurant.address ? (
            <p className="flex items-start gap-2.5">
              <MapPin
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <span>{restaurant.address}</span>
            </p>
          ) : null}
          {restaurant.phone ? (
            <p className="flex items-start gap-2.5">
              <Phone
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <a
                href={`tel:${restaurant.phone}`}
                className="rounded-md underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {restaurant.phone}
              </a>
            </p>
          ) : null}
          {openingHours ? (
            <div className="flex items-start gap-2.5">
              <Clock
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <dl className="flex flex-1 flex-col gap-1">
                {openingHours.map(([day, hours]) => (
                  <div key={day} className="flex justify-between gap-4">
                    <dt className="text-muted-foreground capitalize">{day}</dt>
                    <dd className="tabular-nums">{hours}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}

/**
 * openingHours is free-form JSON by design (see the schema docs), so only
 * the shape we can actually render — a flat map of day to a string like
 * "11:00 – 23:00" — is displayed. Anything else is skipped rather than
 * stringified into the page.
 */
function readOpeningHours(
  openingHours: Record<string, unknown> | null,
): [string, string][] | null {
  if (!openingHours) {
    return null;
  }

  const entries = Object.entries(openingHours).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );

  return entries.length > 0 ? entries : null;
}

function ProfileSkeleton() {
  const t = useT();

  return (
    <div role="status" aria-busy="true" className="flex flex-1 flex-col">
      <span className="sr-only">{t.shared.loading.restaurant}</span>
      <div aria-hidden className="flex flex-1 flex-col">
        <Skeleton className="h-48 w-full rounded-none sm:h-64" />
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-full max-w-md" />
          </div>
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="flex flex-col gap-4">
              <Skeleton className="h-6 w-24" />
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="flex flex-col gap-2 rounded-xl border p-3"
                >
                  <div className="flex justify-between gap-3">
                    <Skeleton className="h-4 w-2/5" />
                    <Skeleton className="h-4 w-14" />
                  </div>
                  <Skeleton className="h-3 w-3/5" />
                </div>
              ))}
            </div>
            <Skeleton className="h-56 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
