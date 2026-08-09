import Link from "next/link";
import { QrCode, UtensilsCrossed } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center bg-muted/30 px-6 py-24 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
        <UtensilsCrossed className="size-7" />
      </div>

      <h1 className="mt-6 font-heading text-2xl font-semibold">
        Restaurant SaaS
      </h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">
        Menus, ordering, and kitchen management for restaurants — scan the
        code on your table to get started.
      </p>

      <div className="mt-8 flex w-full max-w-xs flex-col items-center gap-3 rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        <QrCode className="size-6 text-muted-foreground" />
        <p>
          Customers order by scanning the QR code on their table — there&apos;s
          no menu to browse here directly.
        </p>
      </div>

      <Button
        render={<Link href="/staff/login" />}
        variant="outline"
        className="mt-8"
      >
        Staff sign in
      </Button>
    </div>
  );
}
