import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pins the workspace root to this app so Turbopack doesn't walk up past
  // the repo and pick up an unrelated lockfile from a parent directory.
  turbopack: {
    root: path.join(__dirname),
  },
};

export default nextConfig;
