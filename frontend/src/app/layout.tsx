import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies, headers } from "next/headers";
import { LocalizedToaster } from "@/components/shared/localized-toaster";
import { I18nProvider } from "@/lib/i18n/i18n-provider";
import {
  LOCALE_COOKIE,
  LOCALE_META,
  isLocale,
  matchLocale,
} from "@/lib/i18n/locales";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  /**
   * Next needs an absolute base to resolve the Open Graph image below —
   * without it every unfurl points at localhost. Reuses the same variable
   * the table QR codes are built from, since both answer the same
   * question: what URL is this deployment reachable at?
   */
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_BASE_URL ?? "http://localhost:3001",
  ),
  title: {
    default: "Benna — بنّة",
    template: "%s — Benna",
  },
  description:
    "Browse restaurants near you and their menus, then scan the QR code on your table to order.",
  applicationName: "Benna",
  openGraph: {
    siteName: "Benna",
    images: [{ url: "/brand/benna-og.png", width: 1200, height: 630 }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

/**
 * Resolving the language on the server is what makes `dir` correct on the
 * very first paint. Reading a cookie here opts the app into dynamic
 * rendering, which is a deliberate trade: an Arabic reader seeing a
 * left-to-right English page repaint itself right-to-left after
 * hydration is far worse than losing static prerendering on a handful of
 * routes that already fetch their content client-side.
 *
 * A visitor who has never chosen falls back to their browser's
 * Accept-Language — someone arriving from an Arabic or French phone
 * shouldn't have to find the switcher to read the menu.
 */
async function resolveLocale() {
  const cookieStore = await cookies();
  const chosen = cookieStore.get(LOCALE_COOKIE)?.value;

  if (isLocale(chosen)) {
    return chosen;
  }

  const headerStore = await headers();
  return matchLocale(headerStore.get("accept-language"));
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await resolveLocale();

  return (
    <html
      lang={locale}
      dir={LOCALE_META[locale].dir}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // This element's attributes are legitimately changed outside React,
      // so React must accept the DOM rather than treat a difference as a
      // hydration error. Two independent reasons:
      //
      //   - I18nProvider.setLocale writes `lang` and `dir` here directly,
      //     because the document element is owned by this Server Component
      //     and a client state change cannot re-render it.
      //   - Browser extensions routinely append a class to <html> before
      //     React hydrates (translation and reader extensions in
      //     particular), which is not something the app can prevent.
      //
      // Scoped to this element only — it does not reach `children`, so a
      // genuine mismatch anywhere inside the page still reports normally.
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <I18nProvider initialLocale={locale}>
          {children}
          <LocalizedToaster />
        </I18nProvider>
      </body>
    </html>
  );
}
