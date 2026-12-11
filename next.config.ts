import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // "npm run verify" builds into a separate folder so it never overwrites your normal build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
