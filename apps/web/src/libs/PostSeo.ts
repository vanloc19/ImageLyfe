import { cache } from "react";
import { Env } from "@/libs/Env";

// ---------------------------------------------------------------------------
// Stale cache + fallback telemetry for SSR SEO fetches.
// Goal: a slow/failing backend must never turn a real post/profile into noindex.
// - Fresh TTL: 300s (matches backend Cache-Control max-age)
// - Stale TTL: 24h (served on upstream error/timeout, flagged degraded)
// - Requests are deduped per render via React `cache()`.
// ---------------------------------------------------------------------------
const POST_SEO_FRESH_MS = 300_000;
const POST_SEO_STALE_MS = 24 * 60 * 60 * 1000;
const POST_SEO_TIMEOUT_MS = Math.min(
  8000,
  Math.max(1000, Number(process.env.POST_SEO_TIMEOUT_MS) || 3500)
);

type SeoCacheEntry = { data: unknown; fetchedAt: number };
type SeoGlobalState = {
  cache: Map<string, SeoCacheEntry>;
  inflight: Map<string, Promise<unknown>>;
  stats: {
    requests: number;
    freshHits: number;
    staleHits: number;
    upstreamErrors: number;
    unavailable: number;
    notFound: number;
    lastFallbackLogAt: number;
  };
};

function getSeoState(): SeoGlobalState {
  const g = globalThis as unknown as { __igSeoState?: SeoGlobalState };
  if (!g.__igSeoState) {
    g.__igSeoState = {
      cache: new Map(),
      inflight: new Map(),
      stats: {
        requests: 0,
        freshHits: 0,
        staleHits: 0,
        upstreamErrors: 0,
        unavailable: 0,
        notFound: 0,
        lastFallbackLogAt: 0,
      },
    };
  }
  return g.__igSeoState;
}

export interface SeoFetchResult<T> {
  status: "ok" | "notfound" | "unavailable";
  data: T | null;
  degraded?: boolean;
}

export function getSeoFallbackStats() {
  const s = getSeoState().stats;
  const denom = Math.max(1, s.requests);
  return {
    ...s,
    staleHitRate: Number((s.staleHits / denom).toFixed(4)),
    unavailableRate: Number((s.unavailable / denom).toFixed(4)),
    notFoundRate: Number((s.notFound / denom).toFixed(4)),
  };
}

function logFallback(kind: "stale" | "unavailable", key: string, reason: string) {
  const state = getSeoState();
  const now = Date.now();
  // Never flood logs: at most one line every 30s, always includes cumulative ratio.
  if (now - state.stats.lastFallbackLogAt < 30_000) return;
  state.stats.lastFallbackLogAt = now;
  const stats = getSeoFallbackStats();
  console.warn(
    `[seo-fallback] kind=${kind} key=${key} reason=${reason} ` +
      `staleHitRate=${stats.staleHitRate} unavailableRate=${stats.unavailableRate} requests=${stats.requests}`
  );
}

async function seoFetchJson<T>(
  key: string,
  url: string,
  select: (data: unknown) => T | null
): Promise<SeoFetchResult<T>> {
  const state = getSeoState();
  state.stats.requests++;
  const cached = state.cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < POST_SEO_FRESH_MS) {
    state.stats.freshHits++;
    return { status: "ok", data: cached.data as T };
  }

  const inflight = state.inflight.get(key);
  if (inflight) {
    try {
      const data = (await inflight) as T;
      return { status: "ok", data };
    } catch {
      // fall through to stale/error handling below
    }
  }

  const run = (async () => {
    const res = await fetch(url, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(POST_SEO_TIMEOUT_MS),
    });
    if (res.status === 404) {
      const notFound = new Error("notfound");
      (notFound as Error & { code?: string }).code = "NOTFOUND";
      throw notFound;
    }
    if (!res.ok) {
      throw new Error(`upstream_${res.status}`);
    }
    const raw = await res.json();
    const selected = select(raw);
    if (!selected) {
      const notFound = new Error("invalid_payload");
      (notFound as Error & { code?: string }).code = "NOTFOUND";
      throw notFound;
    }
    state.cache.set(key, { data: selected, fetchedAt: Date.now() });
    return selected;
  })();
  state.inflight.set(key, run);

  try {
    const data = (await run) as T;
    return { status: "ok", data };
  } catch (error) {
    const code = (error as Error & { code?: string })?.code;
    const reason = error instanceof Error ? error.message : String(error);
    if (code === "NOTFOUND") {
      state.stats.notFound++;
      // Explicit 404 must win over stale data: deleted/private content should not stay indexable.
      state.cache.delete(key);
      return { status: "notfound", data: null };
    }
    state.stats.upstreamErrors++;
    if (cached && Date.now() - cached.fetchedAt < POST_SEO_STALE_MS) {
      state.stats.staleHits++;
      logFallback("stale", key, reason);
      return { status: "ok", data: cached.data as T, degraded: true };
    }
    state.stats.unavailable++;
    logFallback("unavailable", key, reason);
    return { status: "unavailable", data: null };
  } finally {
    state.inflight.delete(key);
  }
}

export interface PublicPostComment {
  text: string;
  authorName: string;
  authorUsername: string;
  datePublished: string | null;
}

export interface PublicPostSeoData {
  _id: string;
  caption: string;
  type: "image" | "video";
  fileUrl: string;
  videoUrl?: string;
  thumbnailUrl: string;
  images: string[];
  duration?: number;
  likesCount: number;
  commentsCount: number;
  comments?: PublicPostComment[];
  indexWorthy?: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  author: {
    username: string;
    fullName: string;
    profilePicture: string;
    checkMark: boolean;
  };
}

export interface PublicSitemapPostItem {
  _id: string;
  type?: "image" | "video";
  caption?: string;
  authorUsername?: string;
  authorFullName?: string;
  authorProfilePicture?: string;
  updatedAt: string | null;
  createdAt: string | null;
  thumbnailUrl: string;
  images: string[];
  likesCount?: number;
  commentsCount?: number;
  videoUrl?: string;
  duration?: number | null;
}

export interface PublicProfileRecentPost {
  _id: string;
  caption: string;
  type: "image" | "video";
  thumbnailUrl: string;
  createdAt: string | null;
}

export interface PublicProfileSeoData {
  _id: string;
  username: string;
  fullName: string;
  bio: string;
  website: string;
  profilePicture: string;
  checkMark: boolean;
  isPrivate: boolean;
  postsCount: number;
  followersCount: number;
  followingCount: number;
  updatedAt: string | null;
  recentPosts: PublicProfileRecentPost[];
  indexWorthy?: boolean;
}

export interface PublicSitemapUserItem {
  username: string;
  profilePicture: string;
  updatedAt: string | null;
  fullName?: string;
  bio?: string;
  postsCount?: number;
}

export interface PublicFeedPreviewItem {
  _id: string;
  caption: string;
  type: "image" | "video";
  thumbnailUrl: string;
  videoUrl?: string;
  authorUsername: string;
  authorFullName: string;
  authorProfilePicture?: string;
  likesCount?: number;
  commentsCount?: number;
  createdAt?: string | null;
}

export interface PublicProfileDirectoryItem {
  username: string;
  fullName: string;
  profilePicture: string;
  checkMark: boolean;
  postsCount: number;
}

export interface PublicDirectoryResult {
  items: PublicFeedPreviewItem[];
  total: number;
  page: number;
  hasMore: boolean;
}

// Server-only upstream origin; production api traffic is normally proxied by Next `/api/*` rewrite.
const DEFAULT_BACKEND_ORIGIN = "https://social-api-xwub.onrender.com";

function getBackendApiBaseUrl(): string {
  const raw = (Env.BACKEND_ORIGIN || DEFAULT_BACKEND_ORIGIN).trim();
  if (!raw) return "";
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/+$/, "");
}

export const fetchPublicPostSeoResult = cache(
  async (postId: string): Promise<SeoFetchResult<PublicPostSeoData>> => {
    if (!postId) return { status: "notfound", data: null };
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return { status: "unavailable", data: null };
    return seoFetchJson<PublicPostSeoData>(
      `post:${postId}`,
      `${apiBase}/api/posts/public/seo/${encodeURIComponent(postId)}`,
      (data) => {
        const d = data as { success?: boolean; post?: PublicPostSeoData };
        return d?.success && d?.post ? d.post : null;
      }
    );
  }
);

export const fetchPublicProfileSeoResult = cache(
  async (identifier: string): Promise<SeoFetchResult<PublicProfileSeoData>> => {
    if (!identifier) return { status: "notfound", data: null };
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return { status: "unavailable", data: null };
    return seoFetchJson<PublicProfileSeoData>(
      `profile:${identifier.toLowerCase()}`,
      `${apiBase}/api/user/public/seo/${encodeURIComponent(identifier)}`,
      (data) => {
        const d = data as { success?: boolean; profile?: PublicProfileSeoData };
        return d?.success && d?.profile ? d.profile : null;
      }
    );
  }
);

// Backwards-compatible wrappers: return last-known/stale data instead of null on transient failure.
export const fetchPublicPostSeo = cache(
  async (postId: string): Promise<PublicPostSeoData | null> => {
    const res = await fetchPublicPostSeoResult(postId);
    return res.data;
  }
);

export const fetchPublicProfileSeo = cache(
  async (identifier: string): Promise<PublicProfileSeoData | null> => {
    const res = await fetchPublicProfileSeoResult(identifier);
    return res.data;
  }
);

export async function fetchPublicSitemapPosts(
  limit = 500,
  revalidateSeconds = 300,
  options: {
    type?: "video" | "image" | "all";
    videoRatio?: number;
    includeAll?: boolean;
  } = {}
): Promise<PublicSitemapPostItem[]> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return [];
    const fetchInit: RequestInit & { next?: { revalidate: number } } =
      revalidateSeconds > 0
        ? {
            next: { revalidate: revalidateSeconds },
            signal: AbortSignal.timeout(8000),
          }
        : {
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          };
    const params = new URLSearchParams({ limit: String(limit) });
    if (options.type === "video" || options.type === "image") {
      params.set("type", options.type);
    } else if (options.videoRatio !== undefined) {
      params.set("videoRatio", String(options.videoRatio));
    } else {
      params.set("videoRatio", "0.4");
    }
    if (options.includeAll) {
      params.set("includeAll", "1");
    }
    const res = await fetch(
      `${apiBase}/api/posts/public/sitemap?${params.toString()}`,
      fetchInit
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!data?.success || !Array.isArray(data.posts)) return [];
    return data.posts as PublicSitemapPostItem[];
  } catch {
    return [];
  }
}

export async function fetchPublicSitemapUsers(
  limit = 500,
  revalidateSeconds = 300,
  options: { includeAll?: boolean } = {}
): Promise<PublicSitemapUserItem[]> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return [];
    const fetchInit: RequestInit & { next?: { revalidate: number } } =
      revalidateSeconds > 0
        ? {
            next: { revalidate: revalidateSeconds },
            signal: AbortSignal.timeout(8000),
          }
        : {
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          };
    const params = new URLSearchParams({ limit: String(limit) });
    if (options.includeAll) {
      params.set("includeAll", "1");
    }
    const res = await fetch(
      `${apiBase}/api/user/public/sitemap?${params.toString()}`,
      fetchInit
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!data?.success || !Array.isArray(data.users)) return [];
    return data.users as PublicSitemapUserItem[];
  } catch {
    return [];
  }
}

function deriveServerVideoPoster(url: string): string {
  if (!url) return "";
  const match = url.match(
    /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(.*)$/i
  );
  if (!match) return "";
  const prefix = match[1];
  let rest = match[2];
  const versionIdx = rest.search(/(?:^|\/)v\d+\//);
  if (versionIdx > 0) {
    rest = rest.slice(versionIdx + 1);
  }
  rest = rest.replace(/\.(mov|mp4|webm|avi|mkv|m4v)(\?.*)?$/i, ".jpg$2");
  return `${prefix}w_720,c_limit,so_0,f_jpg,q_auto:eco/${rest}`;
}

function toPreviewItem(raw: Record<string, unknown>): PublicFeedPreviewItem | null {
  const id = String(raw?._id || "").trim();
  if (!id) return null;
  const author = (raw.author || {}) as Record<string, unknown>;
  const type = raw.type === "video" ? "video" : "image";
  const fileUrl = typeof raw.fileUrl === "string" ? raw.fileUrl : "";
  const posterUrl = typeof raw.posterUrl === "string" ? raw.posterUrl : "";
  const media = Array.isArray(raw.media)
    ? (raw.media as Array<{ url?: string; posterUrl?: string; type?: string }>)
    : [];
  const firstImage = media.find((m) => m?.type !== "video" && m?.url)?.url;
  const firstVideo = media.find((m) => m?.type === "video" && m?.url);
  const thumbnailUrl =
    posterUrl ||
    firstVideo?.posterUrl ||
    firstImage ||
    (type === "image" ? fileUrl : deriveServerVideoPoster(firstVideo?.url || fileUrl)) ||
    "";

  const likesRaw = raw.totalLikes ?? raw.likes;
  const likesCount =
    typeof likesRaw === "number"
      ? likesRaw
      : Array.isArray(likesRaw)
      ? likesRaw.length
      : 0;
  const commentsRaw = raw.totalComments ?? raw.commentCount;
  const commentsCount = typeof commentsRaw === "number" ? commentsRaw : 0;

  const rawVideoUrl = type === "video" ? firstVideo?.url || fileUrl : "";
  const videoUrl =
    rawVideoUrl && /^https?:\/\//i.test(rawVideoUrl) ? rawVideoUrl : undefined;

  return {
    _id: id,
    caption: String(raw.caption || "").trim().slice(0, 140),
    type,
    thumbnailUrl,
    ...(videoUrl ? { videoUrl } : {}),
    authorUsername: String(author.username || "imagelyfe"),
    authorFullName: String(author.fullName || author.username || "ImageLyfe"),
    authorProfilePicture:
      typeof author.profilePicture === "string" ? author.profilePicture : "",
    likesCount,
    commentsCount,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : null,
  };
}

export async function fetchPublicExplorePreview(
  limit = 12
): Promise<PublicFeedPreviewItem[]> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return [];
    const res = await fetch(
      `${apiBase}/api/posts/explore?page=1&limit=${limit}`,
      {
        next: { revalidate: 300 },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = Array.isArray(data?.posts) ? data.posts : [];
    return rawList
      .map((item: Record<string, unknown>) => toPreviewItem(item))
      .filter((item: PublicFeedPreviewItem | null): item is PublicFeedPreviewItem => Boolean(item));
  } catch {
    return [];
  }
}

export async function fetchPublicReelsPreview(
  limit = 36
): Promise<PublicFeedPreviewItem[]> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return [];
    const res = await fetch(
      `${apiBase}/api/posts/reels?page=1&limit=${limit}`,
      {
        next: { revalidate: 300 },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = Array.isArray(data?.reels)
      ? data.reels
      : Array.isArray(data?.posts)
      ? data.posts
      : [];
    return rawList
      .map((item: Record<string, unknown>) => toPreviewItem(item))
      .filter((item: PublicFeedPreviewItem | null): item is PublicFeedPreviewItem => Boolean(item));
  } catch {
    return [];
  }
}

// Fetch top trending/hot Reels with playable direct video URLs sorted by real engagement score.
export async function fetchHotReelsVideos(
  limit = 12
): Promise<PublicFeedPreviewItem[]> {
  const reels = await fetchPublicReelsPreview(36);
  const score = (item: PublicFeedPreviewItem) =>
    Number(item.likesCount || 0) + Number(item.commentsCount || 0) * 3;

  return reels
    .filter(
      (item) =>
        item.type === "video" &&
        Boolean(item.videoUrl) &&
        Boolean(item.thumbnailUrl) &&
        !/hiring|tuyển dụng/i.test(item.caption || "")
    )
    .sort((a, b) => {
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return a._id.localeCompare(b._id);
    })
    .slice(0, limit);
}

function sitemapPostToPreview(item: PublicSitemapPostItem): PublicFeedPreviewItem {
  return {
    _id: item._id,
    caption: String(item.caption || "").trim(),
    type: item.type === "video" ? "video" : "image",
    thumbnailUrl: item.thumbnailUrl || "",
    authorUsername: item.authorUsername || "imagelyfe",
    authorFullName: item.authorFullName || item.authorUsername || "ImageLyfe",
    authorProfilePicture: item.authorProfilePicture || "",
    likesCount: typeof item.likesCount === "number" ? item.likesCount : undefined,
    commentsCount: typeof item.commentsCount === "number" ? item.commentsCount : undefined,
    createdAt: item.createdAt,
  };
}

function paginate<T>(all: T[], page: number, pageSize: number) {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  const start = (safePage - 1) * pageSize;
  return {
    items: all.slice(start, start + pageSize),
    total: all.length,
    page: safePage,
    hasMore: start + pageSize < all.length,
  };
}

// Directory pages mirror the sitemap list exactly, so every indexable URL is reachable via
// deterministic pagination links (guest grids stay crawlable and stable across requests).
export async function fetchPublicPostsDirectory(
  limit = 48,
  page = 1
): Promise<PublicDirectoryResult> {
  const all = await fetchPublicSitemapPosts(500, 300, { videoRatio: 0.4 });
  const result = paginate(all.map(sitemapPostToPreview), page, limit);
  return result;
}

export async function fetchPublicReelsDirectory(
  limit = 36,
  page = 1
): Promise<PublicDirectoryResult> {
  const all = await fetchPublicSitemapPosts(500, 300, { type: "video" });
  const result = paginate(all.map(sitemapPostToPreview), page, limit);
  return result;
}

export async function fetchPublicProfileDirectory(
  limit = 48,
  page = 1
): Promise<{ items: PublicProfileDirectoryItem[]; total: number; page: number; hasMore: boolean }> {
  const all = await fetchPublicSitemapUsers(500, 300);
  const mapped: PublicProfileDirectoryItem[] = all
    .map((u) => ({
      username: String(u.username || ""),
      fullName: String(u.fullName || u.username || ""),
      profilePicture: String(u.profilePicture || ""),
      checkMark: false,
      postsCount: Number(u.postsCount || 0),
    }))
    .filter((u) => u.username);
  return paginate(mapped, page, limit);
}

// Related content for a watch page: same-type public items excluding current ID (SSR-visible links).
export async function fetchRelatedPublicPosts(
  currentId: string,
  { type, limit = 6 }: { type: "image" | "video"; limit?: number }
): Promise<PublicFeedPreviewItem[]> {
  const apiBase = getBackendApiBaseUrl();
  if (!apiBase) return [];
  try {
    const res = await fetch(
      type === "video"
        ? `${apiBase}/api/posts/reels?page=1&limit=${Math.min(48, limit * 4)}`
        : `${apiBase}/api/posts/explore?page=1&limit=${Math.min(48, limit * 4)}`,
      { next: { revalidate: 300 }, signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = Array.isArray(data?.reels)
      ? data.reels
      : Array.isArray(data?.posts)
      ? data.posts
      : [];
    return rawList
      .map((item: Record<string, unknown>) => toPreviewItem(item))
      .filter(
        (item: PublicFeedPreviewItem | null): item is PublicFeedPreviewItem =>
          Boolean(item) && Boolean(item) && item?._id !== currentId && (type === "video" ? item?.type === "video" : true)
      )
      .slice(0, limit);
  } catch {
    return [];
  }
}
