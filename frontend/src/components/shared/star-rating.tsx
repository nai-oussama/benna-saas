"use client";

import { Star } from "lucide-react";
import { useOptionalT } from "@/lib/i18n/i18n-provider";
import { cn } from "@/lib/utils";

/** Read-only display of a 1-5 rating. */
export function StarRatingDisplay({
  rating,
  className,
}: {
  rating: number;
  className?: string;
}) {
  const t = useOptionalT();

  return (
    // The filled-star count is the entire content here, so the group
    // carries the label and the individual stars are decorative — five
    // separate "star" announcements would say nothing about the rating.
    <div
      role="img"
      aria-label={t.shared.stars.displayAria(rating)}
      className={cn("flex items-center gap-0.5", className)}
    >
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          aria-hidden
          className={cn(
            "size-4",
            value <= rating
              ? "fill-brand-yellow text-brand-yellow"
              : "fill-none text-muted-foreground/40",
          )}
        />
      ))}
    </div>
  );
}

/** Interactive 1-5 star picker for the customer review form. */
export function StarRatingInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const t = useOptionalT();

  return (
    // Radiogroup rather than five toggle buttons: picking a rating is a
    // single choice out of five, and that's what assistive tech should
    // hear ("3 stars, selected, 3 of 5") when tabbing through the form.
    <div
      role="radiogroup"
      aria-label={t.shared.stars.inputAria}
      className="flex items-center gap-1"
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={star === value}
          aria-label={t.shared.stars.starAria(star)}
          onClick={() => onChange(star)}
          className="rounded-md p-0.5 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:hover:scale-100"
        >
          <Star
            aria-hidden
            className={cn(
              "size-8 transition-colors",
              star <= value
                ? "fill-brand-yellow text-brand-yellow"
                : "fill-none text-muted-foreground/40",
            )}
          />
        </button>
      ))}
    </div>
  );
}
