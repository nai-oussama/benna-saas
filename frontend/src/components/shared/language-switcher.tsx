"use client";

import { Check, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n/i18n-provider";
import { LOCALES, LOCALE_META } from "@/lib/i18n/locales";

/**
 * The language control, for the customer app and the public listing.
 *
 * Each language is written in itself — العربية, not "Arabic" — because
 * the person looking for it is by definition the one who can't
 * comfortably read the language currently on screen. For the same reason
 * the trigger shows a globe plus the current language's own short mark
 * rather than a word in English.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={className}
            aria-label={`${t.language.switchLanguage} — ${t.language.currentLanguage(
              LOCALE_META[locale].nativeName,
            )}`}
          />
        }
      >
        <Languages aria-hidden />
        <span aria-hidden>{LOCALE_META[locale].short}</span>
      </DropdownMenuTrigger>
      {/* w-auto overrides the default --anchor-width sizing: the trigger
          is a two-character chip, and the menu has to fit whole language
          names. */}
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {LOCALES.map((option) => (
          <DropdownMenuItem
            key={option}
            onClick={() => setLocale(option)}
            // Each row renders in its own script and direction, so Arabic
            // reads right-to-left inside an otherwise English menu rather
            // than being dragged into the page's current direction.
            lang={option}
            dir={LOCALE_META[option].dir}
            className="flex items-center justify-between gap-3"
          >
            <span>{LOCALE_META[option].nativeName}</span>
            {option === locale ? (
              <Check aria-hidden className="size-4 text-primary" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
