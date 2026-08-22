"use client";

import Link from "next/link";
import { MapPin, ReceiptText, ShoppingCart } from "lucide-react";
import { CallServerButton } from "@/components/customer/call-server-button";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { useCustomer } from "@/lib/customer/customer-provider";
import { useT } from "@/lib/i18n/i18n-provider";

export function CustomerHeader() {
  const { restaurant, table, cart } = useCustomer();
  const t = useT();
  const itemCount = cart?.itemCount ?? 0;

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/95 px-4 py-3 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="min-w-0">
        <p className="truncate font-heading text-sm font-semibold">
          {restaurant?.name ?? t.customer.header.fallbackTitle}
        </p>
        {table ? (
          // Which table you're ordering from is the one fact that must
          // never be ambiguous after a scan, so it stays pinned in the
          // header on every customer screen.
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin aria-hidden className="size-3" />
            {t.customer.header.table(table.tableNumber)}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        {/* Sits with the navigation rather than floating over the page:
            it has to be reachable from the menu, the cart and the order
            screen alike, and the cart already owns the bottom of the
            viewport with its checkout bar. */}
        <CallServerButton />
        <LanguageSwitcher />
        <Link
          href="/orders"
          className="flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-muted"
          aria-label={t.customer.header.yourOrders}
        >
          <ReceiptText className="size-5" />
        </Link>
        <Link
          href="/cart"
          className="relative flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-muted"
          // The badge is the only thing that changes here as items are
          // added, so the count belongs in the link's own name rather
          // than being left as unannounced decoration beside it.
          aria-label={
            itemCount > 0
              ? t.customer.header.cartWithItems(itemCount)
              : t.customer.header.cartEmpty
          }
        >
          <ShoppingCart className="size-5" />
          {itemCount > 0 ? (
            <span
              aria-hidden
              // -end/-top rather than -right/-top: the badge belongs on
              // the trailing corner of the icon, which is the left one in
              // Arabic.
              className="absolute -top-1 -end-1 flex size-4.5 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground tabular-nums"
            >
              {itemCount > 9 ? "9+" : itemCount}
            </span>
          ) : null}
        </Link>
      </div>
    </header>
  );
}
