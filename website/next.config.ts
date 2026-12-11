import type { NextConfig } from "next";
// Validates the environment when the build starts; a bad value stops it with a clear message.
import { config } from "./lib/config";
import { securityHeaders } from "./lib/security";

const dev = process.env.NODE_ENV !== "production";
const noStore = [{ key: "Cache-Control", value: "private, no-store, max-age=0" }];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  async redirects() {
    // addresses from the old static site (site/), still in old emails and bookmarks
    return [
      { source: "/account", destination: "/dashboard/account", permanent: false },
      { source: "/account.html", destination: "/dashboard/account", permanent: false },
      { source: "/privacy.html", destination: "/privacy", permanent: true },
      { source: "/terms.html", destination: "/terms", permanent: true },
      { source: "/index.html", destination: "/", permanent: true },
    ];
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
      { source: "/dashboard/:path*", headers: noStore },
      { source: "/dashboard", headers: noStore },
      { source: "/wrapped", headers: noStore },
      // the emailed sign-in link: its token is in the fragment; never cached, never sent as a referrer
      { source: "/auth/:path*", headers: [...noStore, { key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default nextConfig;
