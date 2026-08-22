import { AuthProvider } from "@/lib/auth/auth-context";
import { I18nProvider } from "@/lib/i18n/i18n-provider";

/**
 * The staff dashboard is deliberately English-only, and this pins it that
 * way regardless of the visitor's language cookie.
 *
 * Without the override, an owner who browsed the public listing in Arabic
 * would sign in and get the dashboard laid out right-to-left — the root
 * `<html dir>` follows their cookie — while every string in it was still
 * English. Nesting a second provider re-roots the context for this
 * subtree, and the wrapper re-declares `lang`/`dir` so the direction and
 * the language actually agree on screen and for a screen reader.
 *
 * When the dashboard is translated too, this whole file goes back to
 * being just the AuthProvider.
 */
export default function StaffRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <I18nProvider initialLocale="en">
      <div lang="en" dir="ltr" className="flex min-h-full flex-1 flex-col">
        <AuthProvider>{children}</AuthProvider>
      </div>
    </I18nProvider>
  );
}
