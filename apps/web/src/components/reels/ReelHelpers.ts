import type { ReelPost } from "./ReelTypes";

export const SAVED_STORAGE_KEY = "ig_saved_reels";
export const REPOSTED_STORAGE_KEY = "ig_reposted_reels";

export function extractReelIdFromLocation(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const match = window.location.pathname.match(/^\/reels\/([^/?#]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

export function formatReelCount(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")}M`;
  }
  if (value >= 10_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")}K`;
  }
  return value.toLocaleString("vi-VN");
}

export function getReelVideoUrl(post: ReelPost): string {
  if (Array.isArray(post.media)) {
    const vid = post.media.find((m) => m?.type === "video" && m?.url);
    if (vid?.url) return vid.url;
  }
  return post.fileUrl;
}

export function readStoredIdSet(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(arr) ? arr.filter((v) => typeof v === "string") : [],
    );
  } catch {
    return new Set();
  }
}

export function persistIdSet(key: string, set: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage errors
  }
}
