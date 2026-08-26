/**
 * The public origin this deployment is reachable at.
 *
 * Single source of truth for every absolute URL the app hands to a
 * crawler or an unfurler — `metadataBase` in the root layout, the
 * `Sitemap:` line in robots.txt, and every `<loc>` in the sitemap. Those
 * three disagreeing is not a visible bug in the app, only a silently
 * broken preview or an unindexed page, so they read the same constant.
 *
 * NEXT_PUBLIC_APP_BASE_URL is the same variable the printed table QR
 * codes are built from (see table-qr-dialog.tsx), because both answer the
 * one question: what URL is this deployment reachable at?
 *
 * Note this is a NEXT_PUBLIC_ variable, so its value is inlined into the
 * bundle at BUILD time, not read at runtime — it has to be present in the
 * build environment, not merely in the running service's environment.
 *
 * The localhost fallback is a development convenience. In production it
 * would emit absolute URLs pointing at the deploy host's own loopback,
 * which is why the sitemap and robots routes below are the ones that make
 * the misconfiguration obvious rather than papering over it.
 */
export const SITE_URL =
  process.env.NEXT_PUBLIC_APP_BASE_URL ?? "http://localhost:3001";

/** Joins a root-relative path onto SITE_URL, without doubling the slash. */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).toString();
}
