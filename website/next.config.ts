import type { NextConfig } from "next";
// Validates the environment when the build starts; a bad value stops it with a clear message.
import { config } from "./lib/config";
import { securityHeaders } from "./lib/security";

const dev = process.env.NODE_ENV !== "production";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(config, dev) },
      // agent logos: not content-hashed, so cached for a day and refreshed in the background
      {
        source: "/agents/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      // signed-in pages: never stored by the browser or any cache
      {
        source: "/dashboard/:path*",
        headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }],
      },
      {
        source: "/dashboard",
        headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }],
      },
    ];
  },
};

export default nextConfig;
