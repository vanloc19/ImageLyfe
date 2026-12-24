import type { MetadataRoute } from "next";
import { SITE_LAUNCH_DATE_ISO, getSiteUrl } from "@/libs/Seo";
import {
  fetchPublicSitemapPosts,
  fetchPublicSitemapUsers,
} from "@/libs/PostSeo";

export const revalidate = 300;

const STATIC_EDITORIAL_LASTMOD = new Date("2026-12-16T00:00:00.000Z");

const RESERVED_ROOT_SEGMENTS = new Set([
  "about",
  "privacy",
  "terms",
  "explore",
  "posts",
  "post",
  "reels",
  "story",
  "accounts",
  "messages",
  "setting",
  "call-modal",
  "api",
]);

function isValidHttpUrl(url?: string | null): url is string {
  if (!url) return false;
  return /^https?:\/\/[^\s]+$/i.test(url.trim());
}

// Next.js 15 sitemap XML serializer does not escape `&` inside `<image:loc>`
function escapeSitemapUrl(url: string): string {
  return url
    .trim()
    .replace(/&(?!(?:amp|lt|gt|quot|apos);)/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function parseValidDate(value?: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();

  const [publicPosts, publicUsers] = await Promise.all([
    fetchPublicSitemapPosts(500, 300, { videoRatio: 0.4 }),
    fetchPublicSitemapUsers(500, 300),
  ]);

  // Honest lastmod: only real, known post dates. Unknown/virtual dates never inflate static pages.
  let latestTimestamp = new Date(SITE_LAUNCH_DATE_ISO).getTime();
  for (const post of publicPosts) {
    const d = parseValidDate(post.updatedAt) || parseValidDate(post.createdAt);
    if (d && d.getTime() > latestTimestamp) latestTimestamp = d.getTime();
  }
  const latestFeedDate = new Date(latestTimestamp);

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: latestFeedDate,
      changeFrequency: "daily",
      priority: 1.0,
      images: [`${siteUrl}/og-image.png`],
    },
    {
      url: `${siteUrl}/explore`,
      lastModified: latestFeedDate,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/posts`,
      lastModified: latestFeedDate,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/reels`,
      lastModified: latestFeedDate,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/about`,
      lastModified: STATIC_EDITORIAL_LASTMOD,
      changeFrequency: "monthly",
      priority: 0.85,
      images: [`${siteUrl}/og-image.png`],
    },
    {
      url: `${siteUrl}/accounts/login`,
      lastModified: STATIC_EDITORIAL_LASTMOD,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${siteUrl}/accounts/register`,
      lastModified: STATIC_EDITORIAL_LASTMOD,
      changeFrequency: "monthly",
      priority: 0.75,
    },
    {
      url: `${siteUrl}/privacy`,
      lastModified: STATIC_EDITORIAL_LASTMOD,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: `${siteUrl}/terms`,
      lastModified: STATIC_EDITORIAL_LASTMOD,
      changeFrequency: "yearly",
      priority: 0.4,
    },
  ];

  const seenUrls = new Set<string>(staticRoutes.map((entry) => entry.url));

  const profileRoutes: MetadataRoute.Sitemap = [];
  for (const user of publicUsers) {
    const username = String(user.username || "").trim();
    if (!username || RESERVED_ROOT_SEGMENTS.has(username.toLowerCase())) {
      continue;
    }
    const profileUrl = `${siteUrl}/${encodeURIComponent(username)}`;
    if (seenUrls.has(profileUrl)) continue;
    seenUrls.add(profileUrl);

    const profileImages = isValidHttpUrl(user.profilePicture)
      ? [escapeSitemapUrl(user.profilePicture)]
      : undefined;

    const profileLastMod = parseValidDate(user.updatedAt);
    profileRoutes.push({
      url: profileUrl,
      ...(profileLastMod ? { lastModified: profileLastMod } : {}),
      changeFrequency: "weekly",
      priority: 0.8,
      ...(profileImages ? { images: profileImages } : {}),
    });
  }

  // Emit one canonical URL per content item: video -> /reels/[id], image/carousel -> /post/[id]
  const contentRoutes: MetadataRoute.Sitemap = [];
  for (const post of publicPosts) {
    const id = String(post._id || "").trim();
    if (!id) continue;

    const canonicalUrl =
      post.type === "video"
        ? `${siteUrl}/reels/${encodeURIComponent(id)}`
        : `${siteUrl}/post/${encodeURIComponent(id)}`;

    if (seenUrls.has(canonicalUrl)) continue;
    seenUrls.add(canonicalUrl);

    const postLastMod = parseValidDate(post.updatedAt) || parseValidDate(post.createdAt);

    const validImages = Array.from(
      new Set(
        [
          ...(Array.isArray(post.images) ? post.images : []),
          post.thumbnailUrl,
        ]
          .filter(isValidHttpUrl)
          .map((u) => escapeSitemapUrl(u))
      )
    ).slice(0, 5);

    contentRoutes.push({
      url: canonicalUrl,
      ...(postLastMod ? { lastModified: postLastMod } : {}),
      changeFrequency: "weekly",
      priority: 0.8,
      ...(validImages.length > 0 ? { images: validImages } : {}),
    });
  }

  return [...staticRoutes, ...profileRoutes, ...contentRoutes];
}
