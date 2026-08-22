"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useOptionalT } from "@/lib/i18n/i18n-provider";

/**
 * Loading placeholders shaped like the content they stand in for, used
 * instead of a centred spinner on every view whose final layout is known
 * ahead of the response. Holding the eventual shape stops the page from
 * jumping when data lands, which is most of what makes a dashboard feel
 * settled rather than busy.
 *
 * Each export wraps itself in role="status" with a visually-hidden label
 * so the pulse isn't the only signal that something is loading — the
 * bars themselves are aria-hidden, since a screen reader has nothing
 * useful to say about a grey rectangle.
 */
function LoadingRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden>{children}</div>
    </div>
  );
}

/** Matches the bordered table wrapper used by every staff CRUD list. */
export function TableSkeleton({
  rows = 5,
  columns = 4,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <LoadingRegion label="Loading table" className="rounded-xl border">
      <div className="flex items-center gap-4 border-b px-4 py-3">
        {Array.from({ length: columns }).map((_, index) => (
          <Skeleton
            key={index}
            className="h-3.5"
            style={{ width: index === 0 ? "28%" : "14%" }}
          />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="flex items-center gap-4 px-4 py-3.5 not-last:border-b"
        >
          {Array.from({ length: columns }).map((_, colIndex) => (
            <Skeleton
              key={colIndex}
              className="h-4"
              style={{ width: colIndex === 0 ? "34%" : "16%" }}
            />
          ))}
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Matches the order-card grids on the Orders and Kitchen boards. */
export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <LoadingRegion
      label="Loading orders"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: count }).map((_, index) => (
        <Card key={index} size="sm">
          <CardContent className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="h-3 w-24" />
            <div className="flex flex-col gap-1.5 pt-1">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-4/5" />
            </div>
            <div className="flex justify-between border-t pt-2.5">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-16" />
            </div>
          </CardContent>
        </Card>
      ))}
    </LoadingRegion>
  );
}

/** Matches the Kitchen board: four status columns, each with a header. */
export function KitchenBoardSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <LoadingRegion
      label="Loading kitchen queue"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {Array.from({ length: columns }).map((_, columnIndex) => (
        <div key={columnIndex} className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-4" />
          </div>
          {Array.from({ length: 2 }).map((_, cardIndex) => (
            <Card key={cardIndex} size="sm">
              <CardContent className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3.5 w-full" />
                <div className="flex justify-between border-t pt-2.5">
                  <Skeleton className="h-4 w-12" />
                  <Skeleton className="h-4 w-16" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Matches the stacked row lists (customer orders, staff reviews). */
export function ListSkeleton({ count = 4 }: { count?: number }) {
  const t = useOptionalT();

  return (
    <LoadingRegion
      label={t.shared.loading.list}
      className="flex flex-col gap-2.5"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="flex items-center justify-between gap-3 rounded-xl border p-3.5"
        >
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Matches the StatCard row at the top of the analytics dashboard. */
export function StatCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <LoadingRegion
      label="Loading statistics"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {Array.from({ length: count }).map((_, index) => (
        <Card key={index}>
          <CardContent className="flex items-center gap-3">
            <Skeleton className="size-9 shrink-0 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-5 w-16" />
            </div>
          </CardContent>
        </Card>
      ))}
    </LoadingRegion>
  );
}

/** Matches a card-wrapped settings form (label + control per field). */
export function FormSkeleton({ fields = 6 }: { fields?: number }) {
  return (
    <LoadingRegion label="Loading form">
      <Card>
        <CardContent className="flex flex-col gap-4">
          {Array.from({ length: fields }).map((_, index) => (
            <div key={index} className="flex flex-col gap-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
          ))}
          <Skeleton className="h-8 w-32 rounded-lg" />
        </CardContent>
      </Card>
    </LoadingRegion>
  );
}

/** Matches a titled card wrapping a BarList (the analytics charts). */
export function ChartCardSkeleton({ bars = 5 }: { bars?: number }) {
  return (
    <LoadingRegion label="Loading chart">
      <Card>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-3 w-56" />
          </div>
          <div className="flex flex-col gap-3">
            {Array.from({ length: bars }).map((_, index) => (
              <div key={index} className="flex flex-col gap-1.5">
                <div className="flex justify-between gap-3">
                  <Skeleton className="h-3.5 w-1/3" />
                  <Skeleton className="h-3.5 w-12" />
                </div>
                {/* Bars step down in width so the placeholder reads as a
                    ranked list rather than a uniform block. */}
                <Skeleton
                  className="h-2"
                  style={{ width: `${100 - index * 15}%` }}
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </LoadingRegion>
  );
}

/** Matches the public restaurant listing's cover-image card grid. */
export function RestaurantGridSkeleton({ count = 6 }: { count?: number }) {
  const t = useOptionalT();

  return (
    <LoadingRegion
      label={t.shared.loading.restaurants}
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-2xl border">
          <Skeleton className="aspect-16/10 rounded-none" />
          <div className="flex flex-col gap-2 p-4">
            <div className="flex justify-between gap-3">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-4 w-12" />
            </div>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}

/** Matches the customer menu's category → item-row structure. */
export function MenuSkeleton({ sections = 2 }: { sections?: number }) {
  const t = useOptionalT();

  return (
    <LoadingRegion label={t.shared.loading.menu} className="flex flex-col gap-6">
      {Array.from({ length: sections }).map((_, sectionIndex) => (
        <div key={sectionIndex} className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 3 }).map((_, itemIndex) => (
            <div
              key={itemIndex}
              className="flex gap-3 rounded-xl border bg-card p-3"
            >
              <Skeleton className="size-16 shrink-0 rounded-lg" />
              <div className="flex flex-1 flex-col gap-2">
                <div className="flex justify-between gap-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-4 w-12" />
                </div>
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="mt-1 h-6 w-16 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </LoadingRegion>
  );
}
