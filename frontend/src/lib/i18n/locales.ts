/**
 * The three languages this app ships in, and everything about them that
 * isn't a translated string.
 *
 * Chosen for where the product actually operates: Algeria reads Arabic
 * and French daily, and English is the platform's own default. Arabic is
 * the reason `dir` exists in this file at all — it is the only one of the
 * three that changes the page's direction, and that ripples through
 * layout in a way a language choice normally doesn't.
 */

export const LOCALES = ["en", "ar", "fr"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/**
 * Survives a reload and is readable on the server, so the very first
 * paint already carries the right `lang`/`dir` — a cookie rather than
 * localStorage for exactly that reason. An Arabic reader flipping from a
 * left-to-right English render to a right-to-left Arabic one after
 * hydration is a far worse flash than a colour theme popping.
 */
export const LOCALE_COOKIE = "locale";

/** A year: the choice is a standing preference, not a session detail. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export interface LocaleMeta {
  /** Written in the language itself — a menu of languages is read by
   * people who can't necessarily read the current one. */
  nativeName: string;
  /** Two or three characters for the compact switcher trigger. */
  short: string;
  dir: "ltr" | "rtl";
  /**
   * BCP 47 tag for `Intl` — dates, numbers, relative times.
   *
   * `ar-DZ` rather than plain `ar`: the Maghreb writes numbers with Latin
   * digits (1250, not ١٢٥٠), which is what a diner in Algiers expects to
   * read on a bill. `fr` rather than `fr-DZ`: the DZ variant reports a
   * 12-hour clock, and French writes 20:30, not 8:30 PM.
   */
  intlTag: string;
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  en: { nativeName: "English", short: "EN", dir: "ltr", intlTag: "en" },
  ar: { nativeName: "العربية", short: "ع", dir: "rtl", intlTag: "ar-DZ" },
  fr: { nativeName: "Français", short: "FR", dir: "ltr", intlTag: "fr" },
};

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (LOCALES as readonly string[]).includes(value)
  );
}

/**
 * Best locale for a visitor who has never chosen one, from the browser's
 * `Accept-Language`. Matches on the language subtag only — someone
 * sending `fr-CA` or `ar-MA` wants French or Arabic, and we have exactly
 * one of each. Falls back to English rather than guessing.
 */
export function matchLocale(acceptLanguage: string | null): Locale {
  if (!acceptLanguage) {
    return DEFAULT_LOCALE;
  }

  const ranked = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const quality = params
        .map((param) => param.trim())
        .find((param) => param.startsWith("q="));
      return {
        language: tag.trim().split("-")[0].toLowerCase(),
        quality: quality ? Number(quality.slice(2)) : 1,
      };
    })
    // A malformed q= yields NaN, which must not outrank a real preference.
    .filter((entry) => !Number.isNaN(entry.quality))
    .sort((a, b) => b.quality - a.quality);

  for (const entry of ranked) {
    if (isLocale(entry.language)) {
      return entry.language;
    }
  }

  return DEFAULT_LOCALE;
}
