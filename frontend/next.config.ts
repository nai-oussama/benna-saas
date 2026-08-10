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

const nextConfig: NextConfig = {
  // Pins the workspace root to this app so Turbopack doesn't walk up past
  // the repo and pick up an unrelated lockfile from a parent directory.
  turbopack: {
    root: path.join(__dirname),
  },
  allowedDevOrigins,
};

export default nextConfig;
