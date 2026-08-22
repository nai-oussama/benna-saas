import type { Metadata } from "next";
import { DiscoverContent } from "./discover-content";

/**
 * Metadata stays English regardless of the visitor's chosen language.
 * It's read by crawlers and link unfurlers, not by the diner, and the
 * language choice lives in a cookie that a crawler never sends — so
 * translating it here would only ever produce a title that disagrees with
 * whatever the next request renders.
 */
export const metadata: Metadata = {
  title: "Find a restaurant",
  description:
    "Browse restaurants near you, see ratings and full menus, then scan the QR code on your table to order. No account needed.",
};

export default function DiscoverPage() {
  return <DiscoverContent />;
}
