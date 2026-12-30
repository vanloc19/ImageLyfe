import { getSiteUrl } from "@/libs/Seo";
import { fetchPublicSitemapPosts } from "@/libs/PostSeo";
import {
  SITEMAP_HEADERS,
  sitemapUnavailable,
  isValidHttpUrl,
  parseValidDate,
  renderUrlsetXml,
  type SitemapUrlEntry,
} from "@/libs/SitemapXml";

export const revalidate = 300;

export async function GET() {
  const siteUrl = getSiteUrl();
  const publicReels = await fetchPublicSitemapPosts(5000, 300, {
    type: "video",
  });
  if (!publicReels) return sitemapUnavailable();

  const seenUrls = new Set<string>();
  const entries: SitemapUrlEntry[] = [];

  for (const reel of publicReels) {
    const id = String(reel._id || "").trim();
    if (!id) continue;
    const loc = `${siteUrl}/reels/${encodeURIComponent(id)}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const reelLastMod = parseValidDate(reel.updatedAt) || parseValidDate(reel.createdAt);
    const validImages = isValidHttpUrl(reel.thumbnailUrl)
      ? [reel.thumbnailUrl.trim()]
      : [];

    entries.push({
      loc,
      ...(reelLastMod ? { lastmod: reelLastMod } : {}),
      changefreq: "weekly",
      priority: 0.8,
      ...(validImages.length > 0 ? { images: validImages } : {}),
    });
  }

  return new Response(renderUrlsetXml(entries), { headers: SITEMAP_HEADERS });
}
