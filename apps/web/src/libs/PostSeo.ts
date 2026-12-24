import { cache } from "react";
import { Env } from "@/libs/Env";

export interface PublicPostSeoData {
  _id: string;
  caption: string;
  type: "image" | "video";
  fileUrl: string;
  thumbnailUrl: string;
  images: string[];
  likesCount: number;
  commentsCount: number;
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
  updatedAt: string | null;
  createdAt: string | null;
  thumbnailUrl: string;
  images: string[];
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
}

export interface PublicSitemapUserItem {
  username: string;
  profilePicture: string;
  updatedAt: string | null;
}

export interface PublicFeedPreviewItem {
  _id: string;
  caption: string;
  type: "image" | "video";
  thumbnailUrl: string;
  authorUsername: string;
  authorFullName: string;
  authorProfilePicture?: string;
  likesCount?: number;
  commentsCount?: number;
  createdAt?: string | null;
}

// Server-only upstream origin; production api traffic is normally proxied by Next `/api/*` rewrite.
const DEFAULT_BACKEND_ORIGIN = "https://social-api-xwub.onrender.com";

function getBackendApiBaseUrl(): string {
  const raw = (Env.BACKEND_ORIGIN || DEFAULT_BACKEND_ORIGIN).trim();
  if (!raw) return "";
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/+$/, "");
}

export const fetchPublicPostSeo = cache(
  async (postId: string): Promise<PublicPostSeoData | null> => {
    if (!postId) return null;
    try {
      const apiBase = getBackendApiBaseUrl();
      if (!apiBase) return null;
      const res = await fetch(
        `${apiBase}/api/posts/public/seo/${encodeURIComponent(postId)}`,
        {
          next: { revalidate: 300 },
          signal: AbortSignal.timeout(4000),
        },
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!data?.success || !data?.post) return null;
      return data.post as PublicPostSeoData;
    } catch {
      return null;
    }
  },
);

export const fetchPublicProfileSeo = cache(
  async (identifier: string): Promise<PublicProfileSeoData | null> => {
    if (!identifier) return null;
    try {
      const apiBase = getBackendApiBaseUrl();
      if (!apiBase) return null;
      const res = await fetch(
        `${apiBase}/api/user/public/seo/${encodeURIComponent(identifier)}`,
        {
          next: { revalidate: 300 },
          signal: AbortSignal.timeout(4000),
        },
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!data?.success || !data?.profile) return null;
      return data.profile as PublicProfileSeoData;
    } catch {
      return null;
    }
  },
);

export async function fetchPublicSitemapPosts(
  limit = 500,
  revalidateSeconds = 300
): Promise<PublicSitemapPostItem[]> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return [];
    const fetchInit: RequestInit & { next?: { revalidate: number } } =
      revalidateSeconds > 0
        ? {
            next: { revalidate: revalidateSeconds },
            signal: AbortSignal.timeout(5000),
          }
        : {
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
          };
    const res = await fetch(
      `${apiBase}/api/posts/public/sitemap?limit=${limit}`,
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
  revalidateSeconds = 300
): Promise<PublicSitemapUserItem[]> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return [];
    const fetchInit: RequestInit & { next?: { revalidate: number } } =
      revalidateSeconds > 0
        ? {
            next: { revalidate: revalidateSeconds },
            signal: AbortSignal.timeout(5000),
          }
        : {
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
          };
    const res = await fetch(
      `${apiBase}/api/user/public/sitemap?limit=${limit}`,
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

  return {
    _id: id,
    caption: String(raw.caption || "").trim().slice(0, 140),
    type,
    thumbnailUrl,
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

export async function fetchPublicPostsDirectory(
  limit = 48
): Promise<{ items: PublicFeedPreviewItem[]; total: number; hasMore: boolean }> {
  try {
    const apiBase = getBackendApiBaseUrl();
    if (!apiBase) return { items: [], total: 0, hasMore: false };
    const res = await fetch(
      `${apiBase}/api/posts/explore?page=1&limit=${limit}`,
      {
        next: { revalidate: 300 },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return { items: [], total: 0, hasMore: false };
    const data = await res.json();
    const rawList = Array.isArray(data?.posts) ? data.posts : [];
    const items = rawList
      .map((item: Record<string, unknown>) => toPreviewItem(item))
      .filter((item: PublicFeedPreviewItem | null): item is PublicFeedPreviewItem => Boolean(item));
    return {
      items,
      total: typeof data?.total === "number" ? data.total : items.length,
      hasMore: Boolean(data?.hasMore),
    };
  } catch {
    return { items: [], total: 0, hasMore: false };
  }
}
