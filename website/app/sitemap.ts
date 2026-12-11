import type { MetadataRoute } from "next";
import { config } from "@/lib/config";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${config.NEXT_PUBLIC_SITE_URL}/`, changeFrequency: "monthly", priority: 1 }];
}
