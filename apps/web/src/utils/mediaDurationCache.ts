// Lightweight LRU cache for public video & Story durations (seconds).
// Stores ONLY non-PII url -> durationSec mappings in RAM + bounded localStorage
// so VideoPlayer and StoryModal display exact duration immediately on revisit / F5.

import { getCompatibleVideoUrl } from "@/utils/mediaUrl";

const STORAGE_KEY = "ig_media_duration_cache_v1";
const MAX_ENTRIES = 500;
const MAX_DURATION_SEC = 36000; // 10h safety ceiling

const ramCache = new Map<string, number>();
let hydrated = false;
let persistTimer: number | null = null;

function normalizeKey(url?: string | null): string {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  return getCompatibleVideoUrl(trimmed) || trimmed;
}

function isValidDuration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_DURATION_SEC
  );
}

function hydrateFromStorage(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return;
    for (const [k, v] of Object.entries(parsed)) {
      if (k && isValidDuration(v)) {
        ramCache.set(k, v);
      }
      if (ramCache.size >= MAX_ENTRIES) break;
    }
  } catch {
    // Ignore storage access / JSON errors
  }
}

function schedulePersist(): void {
  if (typeof window === "undefined" || persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      const obj: Record<string, number> = {};
      for (const [k, v] of ramCache.entries()) {
        obj[k] = Number(v.toFixed(2));
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }, 400);
}

export function getCachedMediaDuration(url?: string | null): number {
  hydrateFromStorage();
  const key = normalizeKey(url);
  if (!key) return 0;
  const val = ramCache.get(key);
  if (!isValidDuration(val)) return 0;
  // Refresh insertion order (LRU)
  ramCache.delete(key);
  ramCache.set(key, val);
  return val;
}

export function setCachedMediaDuration(
  url?: string | null,
  durationSec?: number | null
): void {
  hydrateFromStorage();
  const key = normalizeKey(url);
  if (!key || !isValidDuration(durationSec)) return;
  const rounded = Number(durationSec.toFixed(2));
  const prev = ramCache.get(key);
  if (prev !== undefined && Math.abs(prev - rounded) < 0.05) return;

  if (ramCache.has(key)) {
    ramCache.delete(key);
  } else if (ramCache.size >= MAX_ENTRIES) {
    const oldest = ramCache.keys().next().value;
    if (oldest !== undefined) ramCache.delete(oldest);
  }
  ramCache.set(key, rounded);
  schedulePersist();
}

export function primeMediaDurationsFromItems(
  items?: Array<{
    media?: string | Array<{ url?: string | null; duration?: number | null }> | null;
    mediaUrl?: string | null;
    fileUrl?: string | null;
    videoUrl?: string | null;
    videoDuration?: number | null;
    duration?: number | null;
    audio?: string | null;
    audioUrl?: string | null;
    audioDuration?: number | null;
  }> | null
): void {
  if (!Array.isArray(items) || items.length === 0) return;
  for (const item of items) {
    if (!item) continue;
    const directMedia = typeof item.media === "string" ? item.media : null;
    const vidUrl = item.mediaUrl || item.videoUrl || directMedia || item.fileUrl;
    const vidDur = item.videoDuration ?? item.duration;
    if (vidUrl && isValidDuration(vidDur)) {
      setCachedMediaDuration(vidUrl, vidDur);
    }
    if (Array.isArray(item.media)) {
      for (const m of item.media) {
        if (m?.url && isValidDuration(m.duration)) {
          setCachedMediaDuration(m.url, m.duration);
        }
      }
    }
    const audUrl = item.audioUrl || item.audio;
    if (audUrl && isValidDuration(item.audioDuration)) {
      setCachedMediaDuration(audUrl, item.audioDuration);
    }
  }
}
