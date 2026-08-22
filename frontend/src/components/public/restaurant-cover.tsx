"use client";

import { UtensilsCrossed } from "lucide-react";
import { useT } from "@/lib/i18n/i18n-provider";
import { cn } from "@/lib/utils";

/**
 * A restaurant's cover photo, with a designed fallback rather than a grey
 * box: most restaurants on a young platform haven't uploaded artwork yet,
 * so the no-image case is the common case and has to look deliberate. The
 * fallback pairs the brand wash with the restaurant's own logo where one
 * exists, and a plate mark where it doesn't.
 */
export function RestaurantCover({
  name,
  coverImageUrl,
  logoUrl,
  className,
  imageClassName,
}: {
  name: string;
  coverImageUrl: string | null;
  logoUrl: string | null;
  className?: string;
  imageClassName?: string;
}) {
  const t = useT();

  if (coverImageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- external, unpredictable-origin URLs; next/image would require configuring every possible remote host.
      <img
        src={coverImageUrl}
        alt={t.public.card.coverAlt(name)}
        className={cn("size-full object-cover", className, imageClassName)}
      />
    );
  }

  return (
    <div
      aria-hidden
      className={cn(
        "flex size-full items-center justify-center bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklch,var(--primary),transparent_82%),transparent_65%),radial-gradient(ellipse_at_bottom_right,color-mix(in_oklch,var(--brand-yellow),transparent_82%),transparent_60%)] bg-muted",
        className,
      )}
    >
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- see above.
        <img
          src={logoUrl}
          alt=""
          className="size-14 rounded-xl object-cover shadow-sm"
        />
      ) : (
        <UtensilsCrossed className="size-8 text-muted-foreground/50" />
      )}
    </div>
  );
}
