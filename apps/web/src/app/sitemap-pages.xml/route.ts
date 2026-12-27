import { getSiteUrl } from "@/libs/Seo";
import { fetchPublicSitemapPosts } from "@/libs/PostSeo";
import { ABOUT_SUBPAGES } from "@/components/about/aboutSubpages";
import {
  SITEMAP_HEADERS,
  SITEMAP_STATIC_EDITORIAL_LASTMOD,
  getLatestValidDate,
  renderUrlsetXml,
} from "@/libs/SitemapXml";

export const revalidate = 300;

export async function GET() {
  const siteUrl = getSiteUrl();
  const [posts, reels] = await Promise.all([
    fetchPublicSitemapPosts(500, 300, { type: "image", includeAll: true }),
    fetchPublicSitemapPosts(500, 300, { type: "video", includeAll: true }),
  ]);

  const latestFeedDate =
    getLatestValidDate([...posts, ...reels]) || SITEMAP_STATIC_EDITORIAL_LASTMOD;

  const xml = renderUrlsetXml([
    {
      loc: `${siteUrl}/`,
      lastmod: latestFeedDate,
      changefreq: "daily",
      priority: 1.0,
      images: [`${siteUrl}/og-image.png`],
    },
    {
      loc: `${siteUrl}/explore`,
      lastmod: latestFeedDate,
      changefreq: "daily",
      priority: 0.9,
    },
    {
      loc: `${siteUrl}/posts`,
      lastmod: latestFeedDate,
      changefreq: "daily",
      priority: 0.9,
    },
    {
      loc: `${siteUrl}/reels`,
      lastmod: latestFeedDate,
      changefreq: "daily",
      priority: 0.9,
    },
    {
      loc: `${siteUrl}/about`,
      lastmod: SITEMAP_STATIC_EDITORIAL_LASTMOD,
      changefreq: "monthly",
      priority: 0.85,
      images: [`${siteUrl}/og-image.png`],
    },
    ...ABOUT_SUBPAGES.map((page) => ({
      loc: `${siteUrl}/about/${page.slug}`,
      lastmod: SITEMAP_STATIC_EDITORIAL_LASTMOD,
      changefreq: "monthly" as const,
      priority: page.slug.includes("/") ? 0.65 : 0.75,
    })),
    {
      loc: `${siteUrl}/accounts/login`,
      lastmod: SITEMAP_STATIC_EDITORIAL_LASTMOD,
      changefreq: "monthly",
      priority: 0.7,
    },
    {
      loc: `${siteUrl}/accounts/register`,
      lastmod: SITEMAP_STATIC_EDITORIAL_LASTMOD,
      changefreq: "monthly",
      priority: 0.75,
    },
    {
      loc: `${siteUrl}/privacy`,
      lastmod: SITEMAP_STATIC_EDITORIAL_LASTMOD,
      changefreq: "yearly",
      priority: 0.4,
    },
    {
      loc: `${siteUrl}/terms`,
      lastmod: SITEMAP_STATIC_EDITORIAL_LASTMOD,
      changefreq: "yearly",
      priority: 0.4,
    },
  ]);

  return new Response(xml, { headers: SITEMAP_HEADERS });
}
