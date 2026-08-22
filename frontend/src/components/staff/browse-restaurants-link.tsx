import Link from "next/link";
import { ArrowRight, Store } from "lucide-react";

/**
 * The staff auth pages (/staff/login, /staff/register) render outside the
 * public layout, so they don't get PublicHeader's "Restaurants" button —
 * without this, a diner who lands on the sign-in page has no way back to
 * browsing. Browsing needs no account at all; that's the point of saying
 * so here rather than just linking.
 */
export function BrowseRestaurantsLink() {
  return (
    <p className="mt-6 text-center text-sm text-muted-foreground">
      <Store
        aria-hidden
        className="mr-1.5 inline-block size-4 align-text-bottom"
      />
      Just looking for somewhere to eat?{" "}
      <Link
        href="/restaurants"
        className="group inline-flex items-center gap-1 rounded-md font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Browse restaurants
        <ArrowRight
          aria-hidden
          className="size-3.5 transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </p>
  );
}
