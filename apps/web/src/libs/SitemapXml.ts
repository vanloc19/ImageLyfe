export const SITEMAP_HEADERS = {
  "Content-Type": "application/xml; charset=utf-8",
  "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=600",
} as const;

export function sitemapUnavailable() {
  return new Response("Tạm thời không tải được sitemap.", {
    status: 503,
    headers: { "Cache-Control": "no-store", "Retry-After": "300" },
  });
}

export const SITEMAP_STATIC_EDITORIAL_LASTMOD = new Date("2026-12-16T00:00:00.000Z");

export const RESERVED_SITEMAP_USERNAMES = new Set([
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
  "sitemap.xml",
  "sitemap-pages.xml",
  "sitemap-profiles.xml",
  "sitemap-posts.xml",
  "sitemap-reels.xml",
  "video-sitemap.xml",
  "robots.txt",
]);

export function xmlEscape(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function isValidHttpUrl(url?: string | null): url is string {
  if (!url) return false;
  return /^https?:\/\/[^\s]+$/i.test(url.trim());
}

export function parseValidDate(value?: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getLatestValidDate(
  items: Array<{ updatedAt?: string | null; createdAt?: string | null }>
): Date | null {
  let latest: Date | null = null;
  for (const item of items) {
    const candidate = parseValidDate(item.updatedAt) || parseValidDate(item.createdAt);
    if (candidate && (!latest || candidate.getTime() > latest.getTime())) {
      latest = candidate;
    }
  }
  return latest;
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: Date | null;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: number;
  images?: string[];
}

export function renderUrlsetXml(entries: SitemapUrlEntry[]): string {
  const hasImages = entries.some((entry) => entry.images && entry.images.length > 0);
  const namespace = hasImages
    ? 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'
    : 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

  const body = entries
    .map((entry) => {
      const lines = ["  <url>", `    <loc>${xmlEscape(entry.loc)}</loc>`];
      if (entry.lastmod) {
        lines.push(`    <lastmod>${entry.lastmod.toISOString()}</lastmod>`);
      }
      if (entry.changefreq) {
        lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
      }
      if (typeof entry.priority === "number") {
        lines.push(`    <priority>${entry.priority.toFixed(2).replace(/0$/, "")}</priority>`);
      }
      if (entry.images && entry.images.length > 0) {
        for (const img of entry.images) {
          lines.push(
            "    <image:image>",
            `      <image:loc>${xmlEscape(img)}</image:loc>`,
            "    </image:image>"
          );
        }
      }
      lines.push("  </url>");
      return lines.join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${namespace}>\n${body}\n</urlset>\n`;
}

export function renderSitemapIndexXml(
  sitemaps: Array<{ loc: string; lastmod?: Date | null }>
): string {
  const body = sitemaps
    .map((entry) => {
      const lines = ["  <sitemap>", `    <loc>${xmlEscape(entry.loc)}</loc>`];
      if (entry.lastmod) {
        lines.push(`    <lastmod>${entry.lastmod.toISOString()}</lastmod>`);
      }
      lines.push("  </sitemap>");
      return lines.join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}
