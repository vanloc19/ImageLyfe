// TikTok-style sliding-window media prefetcher for Reels, Stories, Home feed, and Profiles.
// Warms the first ~5-10 seconds (2-3 MB HTTP Range) of upcoming videos, plus posters, images,
// avatars, and audio tracks with bounded concurrency and fast-scroll cancellation.

import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { isIOSWebKit } from "@/utils/iosVideoPool";

const MEDIA_CACHE_NAME = "ig-media-prefetch-v1";
const MAX_PREFETCHED_URL_SET = 180;
const MAX_CACHE_API_ENTRIES = 48;

const DEFAULT_HIGH_PRIORITY_BYTES = Math.round(1.5 * 1024 * 1024); // ~1.5 MB (~4-6s opening buffer)
const DEFAULT_NORMAL_BYTES = 1024 * 1024; // ~1 MB (~3-4s opening buffer)
const MOBILE_HIGH_PRIORITY_BYTES = 640 * 1024; // ~640 KB fast opening buffer on mobile Chromium
const MOBILE_NORMAL_BYTES = 384 * 1024; // ~384 KB
const AUDIO_PREFETCH_BYTES = 256 * 1024; // ~256 KB (~8-10s MP3)

function isMobileViewport(): boolean {
  return typeof window !== "undefined" && window.innerWidth <= 768;
}

type QueueTask = {
  id: string;
  url: string;
  bytes: number;
  priority: "high" | "normal";
  group: string;
  controller: AbortController;
};

const prefetchedImages = new Set<string>();
const prefetchedMedia = new Set<string>();
const activeTasks = new Map<string, AbortController>();
const pendingQueue: QueueTask[] = [];
let runningCount = 0;

function getMaxConcurrency(): number {
  if (typeof window === "undefined") return 1;
  return window.innerWidth <= 768 ? 1 : 2;
}

function isDataSaverEnabled(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (
    navigator as unknown as {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (!conn) return false;
  return Boolean(conn.saveData || conn.effectiveType === "slow-2g");
}

function trimSet(set: Set<string>, max: number): void {
  while (set.size > max) {
    const oldest = set.values().next().value;
    if (oldest === undefined) break;
    set.delete(oldest);
  }
}

export function prefetchImage(url?: string | null): void {
  if (typeof window === "undefined" || !url) return;
  const trimmed = url.trim();
  if (
    !trimmed ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    prefetchedImages.has(trimmed)
  ) {
    return;
  }
  prefetchedImages.add(trimmed);
  trimSet(prefetchedImages, MAX_PREFETCHED_URL_SET);

  const img = new window.Image();
  img.decoding = "async";
  img.src = trimmed;
}

async function storeInCacheApi(url: string, response: Response): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    // Only cache standard full/200 responses in Cache API (206 partial responses cannot be put into Cache API in all browsers)
    if (response.status !== 200) return;
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const keys = await cache.keys();
    if (keys.length >= MAX_CACHE_API_ENTRIES) {
      await cache.delete(keys[0]);
    }
    await cache.put(url, response.clone());
  } catch {
    // Ignore Cache API quota/opacity restrictions; browser HTTP cache still holds the range
  }
}

function pumpQueue(): void {
  const maxConc = getMaxConcurrency();
  while (runningCount < maxConc && pendingQueue.length > 0) {
    // Prefer high-priority tasks first
    let idx = pendingQueue.findIndex((t) => t.priority === "high");
    if (idx === -1) idx = 0;
    const task = pendingQueue.splice(idx, 1)[0];
    if (!task || task.controller.signal.aborted) continue;
    if (prefetchedMedia.has(task.url)) continue;

    runningCount += 1;
    activeTasks.set(task.id, task.controller);

    const headers: HeadersInit =
      task.bytes > 0 ? { Range: `bytes=0-${task.bytes - 1}` } : {};

    fetch(task.url, {
      method: "GET",
      headers,
      mode: "cors",
      credentials: "omit",
      signal: task.controller.signal,
    })
      .then(async (res) => {
        if (!res.ok && res.status !== 206) return;
        // Consume body stream so Chromium/WebKit commits the range into HTTP disk cache
        await res.arrayBuffer();
        prefetchedMedia.add(task.url);
        trimSet(prefetchedMedia, MAX_PREFETCHED_URL_SET);
        void storeInCacheApi(task.url, res);
      })
      .catch(() => {
        // Ignore aborted or CORS-blocked range prefetches cleanly
      })
      .finally(() => {
        activeTasks.delete(task.id);
        runningCount = Math.max(0, runningCount - 1);
        pumpQueue();
      });
  }
}

function enqueueMediaRange(
  url: string,
  bytes: number,
  priority: "high" | "normal",
  group: string
): void {
  if (typeof window === "undefined" || !url || isDataSaverEnabled()) return;
  if (url.startsWith("data:") || url.startsWith("blob:")) return;
  if (prefetchedMedia.has(url)) return;

  const taskId = `${group}:${url}`;
  if (activeTasks.has(taskId)) return;
  const existingIdx = pendingQueue.findIndex((t) => t.id === taskId);
  if (existingIdx !== -1) {
    if (priority === "high") {
      pendingQueue[existingIdx].priority = "high";
      pendingQueue[existingIdx].bytes = Math.max(
        pendingQueue[existingIdx].bytes,
        bytes
      );
    }
    return;
  }

  pendingQueue.push({
    id: taskId,
    url,
    bytes,
    priority,
    group,
    controller: new AbortController(),
  });
  pumpQueue();
}

function cancelGroupOutside(group: string, keepUrls: Set<string>): void {
  for (let i = pendingQueue.length - 1; i >= 0; i--) {
    const task = pendingQueue[i];
    if (task.group === group && !keepUrls.has(task.url)) {
      task.controller.abort();
      pendingQueue.splice(i, 1);
    }
  }
  for (const [id, ctrl] of activeTasks.entries()) {
    if (id.startsWith(`${group}:`)) {
      const url = id.slice(group.length + 1);
      if (!keepUrls.has(url)) {
        ctrl.abort();
        activeTasks.delete(id);
      }
    }
  }
}

export function prefetchVideoChunk(
  rawUrl?: string | null,
  options: {
    bytes?: number;
    priority?: "high" | "normal";
    group?: string;
  } = {}
): string | null {
  if (!rawUrl) return null;
  const poster = getVideoPosterUrl(rawUrl);
  if (poster) prefetchImage(poster);

  const compatible = getCompatibleVideoUrl(rawUrl);
  if (!compatible) return null;

  // On iOS Safari / WebKit, CoreMedia (<video>) does not share cache with fetch() Range responses,
  // so background fetch() chunks only steal cellular/Wi-Fi bandwidth from the active <video>.
  // Rely on real <video preload="auto"> on the immediate next slide instead.
  if (isIOSWebKit()) {
    return compatible;
  }

  const priority = options.priority ?? "normal";
  const mobile = isMobileViewport();
  const fallbackBytes = mobile
    ? priority === "high"
      ? MOBILE_HIGH_PRIORITY_BYTES
      : MOBILE_NORMAL_BYTES
    : priority === "high"
    ? DEFAULT_HIGH_PRIORITY_BYTES
    : DEFAULT_NORMAL_BYTES;
  const bytes = mobile
    ? Math.min(options.bytes ?? fallbackBytes, fallbackBytes)
    : options.bytes ?? fallbackBytes;
  enqueueMediaRange(compatible, bytes, priority, options.group ?? "video");
  return compatible;
}

export function prefetchAudioChunk(
  url?: string | null,
  group = "audio"
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  // On iOS Safari/WebKit, CoreMedia (<audio>) does not share cache with fetch() Range responses,
  // so avoid wasting mobile bandwidth on fetch() audio chunks (StoryModal's preload <audio> handles it).
  if (isIOSWebKit()) return trimmed;
  enqueueMediaRange(trimmed, AUDIO_PREFETCH_BYTES, "normal", group);
  return trimmed;
}

export interface PrefetchableReel {
  fileUrl?: string;
  media?: { url?: string; type?: "image" | "video" }[];
  author?: { profilePicture?: string };
  fallbackAudio?: { url?: string } | null;
}

// TikTok-style Reels sliding window: preloads the next 8-10 videos (~5-10s opening chunk each)
// plus posters, avatars, and fallback music, cancelling stale downloads when swiping fast.
export function prefetchReelsWindow(
  reels: PrefetchableReel[],
  activeIndex: number,
  lookahead = 9
): void {
  if (typeof window === "undefined" || !Array.isArray(reels) || reels.length === 0) {
    return;
  }

  // On mobile/iOS, cap image/poster lookahead to avoid flooding HTTP/2 streams while active video buffers
  const effectiveLookahead =
    isIOSWebKit() || isMobileViewport() ? Math.min(lookahead, 3) : lookahead;

  const keepUrls = new Set<string>();
  const start = Math.max(0, activeIndex);
  const end = Math.min(reels.length - 1, activeIndex + effectiveLookahead);

  for (let i = start; i <= end; i++) {
    const reel = reels[i];
    if (!reel) continue;
    const videoMedia = Array.isArray(reel.media)
      ? reel.media.find((m) => m?.type === "video" && m?.url)
      : null;
    const rawVideo = videoMedia?.url || reel.fileUrl;

    if (reel.author?.profilePicture) {
      prefetchImage(reel.author.profilePicture);
    }

    if (rawVideo) {
      const compatible = getCompatibleVideoUrl(rawVideo);
      if (compatible) keepUrls.add(compatible);

      // Warm video opening chunks directly from CDN for +1..+4 (posters/avatars warmed for all +1..lookahead)
      if (i > activeIndex) {
        const distance = i - activeIndex;
        if (distance <= 4) {
          const priority = distance <= 2 ? "high" : "normal";
          const bytes =
            distance <= 2 ? DEFAULT_HIGH_PRIORITY_BYTES : DEFAULT_NORMAL_BYTES;
          prefetchVideoChunk(rawVideo, { bytes, priority, group: "reels" });
        } else {
          const poster = getVideoPosterUrl(rawVideo);
          if (poster) prefetchImage(poster);
        }
      } else {
        const poster = getVideoPosterUrl(rawVideo);
        if (poster) prefetchImage(poster);
      }
    }

    if (reel.fallbackAudio?.url) {
      keepUrls.add(reel.fallbackAudio.url);
      if (i > activeIndex && i <= activeIndex + 5) {
        prefetchAudioChunk(reel.fallbackAudio.url, "reels");
      }
    }
  }

  cancelGroupOutside("reels", keepUrls);
}

export interface PrefetchableStoryItem {
  mediaUrl?: string;
  media?: string;
  mediaType?: string;
  audioUrl?: string;
  audio?: string;
}

// Prefetch upcoming story slides (images, opening ~5-8s video buffer, attached music audio)
export function prefetchStoryItems(
  items: PrefetchableStoryItem[],
  startIndex = 0,
  count = 8
): void {
  if (typeof window === "undefined" || !Array.isArray(items) || items.length === 0) {
    return;
  }
  const end = Math.min(items.length, startIndex + count);
  for (let i = Math.max(0, startIndex); i < end; i++) {
    const item = items[i];
    if (!item) continue;
    const mediaUrl = item.mediaUrl || item.media;
    const isVideo = Boolean(item.mediaType?.includes("video"));
    if (mediaUrl) {
      if (isVideo) {
        const distance = i - startIndex;
        prefetchVideoChunk(mediaUrl, {
          priority: distance <= 1 ? "high" : "normal",
          bytes:
            distance <= 1 ? DEFAULT_HIGH_PRIORITY_BYTES : DEFAULT_NORMAL_BYTES,
          group: "story",
        });
      } else {
        prefetchImage(mediaUrl);
      }
    }
    const audioUrl = item.audioUrl || item.audio;
    if (audioUrl) {
      prefetchAudioChunk(audioUrl, "story");
    }
  }
}

export interface PrefetchableHomePost {
  fileUrl?: string;
  type?: "image" | "video";
  media?: { url?: string; type?: "image" | "video" }[];
  author?: { profilePicture?: string };
}

// Prefetch upcoming Home feed posts: images/carousels + video posters + opening chunks for next 5 videos
export function prefetchHomePostsWindow(
  posts: PrefetchableHomePost[],
  startIndex = 0,
  count = 8
): void {
  if (typeof window === "undefined" || !Array.isArray(posts) || posts.length === 0) {
    return;
  }
  const end = Math.min(posts.length, startIndex + count);
  let videosQueued = 0;

  for (let i = Math.max(0, startIndex); i < end; i++) {
    const post = posts[i];
    if (!post) continue;
    if (post.author?.profilePicture) {
      prefetchImage(post.author.profilePicture);
    }

    const mediaList =
      Array.isArray(post.media) && post.media.length > 0
        ? post.media
        : post.fileUrl
        ? [{ url: post.fileUrl, type: post.type || "image" }]
        : [];

    for (const item of mediaList.slice(0, 3)) {
      if (!item?.url) continue;
      if (item.type === "video") {
        const poster = getVideoPosterUrl(item.url);
        if (poster) prefetchImage(poster);
        if (videosQueued < 2) {
          videosQueued += 1;
          prefetchVideoChunk(item.url, {
            priority: videosQueued === 1 ? "high" : "normal",
            bytes: DEFAULT_NORMAL_BYTES,
            group: "home",
          });
        }
      } else {
        prefetchImage(item.url);
      }
    }
  }
}
