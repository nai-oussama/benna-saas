"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Bike,
  Compass,
  Loader2,
  Search,
  SearchX,
  Star,
  Store,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { RestaurantGridSkeleton } from "@/components/shared/loading-skeletons";
import { RestaurantCard } from "@/components/public/restaurant-card";
import type { RestaurantSort } from "@/lib/api/discovery";
import { discoveryApi } from "@/lib/api/discovery";
import type { RestaurantSummary } from "@/lib/api/types";
import { useAsync } from "@/lib/hooks/use-async";
import { useGeolocation } from "@/lib/hooks/use-geolocation";
import type { Dictionary } from "@/lib/i18n/dictionaries/en";
import { useT } from "@/lib/i18n/i18n-provider";
import { cn } from "@/lib/utils";

const SEARCH_DEBOUNCE_MS = 300;

const SORTS: { value: RestaurantSort; icon: typeof Star }[] = [
  { value: "nearest", icon: Compass },
  { value: "rating", icon: Star },
];

export function RestaurantsBrowser({
  initialSearch,
  initialSort,
  initialDeliveryOnly,
  initialRestaurants,
}: {
  initialSearch: string;
  initialSort: RestaurantSort;
  initialDeliveryOnly: boolean;
  /** The server's answer for the filters in the URL, or null if that
   * fetch failed — in which case the client retries it on mount. */
  initialRestaurants: RestaurantSummary[] | null;
}) {
  const router = useRouter();
  const t = useT();

  const [searchInput, setSearchInput] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [sort, setSort] = useState<RestaurantSort>(initialSort);
  const [deliveryOnly, setDeliveryOnly] = useState(initialDeliveryOnly);
  const { coords, status: locationStatus, request: requestLocation } =
    useGeolocation();

  useEffect(() => {
    const id = setTimeout(
      () => setDebouncedSearch(searchInput),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(id);
  }, [searchInput]);

  // Keeps the address bar honest about what's on screen, without adding a
  // history entry per keystroke.
  useEffect(() => {
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) {
      params.set("search", debouncedSearch.trim());
    }
    if (sort !== "rating") {
      params.set("sort", sort);
    }
    if (deliveryOnly) {
      params.set("delivery", "true");
    }
    const query = params.toString();
    const next = query ? `/restaurants?${query}` : "/restaurants";

    // Skip when the address bar already says this — which it does on
    // mount, since that state was read out of the URL in the first place.
    // Now that the page fetches on the server, a no-op replace is not
    // free: it asks Next to re-render the route, which re-runs the
    // listing request for results the visitor is already looking at.
    if (`${window.location.pathname}${window.location.search}` === next) {
      return;
    }

    router.replace(next, { scroll: false });
  }, [debouncedSearch, sort, deliveryOnly, router]);

  // Asking for "nearest" is the consent: the prompt only ever follows the
  // visitor choosing that sort (here, or via "Near me" on the landing
  // page), and it's asked once — a denial isn't re-asked on every render.
  useEffect(() => {
    if (sort === "nearest" && locationStatus === "idle") {
      requestLocation();
    }
  }, [sort, locationStatus, requestLocation]);

  /**
   * True while what's on screen is still exactly what the server already
   * answered: no filter touched, and no coordinates that would reorder
   * the list. The moment any of those changes, the client owns the
   * results again and fetches normally.
   *
   * A failed server fetch (null) is deliberately not pristine — that
   * falls through to a client fetch, which is what surfaces the retry.
   */
  const isPristine =
    initialRestaurants !== null &&
    debouncedSearch === initialSearch &&
    sort === initialSort &&
    deliveryOnly === initialDeliveryOnly &&
    coords === null;

  const fetchRestaurants = useCallback(
    () =>
      // Resolving with what the server already sent, rather than asking
      // for it a second time. useAsync still runs on mount; this keeps
      // that from costing a duplicate request for a list we have.
      isPristine && initialRestaurants
        ? Promise.resolve(initialRestaurants)
        : discoveryApi.listRestaurants({
            search: debouncedSearch,
            sort,
            latitude: coords?.latitude,
            longitude: coords?.longitude,
            // Undefined rather than false when the chip is off: "delivery=false"
            // would hide every restaurant that does deliver, the opposite of
            // what an untouched filter should do.
            delivery: deliveryOnly ? true : undefined,
          }),
    [isPristine, initialRestaurants, debouncedSearch, sort, coords, deliveryOnly],
  );
  const {
    data: fetchedRestaurants,
    error: fetchError,
    isLoading,
    refetch,
  } = useAsync(fetchRestaurants);

  // While pristine the server's list is rendered directly, not useAsync's
  // state. useAsync starts every mount at `data: null, isLoading: true`,
  // and reading it here would emit the skeleton during SSR — which is the
  // exact thing this page was changed to stop doing.
  const restaurants = isPristine ? initialRestaurants : fetchedRestaurants;
  const error = isPristine ? null : fetchError;
  const showSkeleton = !isPristine && isLoading;

  const isSortingByDistance = sort === "nearest" && coords !== null;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          {t.public.listing.title}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t.public.listing.description}
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            aria-label={t.public.listing.searchAria}
            placeholder={t.public.listing.searchPlaceholder}
            className="h-10 rounded-xl ps-10 text-base sm:text-sm"
          />
        </div>

        {/* Two mutually exclusive views of the same list, so it's a radio
            group rather than a pair of toggles — a screen reader hears
            "Top rated, selected, 2 of 2". */}
        <div
          role="radiogroup"
          aria-label={t.public.listing.sortAria}
          className="flex shrink-0 items-center gap-1 rounded-xl border bg-card p-1"
        >
          {SORTS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={sort === option.value}
              onClick={() => setSort(option.value)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:flex-none",
                sort === option.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <option.icon aria-hidden className="size-4" />
              {option.value === "nearest"
                ? t.public.listing.nearest
                : t.public.listing.topRated}
            </button>
          ))}
        </div>
      </div>

      {/* A filter, not a third sort — it narrows the same list rather than
          reordering it, so it's a standalone toggle with aria-pressed and
          sits apart from the sort radio group. */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={deliveryOnly}
          onClick={() => setDeliveryOnly((previous) => !previous)}
          className={cn(
            "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            deliveryOnly
              ? "border-primary bg-primary text-primary-foreground"
              : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Bike aria-hidden className="size-4" />
          {t.public.listing.delivers}
        </button>
        {deliveryOnly ? (
          <span className="text-xs text-muted-foreground">
            {t.public.listing.deliversOnly}
          </span>
        ) : null}
      </div>

      <LocationNotice
        sort={sort}
        status={locationStatus}
        onRetry={requestLocation}
        isSortingByDistance={isSortingByDistance}
        t={t}
      />

      {showSkeleton ? (
        <RestaurantGridSkeleton />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {error}
            <Button variant="outline" size="sm" onClick={refetch}>
              {t.common.tryAgain}
            </Button>
          </AlertDescription>
        </Alert>
      ) : restaurants && restaurants.length > 0 ? (
        <>
          <p className="text-xs text-muted-foreground tabular-nums">
            {t.public.listing.resultCount(
              restaurants.length,
              isSortingByDistance,
            )}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((restaurant) => (
              <RestaurantCard key={restaurant.id} restaurant={restaurant} />
            ))}
          </div>
        </>
      ) : (
        <EmptyState
          icon={debouncedSearch || deliveryOnly ? SearchX : Store}
          title={
            debouncedSearch || deliveryOnly
              ? t.public.listing.noMatches
              : t.public.listing.noneListed
          }
          description={emptyDescription(debouncedSearch, deliveryOnly, t)}
          action={
            debouncedSearch || deliveryOnly ? (
              <div className="flex flex-wrap justify-center gap-2">
                {debouncedSearch ? (
                  <Button variant="outline" onClick={() => setSearchInput("")}>
                    {t.public.listing.clearSearch}
                  </Button>
                ) : null}
                {deliveryOnly ? (
                  <Button
                    variant="outline"
                    onClick={() => setDeliveryOnly(false)}
                  >
                    {t.public.listing.showAll}
                  </Button>
                ) : null}
              </div>
            ) : null
          }
        />
      )}
    </div>
  );
}

/**
 * Names every filter that's currently narrowing the list, so an empty
 * result explains itself instead of reading as "there's nothing here".
 */
function emptyDescription(
  search: string,
  deliveryOnly: boolean,
  t: Dictionary,
): string {
  if (search && deliveryOnly) {
    return t.public.listing.emptySearchAndDelivery(search);
  }
  if (search) {
    return t.public.listing.emptySearch(search);
  }
  if (deliveryOnly) {
    return t.public.listing.emptyDelivery;
  }
  return t.public.listing.emptyDefault;
}

/**
 * Says what the list is actually sorted by whenever that isn't what was
 * asked for. Sorting silently falls back to rating when there's no fix,
 * and an unexplained order is worse than a slightly longer page.
 */
function LocationNotice({
  sort,
  status,
  onRetry,
  isSortingByDistance,
  t,
}: {
  sort: RestaurantSort;
  status: ReturnType<typeof useGeolocation>["status"];
  onRetry: () => void;
  isSortingByDistance: boolean;
  // Passed down rather than re-read via useT(): this is a private helper
  // of the component above, which already holds the dictionary.
  t: Dictionary;
}) {
  if (sort !== "nearest" || isSortingByDistance) {
    return null;
  }

  if (status === "locating") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" />
        {t.public.listing.locationFinding}
      </p>
    );
  }

  const message =
    status === "denied"
      ? t.public.listing.locationDenied
      : status === "unsupported"
        ? t.public.listing.locationUnsupported
        : t.public.listing.locationFailed;

  return (
    <Alert>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        {message}
        {status === "denied" ? null : (
          <Button variant="outline" size="sm" onClick={onRetry}>
            {t.common.tryAgain}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
