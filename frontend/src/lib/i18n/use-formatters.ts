"use client";

import { useMemo } from "react";
import {
  formatDateTime,
  formatDistance,
  formatMoney,
  formatRelativeTime,
  formatTime,
} from "@/lib/format";
import { useI18n } from "./i18n-provider";
import { LOCALE_META } from "./locales";

/**
 * The `lib/format` helpers, pre-bound to the language the visitor chose.
 *
 * Translating the words while leaving "Aug 15, 2026, 8:30 PM" and
 * "DZD 1,250.50" in place is a half-translated page, and it's the half a
 * diner reads most — prices and times. Every customer- and public-facing
 * call site goes through this instead of importing from `lib/format`
 * directly, so the two can't drift apart.
 *
 * The staff dashboard keeps importing `lib/format` raw: it has no
 * provider above it, and its formatting should follow the browser rather
 * than a language it never offers a choice of.
 */
export function useFormatters() {
  const { locale } = useI18n();
  const tag = LOCALE_META[locale].intlTag;

  return useMemo(
    () => ({
      money: (value: string | number, currency: string) =>
        formatMoney(value, currency, tag),
      distance: (km: number) => formatDistance(km, tag),
      dateTime: (value: string | Date) => formatDateTime(value, tag),
      time: (value: string | Date) => formatTime(value, tag),
      relativeTime: (value: string | Date) => formatRelativeTime(value, tag),
    }),
    [tag],
  );
}
