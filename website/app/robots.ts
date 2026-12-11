import type { MetadataRoute } from "next";
import { config } from "@/lib/config";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/wrapped", "/sign-in", "/auth/", "/account"],
    },
    sitemap: `${config.NEXT_PUBLIC_SITE_URL}/sitemap.xml`,
  };
}
