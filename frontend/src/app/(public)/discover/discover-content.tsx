"use client";

import { QrCode, Soup, Utensils } from "lucide-react";
import { HeroSearch } from "@/components/public/hero-search";
import { TopRatedRestaurants } from "@/components/public/top-rated-restaurants";
import { useT } from "@/lib/i18n/i18n-provider";

/**
 * The diner's half of the product: search, ratings, and the three steps
 * between choosing a place and eating. Reached from the "I'm here to eat"
 * card on `/`, which is the only thing in front of it.
 *
 * Split out from `page.tsx` so that file can stay a Server Component and
 * keep its `metadata` export — the same split the restaurants listing
 * already uses. Everything here is translated, so it needs the
 * client-side locale context.
 */
export function DiscoverContent() {
  const t = useT();

  // A real sequence — each step only makes sense after the one before it —
  // which is why these are numbered and the cards above are not.
  const howItWorks = [
    { icon: Soup, ...t.public.discover.steps.pick },
    { icon: QrCode, ...t.public.discover.steps.scan },
    { icon: Utensils, ...t.public.discover.steps.order },
  ];

  return (
    <div className="flex flex-1 flex-col">
      <section className="relative overflow-hidden border-b">
        {/* Warm brand wash — kept very low opacity so red and yellow read
            as atmosphere, not as a coloured background. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklch,var(--primary),transparent_88%),transparent_60%)]"
        />
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-16 sm:px-6 sm:py-20">
          <p className="text-xs font-medium tracking-widest text-primary uppercase">
            {t.public.discover.eyebrow}
          </p>
          <h1 className="max-w-2xl font-heading text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
            {t.public.discover.title}
          </h1>
          <p className="max-w-xl text-base text-muted-foreground">
            {t.public.discover.subtitle}
          </p>
          <HeroSearch />
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 py-14 sm:px-6">
        <TopRatedRestaurants />

        <section className="flex flex-col gap-6">
          <h2 className="font-heading text-xl font-semibold tracking-tight">
            {t.public.discover.howItWorks}
          </h2>
          <ol className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {howItWorks.map((step, index) => (
              <li
                key={step.title}
                className="flex flex-col gap-3 rounded-2xl border bg-card p-5"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-brand-yellow/15 text-brand-yellow">
                    <step.icon aria-hidden className="size-4.5" />
                  </span>
                  <span
                    aria-hidden
                    className="font-heading text-sm font-semibold text-muted-foreground tabular-nums"
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="font-heading text-base font-semibold">
                  {step.title}
                </h3>
                <p className="text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
