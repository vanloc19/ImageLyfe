import { getSiteUrl } from "@/libs/Seo";
import { sitemapUnavailable } from "@/libs/SitemapXml";
import { fetchPublicSitemapPosts } from "@/libs/PostSeo";

export const revalidate = 300;

function xmlEscape(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function trimText(text: string, fallback: string, max = 2048): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > 0 ? clean.slice(0, max) : fallback;
}

export async function GET() {
  const siteUrl = getSiteUrl();
  const videos = await fetchPublicSitemapPosts(5000, 300, {
    type: "video",
  });
  if (!videos) return sitemapUnavailable();

  // Google requires content_loc (direct video file) when player_loc is absent.
  // We intentionally do NOT emit player_loc: it used to point at the HTML watch page URL,
  // which Search Console flags as an invalid video player URL.
  const entries = videos
    .filter((v) => v.thumbnailUrl && v.videoUrl)
    .map((v) => {
      const pageUrl = `${siteUrl}/reels/${encodeURIComponent(v._id)}`;
      const contentUrl = String(v.videoUrl || "");
      const title = trimText(v.caption || "", `Video Reels của @${v.authorUsername || "imagelyfe"}`, 100);
      const description = trimText(
        v.caption || "",
        `Video ngắn Reels của @${v.authorUsername || "imagelyfe"} trên ImageLyfe.`
      );
      const lines = [
        "  <url>",
        `    <loc>${xmlEscape(pageUrl)}</loc>`,
        "    <video:video>",
        `      <video:thumbnail_loc>${xmlEscape(v.thumbnailUrl)}</video:thumbnail_loc>`,
        `      <video:title>${xmlEscape(title)}</video:title>`,
        `      <video:description>${xmlEscape(description)}</video:description>`,
        `      <video:content_loc>${xmlEscape(contentUrl)}</video:content_loc>`,
        typeof v.duration === "number" && v.duration > 0
          ? `      <video:duration>${Math.round(v.duration)}</video:duration>`
          : "",
        v.authorUsername
          ? `      <video:uploader info="${xmlEscape(`${siteUrl}/${encodeURIComponent(v.authorUsername)}`)}">${xmlEscape(v.authorFullName || v.authorUsername)}</video:uploader>`
          : "",
        "      <video:family_friendly>yes</video:family_friendly>",
        v.createdAt
          ? `      <video:publication_date>${xmlEscape(new Date(v.createdAt).toISOString())}</video:publication_date>`
          : "",
        "    </video:video>",
        "  </url>",
      ].filter(Boolean);
      return lines.join("\n");
    });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${entries.join("\n")}\n</urlset>\n`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=600",
    },
  });
}
