import path from "node:path";
import type { NextConfig } from "next";

// Next.js blocks cross-origin requests to dev-only assets by default
// (see allowedDevOrigins docs). Deriving the allowed host from
// NEXT_PUBLIC_APP_BASE_URL lets LAN devices (e.g. a phone scanning a QR
// code) load the dev server without hardcoding this machine's IP here.
const appBaseUrl = process.env.NEXT_PUBLIC_APP_BASE_URL;
const allowedDevOrigins = appBaseUrl
  ? [new URL(appBaseUrl).hostname]
  : undefined;

/**
 * The API sets these via helmet; the frontend sent none of them, and the
 * frontend is where it actually matters — this is the origin that renders
 * the staff dashboard and holds the staff token, and the one an attacker
 * would want to frame or have a browser sniff.
 *
 * Deliberately no full Content-Security-Policy. A meaningful one for
 * Next.js needs per-request nonces threaded through the document, and a
 * static `script-src` here would either break hydration or be so loose
 * ('unsafe-inline') that it protected nothing while looking like it did.
 * `frame-ancestors` is the one CSP directive that needs no nonces, so it
 * is the one included; a real script CSP is a separate piece of work.
 */
const securityHeaders = [
  // Clickjacking. SAMEORIGIN rather than DENY to match the API's helmet
  // default and to leave a restaurant embedding its own menu page
  // working; tighten to DENY if nothing is ever framed.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  // Stops a browser second-guessing a declared Content-Type — the
  // defence that keeps a user-uploaded image from being executed as
  // script if it is ever served from this origin.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Full URLs of staff pages can carry ids; don't hand them to third
  // parties on outbound navigation.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nothing here uses these, and a compromised script should not be the
  // first thing to discover that.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), payment=(), interest-cohort=()",
  },
];

const nextConfig: NextConfig = {
  // Pins the workspace root to this app so Turbopack doesn't walk up past
  // the repo and pick up an unrelated lockfile from a parent directory.
  turbopack: {
    root: path.join(__dirname),
  },
  allowedDevOrigins,
  // Next.js advertises itself by default. Free information for anyone
  // matching a framework to a CVE, and of no use to a real client.
  poweredByHeader: false,
  headers: () =>
    Promise.resolve([{ source: "/:path*", headers: securityHeaders }]),
  // When deployed, the API is served through this origin rather than
  // called cross-site. The customer session is a cookie, and on two
  // different *.vercel.app hosts (separate sites — vercel.app is on the
  // public suffix list) it would be a third-party cookie, which Safari
  // and increasingly Chrome refuse to store. Proxied, it's first-party.
  //
  // Point NEXT_PUBLIC_API_URL at this app's own origin + /api/v1 to use
  // it; unset (local dev), nothing is rewritten.
  rewrites: () => {
    const apiOrigin = process.env.API_PROXY_ORIGIN;
    return Promise.resolve(
      apiOrigin
        ? [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }]
        : [],
    );
  },
};

export default nextConfig;
