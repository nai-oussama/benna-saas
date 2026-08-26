import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo/site";

/**
 * Serves /robots.txt.
 *
 * Everything public is crawlable — the landing page, /discover, the
 * listing and every restaurant profile are the whole point of indexing
 * this site.
 *
 * /staff/* is not. It covers the sign-in and registration forms and the
 * entire dashboard behind them: pages that are either a login wall or
 * require a token, so a crawler spends its budget to reach nothing, and
 * an indexed "Sign in — Benna" competing with the real landing page in
 * results helps nobody.
 *
 * A Disallow is a crawling instruction, not an access control and not a
 * guarantee of de-indexing — a disallowed URL linked from elsewhere can
 * still appear. The dashboard's actual protection is the auth guard;
 * this only stops well-behaved crawlers wasting requests on it.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Trailing slash matches the prefix, so this covers /staff/login,
      // /staff/register and every dashboard route beneath them.
      disallow: "/staff/",
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
