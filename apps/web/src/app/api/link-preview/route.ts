import dns from "node:dns/promises";
import net from "node:net";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface LinkPreviewData {
  ok: true;
  url: string;
  domain: string;
  title: string;
  description: string;
  image: string | null;
  favicon: string;
  siteName: string;
}

interface CacheEntry {
  data: LinkPreviewData;
  expiresAt: number;
}

const previewCache = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 500;
const SUCCESS_TTL_MS = 6 * 60 * 60 * 1000;
const FALLBACK_TTL_MS = 5 * 60 * 1000;
const SUCCESS_CACHE_CONTROL =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";
const MAX_HTML_BYTES = 180 * 1024;
const MAX_REDIRECTS = 3;

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIP(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (net.isIPv4(cleaned)) {
    return isPrivateOrReservedIPv4(cleaned);
  }
  if (net.isIPv6(cleaned)) {
    if (cleaned === "::" || cleaned === "::1") return true;
    if (cleaned.startsWith("::ffff:")) {
      const mapped = cleaned.slice("::ffff:".length);
      if (net.isIPv4(mapped)) {
        return isPrivateOrReservedIPv4(mapped);
      }
      const hexParts = mapped.split(":");
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateOrReservedIPv4(v4);
        }
      }
      return true;
    }
    const firstHextet = parseInt(cleaned.split(":")[0] || "0", 16);
    if (!Number.isNaN(firstHextet)) {
      // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
      if ((firstHextet & 0xfe00) === 0xfc00) return true;
      if ((firstHextet & 0xffc0) === 0xfe80) return true;
      if ((firstHextet & 0xff00) === 0xff00) return true;
    }
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.endsWith(".lan") ||
    h.endsWith(".home") ||
    h === "metadata.google.internal"
  ) {
    return true;
  }
  return false;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("INVALID_URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("UNSUPPORTED_PROTOCOL");
  }
  if (parsed.username || parsed.password) {
    throw new Error("CREDENTIALS_NOT_ALLOWED");
  }
  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new Error("DISALLOWED_PORT");
  }
  const hostname = parsed.hostname;
  if (isBlockedHostname(hostname)) {
    throw new Error("BLOCKED_HOST");
  }

  const literalIp = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(literalIp)) {
    if (isPrivateOrReservedIP(literalIp)) {
      throw new Error("PRIVATE_IP");
    }
    return parsed;
  }

  let records: { address: string }[];
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    return parsed;
  }
  if (!records || records.length === 0) {
    return parsed;
  }
  for (const rec of records) {
    if (isPrivateOrReservedIP(rec.address)) {
      throw new Error("PRIVATE_IP");
    }
  }
  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(tag)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function resolveHttpAssetUrl(raw: string | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

function formatDomain(hostname: string): string {
  return hostname.replace(/^www\./i, "").toLowerCase();
}

function buildFallbackTitle(domain: string): string {
  const root = domain.split(".")[0] || domain;
  return root.charAt(0).toUpperCase() + root.slice(1);
}

function parseMetadataFromHtml(
  html: string,
  finalUrl: string
): Omit<LinkPreviewData, "ok"> {
  const parsed = new URL(finalUrl);
  const domain = formatDomain(parsed.hostname);
  const googleFavicon = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;

  const metaMap = new Map<string, string>();
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = parseAttributes(tag);
    const key = (attrs.property || attrs.name || "").toLowerCase();
    const content = attrs.content || "";
    if (key && content && !metaMap.has(key)) {
      metaMap.set(key, content);
    }
  }

  let rawIcon = "";
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  const iconPriority = ["apple-touch-icon", "icon", "shortcut icon"];
  let bestIconRank = 999;
  for (const tag of linkTags) {
    const attrs = parseAttributes(tag);
    const rel = (attrs.rel || "").toLowerCase();
    const href = attrs.href || "";
    if (!rel || !href) continue;
    for (let rank = 0; rank < iconPriority.length; rank++) {
      if (rel.includes(iconPriority[rank]) && rank < bestIconRank) {
        bestIconRank = rank;
        rawIcon = href;
      }
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : "";

  const rawTitle =
    metaMap.get("og:title") ||
    metaMap.get("twitter:title") ||
    htmlTitle ||
    buildFallbackTitle(domain);

  const rawDescription =
    metaMap.get("og:description") ||
    metaMap.get("twitter:description") ||
    metaMap.get("description") ||
    "";

  const rawImage =
    metaMap.get("og:image") ||
    metaMap.get("og:image:secure_url") ||
    metaMap.get("twitter:image") ||
    metaMap.get("twitter:image:src") ||
    "";

  const siteName =
    metaMap.get("og:site_name") || buildFallbackTitle(domain);

  return {
    url: finalUrl,
    domain,
    title: rawTitle.slice(0, 160),
    description: rawDescription.slice(0, 260),
    image: resolveHttpAssetUrl(rawImage, finalUrl),
    favicon: resolveHttpAssetUrl(rawIcon, finalUrl) || googleFavicon,
    siteName: siteName.slice(0, 80),
  };
}

async function readHeadLimitedHtml(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let out = "";
  try {
    while (total < MAX_HTML_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        out += decoder.decode(value, { stream: true });
        if (/<\/head>/i.test(out)) break;
      }
    }
    out += decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
  }
  return out;
}

async function fetchWithValidatedRedirects(
  startUrl: URL,
  userAgent: string
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(4500),
      headers: {
        "User-Agent": userAgent,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      void res.body?.cancel().catch(() => {});
      if (!location) {
        return { res, finalUrl: currentUrl.toString() };
      }
      const nextRaw = new URL(location, currentUrl.toString()).toString();
      currentUrl = await assertSafePublicUrl(nextRaw);
      continue;
    }
    return { res, finalUrl: currentUrl.toString() };
  }
  throw new Error("TOO_MANY_REDIRECTS");
}

function setCache(key: string, data: LinkPreviewData, ttlMs: number) {
  if (previewCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = previewCache.keys().next().value;
    if (firstKey) previewCache.delete(firstKey);
  }
  previewCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url")?.trim() || "";
  if (!rawUrl) {
    return NextResponse.json({ ok: false, error: "Missing url" }, { status: 400 });
  }

  let validatedUrl: URL;
  try {
    validatedUrl = await assertSafePublicUrl(rawUrl);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Blocked URL" },
      { status: 400 }
    );
  }

  const cacheKey = validatedUrl.toString();
  const cached = previewCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.data, {
      headers: { "Cache-Control": SUCCESS_CACHE_CONTROL },
    });
  }

  const domain = formatDomain(validatedUrl.hostname);
  const fallbackData: LinkPreviewData = {
    ok: true,
    url: cacheKey,
    domain,
    title: buildFallbackTitle(domain),
    description: "",
    image: null,
    favicon: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
    siteName: buildFallbackTitle(domain),
  };

  try {
    const crawlerUA =
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
    const browserUA =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    let attempt = await fetchWithValidatedRedirects(validatedUrl, crawlerUA);
    if (!attempt.res.ok && attempt.res.status >= 400) {
      void attempt.res.body?.cancel().catch(() => {});
      attempt = await fetchWithValidatedRedirects(validatedUrl, browserUA);
    }

    const contentType = (attempt.res.headers.get("content-type") || "").toLowerCase();
    if (
      !attempt.res.ok ||
      (!contentType.includes("text/html") &&
        !contentType.includes("application/xhtml+xml"))
    ) {
      void attempt.res.body?.cancel().catch(() => {});
      setCache(cacheKey, fallbackData, FALLBACK_TTL_MS);
      return NextResponse.json(fallbackData, {
        headers: { "Cache-Control": "public, max-age=300" },
      });
    }

    const html = await readHeadLimitedHtml(attempt.res);
    const meta = parseMetadataFromHtml(html, attempt.finalUrl);
    const result: LinkPreviewData = { ok: true, ...meta };
    setCache(cacheKey, result, SUCCESS_TTL_MS);
    return NextResponse.json(result, {
      headers: { "Cache-Control": SUCCESS_CACHE_CONTROL },
    });
  } catch {
    setCache(cacheKey, fallbackData, FALLBACK_TTL_MS);
    return NextResponse.json(fallbackData, {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  }
}
