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

// Use the majority-visible slide, not the virtualizer's first partially visible row.
export function getReelSnapTarget(top: number, height: number, count: number, active: number) {
  if (height <= 0 || !count) return null;
  const index = Math.max(0, Math.min(count - 1, Math.round(top / height)));
  return index === active ? null : index;
}

// A prediction alone can point several slides ahead during a fling.
export function getReelAudioTarget(
  top: number, height: number, count: number, active: number, predicted: number | null,
) {
  if (predicted === null || Math.abs(top - predicted * height) >= height / 2) return null;
  return getReelSnapTarget(top, height, count, active) === predicted ? predicted : null;
}

// Without SnapEvent, trust only a single step from rest on our snap-stop: always list.
export function getReleasedReelTarget(
  start: number, top: number, dy: number, height: number, count: number, active: number,
) {
  if (height <= 0 || Math.abs(start - active * height) > 1 || !dy) return null;
  const direction = Math.sign(dy);
  const distance = direction * (top - active * height);
  if (distance <= height / 2 || distance > height) return null;
  return getReelAudioTarget(top, height, count, active, active + direction);
}

export function getAlignedReelSnapTarget(top: number, previousTop: number, height: number, count: number, active: number) {
  if (top !== previousTop) return null;
  const target = getReelSnapTarget(top, height, count, active);
  return target !== null && Math.abs(top - target * height) <= 1 ? target : null;
}

export function getReelVideoMedia(post: ReelPost) {
  return Array.isArray(post.media)
    ? post.media.find((m) => m?.type === "video" && m?.url)
    : undefined;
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
