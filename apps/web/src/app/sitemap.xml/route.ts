import { getSiteUrl } from "@/libs/Seo";
import { fetchPublicSitemapPosts, fetchPublicSitemapUsers } from "@/libs/PostSeo";
import {
  SITEMAP_HEADERS,
  SITEMAP_STATIC_EDITORIAL_LASTMOD,
  getLatestValidDate,
  renderSitemapIndexXml,
} from "@/libs/SitemapXml";

export const revalidate = 300;

export async function GET() {
  const siteUrl = getSiteUrl();

  const [posts, reels, users] = await Promise.all([
    fetchPublicSitemapPosts(5000, 300, { type: "image", includeAll: true }),
    fetchPublicSitemapPosts(5000, 300, { type: "video", includeAll: true }),
    fetchPublicSitemapUsers(5000, 300, { includeAll: true }),
  ]);

  const latestPostsDate = getLatestValidDate(posts);
  const latestReelsDate = getLatestValidDate(reels);
  const latestUsersDate = getLatestValidDate(users);
  const latestContentDate = getLatestValidDate([...posts, ...reels]);

  const pagesLastmod =
    latestContentDate &&
    latestContentDate.getTime() > SITEMAP_STATIC_EDITORIAL_LASTMOD.getTime()
      ? latestContentDate
      : SITEMAP_STATIC_EDITORIAL_LASTMOD;

  const xml = renderSitemapIndexXml([
    { loc: `${siteUrl}/sitemap-pages.xml`, lastmod: pagesLastmod },
    { loc: `${siteUrl}/sitemap-profiles.xml`, lastmod: latestUsersDate },
    { loc: `${siteUrl}/sitemap-posts.xml`, lastmod: latestPostsDate },
    { loc: `${siteUrl}/sitemap-reels.xml`, lastmod: latestReelsDate },
  ]);

  return new Response(xml, { headers: SITEMAP_HEADERS });
}
