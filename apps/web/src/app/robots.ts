import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/libs/Seo";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/setting",
          "/call-modal",
          "/messages",
          "/story/",
          "/_next/data/",
        ],
      },
    ],
    sitemap: [`${siteUrl}/sitemap.xml`, `${siteUrl}/video-sitemap.xml`],
  };
}
