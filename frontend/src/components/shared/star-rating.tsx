"use client";

import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/** Read-only display of a 1-5 rating. */
export function StarRatingDisplay({
  rating,
  className,
}: {
  rating: number;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={cn(
            "size-4",
            value <= rating
              ? "fill-amber-400 text-amber-400"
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
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          aria-label={`${star} star${star > 1 ? "s" : ""}`}
          onClick={() => onChange(star)}
          className="p-0.5"
        >
          <Star
            className={cn(
              "size-8 transition-colors",
              star <= value
                ? "fill-amber-400 text-amber-400"
                : "fill-none text-muted-foreground/40",
            )}
          />
        </button>
      ))}
    </div>
  );
}
