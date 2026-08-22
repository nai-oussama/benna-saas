"use client";

import { Star } from "lucide-react";
import { useT } from "@/lib/i18n/i18n-provider";
import { cn } from "@/lib/utils";

/**
 * A restaurant's score in one line: filled star, the mean to one decimal,
 * and how many reviews it rests on — the count matters, since 5.0 from a
 * single diner and 4.6 from two hundred are not the same claim.
 *
 * A restaurant nobody has reviewed yet reads "New", never "0" — it hasn't
 * been rated badly, it hasn't been rated at all.
 */
export function RatingSummary({
  rating,
  reviewCount,
  className,
}: {
  rating: number | null;
  reviewCount: number;
  className?: string;
}) {
  const t = useT();

  if (rating === null) {
    return (
      <span
        className={cn(
          "text-xs font-medium text-muted-foreground tabular-nums",
          className,
        )}
      >
        {t.public.card.new}
      </span>
    );
  }

  return (
    <span
      className={cn("flex items-center gap-1 text-sm", className)}
      aria-label={t.public.card.ratingAria(rating, reviewCount)}
    >
      <Star aria-hidden className="size-3.5 fill-brand-yellow text-brand-yellow" />
      <span aria-hidden className="font-medium tabular-nums">
        {rating.toFixed(1)}
      </span>
      <span aria-hidden className="text-xs text-muted-foreground tabular-nums">
        ({reviewCount})
      </span>
    </span>
  );
}
