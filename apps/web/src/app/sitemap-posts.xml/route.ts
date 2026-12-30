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
  const publicPosts = await fetchPublicSitemapPosts(5000, 300, {
    type: "image",
  });
  if (!publicPosts) return sitemapUnavailable();

  const seenUrls = new Set<string>();
  const entries: SitemapUrlEntry[] = [];

  for (const post of publicPosts) {
    const id = String(post._id || "").trim();
    if (!id || post.type === "video") continue;
    const loc = `${siteUrl}/post/${encodeURIComponent(id)}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const postLastMod = parseValidDate(post.updatedAt) || parseValidDate(post.createdAt);
    const validImages = Array.from(
      new Set(
        [
          ...(Array.isArray(post.images) ? post.images : []),
          post.thumbnailUrl,
        ]
          .filter(isValidHttpUrl)
          .map((u) => u.trim())
      )
    ).slice(0, 5);

    entries.push({
      loc,
      ...(postLastMod ? { lastmod: postLastMod } : {}),
      changefreq: "weekly",
      priority: 0.8,
      ...(validImages.length > 0 ? { images: validImages } : {}),
    });
  }

  return new Response(renderUrlsetXml(entries), { headers: SITEMAP_HEADERS });
}
