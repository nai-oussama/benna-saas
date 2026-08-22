"use client";

import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { useT } from "@/lib/i18n/i18n-provider";

/**
 * Chrome for the signed-out, pre-scan part of the site. Deliberately thin:
 * a visitor here is choosing where to eat, and the only two things they
 * can do are browse restaurants or (if they work at one) sign in.
 */
export function PublicHeader() {
  const t = useT();

  return (
    <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Image
            src="/brand/benna-mark.svg"
            alt=""
            aria-hidden
            width={32}
            height={32}
            className="size-8 rounded-lg"
            priority
          />
          <span className="font-heading text-base font-semibold tracking-tight">
            {t.public.header.brand}
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          <LanguageSwitcher />
          <Button
            nativeButton={false}
            render={<Link href="/restaurants" />}
            variant="ghost"
            size="sm"
          >
            {t.public.header.restaurants}
          </Button>
          <Button
            nativeButton={false}
            render={<Link href="/staff/login" />}
            variant="outline"
            size="sm"
          >
            {t.public.header.staffSignIn}
          </Button>
        </nav>
      </div>
    </header>
  );
}
