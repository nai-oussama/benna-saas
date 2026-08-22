"use client";

import Link from "next/link";
import { PublicHeader } from "@/components/public/public-header";
import { useT } from "@/lib/i18n/i18n-provider";

/**
 * The signed-out shell: the landing page and the restaurant listing/profile
 * pages a visitor can reach without a staff account or a scanned table
 * session. Wider than the (customer) shell on purpose — that one is a
 * phone-at-the-table view of a single restaurant, this one is a browsing
 * surface that earns a multi-column grid on a laptop.
 */
export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useT();

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PublicHeader />
      <main className="flex flex-1 flex-col">{children}</main>
      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>{t.public.footer.browseFreely}</p>
          <Link
            href="/staff/login"
            className="rounded-md underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t.public.footer.staffSignIn}
          </Link>
        </div>
      </footer>
    </div>
  );
}
