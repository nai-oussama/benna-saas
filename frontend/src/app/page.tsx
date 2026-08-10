import Link from "next/link";
import { QrCode, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-24 text-center">
      {/* Warm brand wash behind the hero — kept very low opacity so red
          and yellow read as atmosphere, not as a coloured background. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklch,var(--primary),transparent_88%),transparent_60%)]"
      />

      <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
        <UtensilsCrossed className="size-7" />
      </div>

      <h1 className="mt-6 font-heading text-3xl font-semibold tracking-tight">
        Restaurant SaaS
      </h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">
        Menus, ordering, and kitchen management for restaurants — scan the
        code on your table to get started.
      </p>

      <div className="mt-8 flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl border bg-card p-6 text-sm text-muted-foreground shadow-sm">
        <div className="flex size-11 items-center justify-center rounded-xl bg-brand-yellow/15 text-brand-yellow">
          <QrCode className="size-5" />
        </div>
        <p>
          Customers order by scanning the QR code on their table — there&apos;s
          no menu to browse here directly.
        </p>
      </div>

      <Button
        nativeButton={false}
        render={<Link href="/staff/login" />}
        variant="outline"
        className="mt-8"
      >
        Staff sign in
      </Button>
    </div>
  );
}
