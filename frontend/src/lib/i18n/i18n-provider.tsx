"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { ar } from "./dictionaries/ar";
import type { Dictionary } from "./dictionaries/en";
import { en } from "./dictionaries/en";
import { fr } from "./dictionaries/fr";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_META,
  type Locale,
} from "./locales";

/**
 * All three dictionaries are imported eagerly rather than dynamically
 * `import()`ed per locale. They are a few kilobytes of plain strings, and
 * paying for that once beats the alternative: a language switch that
 * shows a loading state, or worse, a flash of the old language while the
 * new file arrives over a phone connection in a restaurant basement.
 */
const DICTIONARIES: Record<Locale, Dictionary> = { en, ar, fr };

interface I18nValue {
  locale: Locale;
  /** The active dictionary. Conventionally destructured as `t`. */
  t: Dictionary;
  dir: "ltr" | "rtl";
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nValue | null>(null);

/**
 * Holds the chosen language for the customer and public surfaces.
 *
 * `initialLocale` comes from the server (the cookie, read in the root
 * layout), so the first paint is already in the right language *and* the
 * right direction. Getting this from an effect instead would flip an
 * Arabic reader's page from left-to-right English to right-to-left Arabic
 * after hydration — a far more violent flash than a mistimed theme.
 */
export function I18nProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);

    // The document element is owned by the server-rendered root layout, so
    // React won't re-render these two attributes on a client state change
    // — they're set here directly. Direction has to change with the
    // language or the whole page reads backwards.
    const root = document.documentElement;
    root.lang = next;
    root.dir = LOCALE_META[next].dir;

    // Same-site Lax so the choice survives a reload and is readable by the
    // server on the next request. Not HttpOnly on purpose: this is a
    // display preference the client itself sets, and nothing is
    // authorised by it.
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      t: DICTIONARIES[locale],
      dir: LOCALE_META[locale].dir,
      setLocale,
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);

  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider");
  }

  return context;
}

/**
 * The common case: just the strings.
 *
 * Returns the whole dictionary rather than a `t("some.key")` lookup
 * function, so every phrase is reached as a plain property — which means
 * TypeScript catches a typo, autocomplete lists what exists, and the
 * phrases that take arguments are ordinary typed calls.
 */
export function useT(): Dictionary {
  return useI18n().t;
}

/**
 * Falls back to English outside a provider instead of throwing.
 *
 * Shared leaf components (status badges, skeletons, star ratings) are
 * rendered by the staff dashboard too, which is deliberately English-only
 * and has no provider above it. They should render, not crash.
 */
export function useOptionalT(): Dictionary {
  return useContext(I18nContext)?.t ?? DICTIONARIES[DEFAULT_LOCALE];
}
