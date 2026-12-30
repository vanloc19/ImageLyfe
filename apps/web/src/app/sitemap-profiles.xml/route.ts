import { getSiteUrl } from "@/libs/Seo";
import { fetchPublicSitemapUsers } from "@/libs/PostSeo";
import {
  RESERVED_SITEMAP_USERNAMES,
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
  const publicUsers = await fetchPublicSitemapUsers(5000, 300);
  if (!publicUsers) return sitemapUnavailable();

  const seenUrls = new Set<string>();
  const entries: SitemapUrlEntry[] = [];

  for (const user of publicUsers) {
    const username = String(user.username || "").trim();
    if (!username || RESERVED_SITEMAP_USERNAMES.has(username.toLowerCase())) {
      continue;
    }
    const loc = `${siteUrl}/${encodeURIComponent(username)}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const profileLastMod = parseValidDate(user.updatedAt);
    entries.push({
      loc,
      ...(profileLastMod ? { lastmod: profileLastMod } : {}),
      changefreq: "weekly",
      priority: 0.8,
      ...(isValidHttpUrl(user.profilePicture)
        ? { images: [user.profilePicture.trim()] }
        : {}),
    });
  }

  return new Response(renderUrlsetXml(entries), { headers: SITEMAP_HEADERS });
}
