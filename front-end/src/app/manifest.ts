import type { MetadataRoute } from "next";
import {
  DEFAULT_SEO_DESCRIPTION,
  SITE_NAME,
} from "@/libs/Seo";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: `${SITE_NAME} — Mạng xã hội chia sẻ ảnh & Reels`,
    short_name: SITE_NAME,
    description: DEFAULT_SEO_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#0c1014",
    theme_color: "#0c1014",
    lang: "vi-VN",
    categories: ["social", "photo", "entertainment"],
    icons: [
      {
        src: "/icon-48.png",
        sizes: "48x48",
        type: "image/png",
      },
      {
        src: "/icon-96.png",
        sizes: "96x96",
        type: "image/png",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
