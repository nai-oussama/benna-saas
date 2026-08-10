"use client";

import Link from "next/link";
import { MapPin, ReceiptText, ShoppingCart } from "lucide-react";
import { useCustomer } from "@/lib/customer/customer-provider";

export function CustomerHeader() {
  const { restaurant, table, cart } = useCustomer();
  const itemCount = cart?.itemCount ?? 0;

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/95 px-4 py-3 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="min-w-0">
        <p className="truncate font-heading text-sm font-semibold">
          {restaurant?.name ?? "Menu"}
        </p>
        {table ? (
          // Which table you're ordering from is the one fact that must
          // never be ambiguous after a scan, so it stays pinned in the
          // header on every customer screen.
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin aria-hidden className="size-3" />
            Table {table.tableNumber}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <Link
          href="/orders"
          className="flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-muted"
          aria-label="Your orders"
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
              ? `Cart, ${itemCount} item${itemCount === 1 ? "" : "s"}`
              : "Cart, empty"
          }
        >
          <ShoppingCart className="size-5" />
          {itemCount > 0 ? (
            <span
              aria-hidden
              className="absolute -top-1 -right-1 flex size-4.5 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground tabular-nums"
            >
              {itemCount > 9 ? "9+" : itemCount}
            </span>
          ) : null}
        </Link>
      </div>
    </header>
  );
}
