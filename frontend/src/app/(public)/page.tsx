import type { Metadata } from "next";
import { StartChoice } from "@/components/public/start-choice";

/**
 * No `title` here on purpose: the root layout's default ("Benna — بنّة")
 * is the right one for the front door, and setting a title on this page
 * would only run it through the "%s — Benna" template and repeat the
 * name. Metadata stays English for the same reason it does everywhere
 * else — crawlers never send the locale cookie.
 */
export const metadata: Metadata = {
  description:
    "Eating out? Browse menus and order from your table, no account needed. Running a restaurant? Put your menu online and take orders in minutes.",
};

export default function Home() {
  return <StartChoice />;
}
