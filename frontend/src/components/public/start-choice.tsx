"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, QrCode, Store, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/i18n-provider";

/**
 * The front door. Two audiences arrive at this URL with nothing in
 * common — someone deciding where to have lunch, and someone deciding
 * whether to put their restaurant on the platform — and the old landing
 * page served only the first, leaving the second to find a "Staff sign
 * in" link in the header and guess that it also meant "sign up".
 *
 * So: one screen, two doors, equal weight. Neither card is styled as the
 * lesser option, and each states the cost of walking through it up front
 * ("no account needed" / "free to start"), because that's the actual
 * question in both visitors' heads.
 *
 * The diner's door does NOT lead to a sign-up form — diners never have
 * accounts here. Saying so on the card is the whole point: it's the
 * difference between this page reading as a choice and reading as a
 * paywall.
 */
export function StartChoice() {
  const t = useT();

  return (
    /* `isolate` so the wash below can sit at -z-10 without falling behind
       body's own background — negative z-index paints behind the nearest
       stacking context's backdrop, and `relative` alone doesn't make one. */
    <div className="relative isolate flex flex-1 flex-col">
      {/* Same warm brand wash as the discover page, so the two read as one
          site rather than as a splash screen bolted in front of one. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[70%] bg-[radial-gradient(ellipse_at_top,color-mix(in_oklch,var(--primary),transparent_88%),transparent_65%)]"
      />

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-10 px-4 py-14 sm:px-6 sm:py-20">
        <div className="flex flex-col items-center gap-5 text-center">
          {/* `sizes` matters here: the intrinsic asset is 800px wide but
              the lockup never renders above ~128px, and without a hint
              Next would serve the 3840px candidate for a thumbnail. */}
          <Image
            src="/brand/benna-logo@800.png"
            alt="بنّة — Benna"
            width={800}
            height={709}
            sizes="128px"
            className="h-24 w-auto sm:h-28"
            priority
          />
          <h1 className="max-w-2xl font-heading text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
            {t.public.start.title}
          </h1>
          <p className="max-w-lg text-base text-muted-foreground text-balance">
            {t.public.start.subtitle}
          </p>
        </div>

        <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
          <ChoiceCard
            icon={UtensilsCrossed}
            title={t.public.start.diner.title}
            body={t.public.start.diner.body}
            perk={t.public.start.diner.perk}
            cta={t.public.start.diner.cta}
            href="/discover"
            /* Not a link: there is no in-app scanner, and there shouldn't
               be — the phone's own camera opens /t/<token> directly. */
            footnote={
              <span className="flex items-start gap-2">
                <QrCode aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {t.public.start.diner.footnote}
              </span>
            }
          />

          <ChoiceCard
            icon={Store}
            title={t.public.start.owner.title}
            body={t.public.start.owner.body}
            perk={t.public.start.owner.perk}
            cta={t.public.start.owner.cta}
            href="/staff/register"
            footnote={
              <>
                {t.public.start.owner.haveAccount}{" "}
                <Link
                  href="/staff/login"
                  className="rounded-md font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {t.public.start.owner.signIn}
                </Link>
              </>
            }
          />
        </div>
      </div>
    </div>
  );
}

function ChoiceCard({
  icon: Icon,
  title,
  body,
  perk,
  cta,
  href,
  footnote,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  body: string;
  perk: string;
  cta: string;
  href: string;
  footnote: React.ReactNode;
}) {
  return (
    /* The whole card is the target — a stretched link over the CTA button
       keeps one focusable control per card for a keyboard, while giving a
       thumb the full card to hit. Anything genuinely clickable inside
       (the sign-in link) is lifted back above it with a z-index. */
    <div className="group relative flex flex-col gap-4 rounded-2xl border bg-card p-6 transition-colors hover:border-primary/40 focus-within:border-primary/40 sm:p-7">
      <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon aria-hidden className="size-5.5" />
      </span>

      <div className="flex flex-col gap-2">
        <h2 className="font-heading text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>

      <p className="flex items-center gap-2 text-sm font-medium">
        <Check aria-hidden className="size-4 text-primary" />
        {perk}
      </p>

      <div className="mt-auto flex flex-col gap-3 pt-2">
        <Button
          nativeButton={false}
          render={<Link href={href} />}
          size="lg"
          className="h-11 w-full rounded-xl text-base after:absolute after:inset-0 after:rounded-2xl after:content-['']"
        >
          {cta}
          <ArrowRight aria-hidden className="rtl:-scale-x-100" />
        </Button>
        <p className="relative z-10 text-xs text-muted-foreground">
          {footnote}
        </p>
      </div>
    </div>
  );
}
