// TikTok-style sliding-window media prefetcher for Reels, Stories, Home feed, and Profiles.
// - On Desktop & Android Chromium: warms the first ~1-1.5 MB HTTP Range into browser disk cache.
// - On iOS Safari / WebKit (where CoreMedia <video> ignores fetch() HTTP cache): pre-downloads
//   the next three Reels into a bounded in-memory Blob URL LRU so a fast swipe can start from RAM
//   instead of waiting for a fresh R2 request + decode.

import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { canPreloadNextVideo, isIOSWebKit, isVideoCorsHost } from "@/utils/iosVideoPool";

const MEDIA_CACHE_NAME = "ig-media-prefetch-v1";
const MAX_PREFETCHED_URL_SET = 180;
const MAX_CACHE_API_ENTRIES = 48;

const DEFAULT_HIGH_PRIORITY_BYTES = Math.round(1.5 * 1024 * 1024); // ~1.5 MB (~4-6s opening buffer)
const DEFAULT_NORMAL_BYTES = 1024 * 1024; // ~1 MB (~3-4s opening buffer)
const MOBILE_HIGH_PRIORITY_BYTES = 640 * 1024; // ~640 KB fast opening buffer on mobile Chromium
const MOBILE_NORMAL_BYTES = 384 * 1024; // ~384 KB
const AUDIO_PREFETCH_BYTES = 256 * 1024; // ~256 KB (~8-10s MP3)

// Strictly bounded in-memory Blob URL cache for iOS WebKit CoreMedia 0ms playback
const IOS_MAX_BLOB_ENTRIES = 4;
const IOS_MAX_BLOB_BYTES = 14 * 1024 * 1024; // most catalog Reels fit; larger files stream normally
const IOS_MAX_BLOB_TOTAL_BYTES = 28 * 1024 * 1024;
const IOS_PREFETCH_GRACE_MS = 320;
const IOS_REELS_PREFETCH_GRACE_MS = 0;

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
  blobMode: boolean;
};

const prefetchedImages = new Set<string>();
const prefetchedMedia = new Set<string>();
const activeTasks = new Map<string, AbortController>();
const pendingQueue: QueueTask[] = [];
let prefetchSuspensionCount = 0;
let runningCount = 0;

// iOS Blob URL LRU (compatibleHttpsUrl -> objectUrl)
const videoBlobCache = new Map<string, string>();
const videoBlobSizes = new Map<string, number>();
const pinnedVideoUrls = new Map<string, number>();
const skippedBlobUrls = new Set<string>();
const iosGraceTimers = new Map<string, number>();

function getMaxConcurrency(): number {
  if (typeof window === "undefined") return 1;
  // Two iOS downloads keep +1/+2 moving during a fast swipe; nearest task is
  // always dequeued first, and Data Saver still disables prefetch entirely.
  if (isIOSWebKit()) return 2;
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

function totalBlobBytes(): number {
  let total = 0;
  for (const bytes of videoBlobSizes.values()) total += bytes;
  return total;
}

function evictBlobCacheIfNeeded(): void {
  for (const [key, blobUrl] of videoBlobCache.entries()) {
    if (
      videoBlobCache.size <= IOS_MAX_BLOB_ENTRIES &&
      totalBlobBytes() <= IOS_MAX_BLOB_TOTAL_BYTES
    ) {
      break;
    }
    if ((pinnedVideoUrls.get(key) || 0) > 0) continue;
    videoBlobCache.delete(key);
    videoBlobSizes.delete(key);
    prefetchedMedia.delete(key);
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore revoke errors
    }
  }
}

function storeVideoBlobUrl(
  compatibleUrl: string,
  blobUrl: string,
  byteLength: number
): void {
  const existing = videoBlobCache.get(compatibleUrl);
  if (existing && existing !== blobUrl) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke errors
    }
  }
  videoBlobCache.delete(compatibleUrl);
  videoBlobCache.set(compatibleUrl, blobUrl);
  videoBlobSizes.set(compatibleUrl, byteLength);
  evictBlobCacheIfNeeded();
}

/**
 * Resolve a canonical video URL to an instant RAM Blob URL if pre-fetched (iOS WebKit),
 * falling back transparently to the original HTTPS URL when not cached.
 */
export function getPlayableVideoUrl(compatibleUrl: string): string {
  if (!compatibleUrl || skippedBlobUrls.has(compatibleUrl)) {
    return compatibleUrl;
  }
  const cached = videoBlobCache.get(compatibleUrl);
  if (!cached) return compatibleUrl;
  // Touch LRU order
  videoBlobCache.delete(compatibleUrl);
  videoBlobCache.set(compatibleUrl, cached);
  return cached;
}

/**
 * Pin a video URL while an active <video> element is using its Blob URL so LRU eviction never revokes it mid-play.
 */
export function pinPlayableVideoUrl(compatibleUrl: string): () => void {
  if (!compatibleUrl) return () => {};
  pinnedVideoUrls.set(compatibleUrl, (pinnedVideoUrls.get(compatibleUrl) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (pinnedVideoUrls.get(compatibleUrl) || 1) - 1;
    if (next <= 0) {
      pinnedVideoUrls.delete(compatibleUrl);
      evictBlobCacheIfNeeded();
    } else {
      pinnedVideoUrls.set(compatibleUrl, next);
    }
  };
}

/**
 * Invalidate a cached Blob URL if <video> fails to decode it, forcing clean HTTPS streaming fallback.
 */
export function invalidateVideoBlobUrl(compatibleUrl: string): void {
  if (!compatibleUrl) return;
  skippedBlobUrls.add(compatibleUrl);
  trimSet(skippedBlobUrls, MAX_PREFETCHED_URL_SET);
  const existing = videoBlobCache.get(compatibleUrl);
  if (existing) {
    videoBlobCache.delete(compatibleUrl);
    videoBlobSizes.delete(compatibleUrl);
    prefetchedMedia.delete(compatibleUrl);
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke errors
    }
  }
}

export function prefetchImage(url?: string | null): void {
  if (prefetchSuspensionCount > 0 || typeof window === "undefined" || !url) return;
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
  if (prefetchSuspensionCount > 0) return;
  const maxConc = getMaxConcurrency();
  while (runningCount < maxConc && pendingQueue.length > 0) {
    let idx = pendingQueue.findIndex((t) => t.priority === "high");
    if (idx === -1) idx = 0;
    const task = pendingQueue.splice(idx, 1)[0];
    if (!task || task.controller.signal.aborted) continue;
    if (prefetchSuspensionCount > 0) {
      pendingQueue.unshift(task);
      return;
    }
    if (task.blobMode) {
      if (videoBlobCache.has(task.url) || skippedBlobUrls.has(task.url)) continue;
    } else if (prefetchedMedia.has(task.url)) {
      continue;
    }

    runningCount += 1;
    activeTasks.set(task.id, task.controller);

    const headers: HeadersInit =
      !task.blobMode && task.bytes > 0
        ? { Range: `bytes=0-${task.bytes - 1}` }
        : {};

    fetch(task.url, {
      method: "GET",
      headers,
      mode: "cors",
      credentials: "omit",
      signal: task.controller.signal,
    })
      .then(async (res) => {
        if (!res.ok && res.status !== 206) return;

        if (task.blobMode) {
          // Guard iPhone RAM: skip files larger than the per-video ceiling before buffering body
          const clHeader = res.headers.get("Content-Length");
          const expectedBytes = clHeader ? Number(clHeader) : 0;
          if (expectedBytes > IOS_MAX_BLOB_BYTES) {
            skippedBlobUrls.add(task.url);
            trimSet(skippedBlobUrls, MAX_PREFETCHED_URL_SET);
            task.controller.abort();
            return;
          }
          const buf = await res.arrayBuffer();
          if (task.controller.signal.aborted) return;
          if (buf.byteLength === 0 || buf.byteLength > IOS_MAX_BLOB_BYTES) {
            skippedBlobUrls.add(task.url);
            trimSet(skippedBlobUrls, MAX_PREFETCHED_URL_SET);
            return;
          }
          // Explicit video/mp4 MIME type is required by iOS AVFoundation for Blob URLs
          const blob = new Blob([buf], { type: "video/mp4" });
          if (task.controller.signal.aborted) return;
          const blobUrl = URL.createObjectURL(blob);
          storeVideoBlobUrl(task.url, blobUrl, buf.byteLength);
          prefetchedMedia.add(task.url);
          trimSet(prefetchedMedia, MAX_PREFETCHED_URL_SET);
          return;
        }

        // Non-iOS: consume range so Chromium/Firefox commits bytes to HTTP disk cache
        await res.arrayBuffer();
        if (task.controller.signal.aborted) return;
        prefetchedMedia.add(task.url);
        trimSet(prefetchedMedia, MAX_PREFETCHED_URL_SET);
        void storeInCacheApi(task.url, res);
      })
      .catch(() => {
        // Ignore aborted or CORS-blocked prefetches cleanly
      })
      .finally(() => {
        if (activeTasks.get(task.id) === task.controller) activeTasks.delete(task.id);
        runningCount = Math.max(0, runningCount - 1);
        pumpQueue();
      });
  }
}

function enqueueMediaFetch(
  url: string,
  bytes: number,
  priority: "high" | "normal",
  group: string,
  blobMode: boolean
): void {
  if (typeof window === "undefined" || !url || isDataSaverEnabled()) return;
  if (url.startsWith("data:") || url.startsWith("blob:")) return;
  if (blobMode) {
    if (videoBlobCache.has(url) || skippedBlobUrls.has(url)) return;
  } else if (prefetchedMedia.has(url)) {
    return;
  }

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
    blobMode,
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

export function pumpMediaPrefetch(): void {
  pumpQueue();
}

export function suspendMediaPrefetch(): () => void {
  prefetchSuspensionCount += 1;
  if (prefetchSuspensionCount === 1) {
    for (const timer of iosGraceTimers.values()) {
      if (typeof window !== "undefined") window.clearTimeout(timer);
    }
    iosGraceTimers.clear();
    for (const [, controller] of activeTasks) {
      controller.abort();
    }
    activeTasks.clear();
    for (const task of pendingQueue) task.controller.abort();
    pendingQueue.length = 0;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    prefetchSuspensionCount = Math.max(0, prefetchSuspensionCount - 1);
    if (prefetchSuspensionCount === 0) pumpQueue();
  };
}

export function cancelGroupPrefetch(group: string): void {
  const timer = iosGraceTimers.get(group);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    iosGraceTimers.delete(group);
  }
  cancelGroupOutside(group, new Set());
}

function scheduleIosBlobPrefetch(
  group: string,
  urls: string[],
  graceMs = IOS_PREFETCH_GRACE_MS
): void {
  const prevTimer = iosGraceTimers.get(group);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
    iosGraceTimers.delete(group);
  }
  if (urls.length === 0) return;

  const timer = window.setTimeout(() => {
    iosGraceTimers.delete(group);
    urls.forEach((url, idx) => {
      enqueueMediaFetch(url, 0, idx === 0 ? "high" : "normal", group, true);
    });
  }, graceMs);
  iosGraceTimers.set(group, timer);
}

export function prefetchVideoChunk(
  rawUrl?: string | null,
  options: {
    bytes?: number;
    priority?: "high" | "normal";
    group?: string;
    posterUrl?: string | null;
  } = {}
): string | null {
  if (prefetchSuspensionCount > 0) return null;
  if (!rawUrl) return null;
  const poster = getVideoPosterUrl(rawUrl, options.posterUrl);
  if (poster) prefetchImage(poster);

  const compatible = getCompatibleVideoUrl(rawUrl);
  if (!compatible) return null;

  // CORS-mode fetch() cannot read hosts without ACAO. Configured ImageLyfe
  // R2 origins send ACAO, so their Range chunks can warm the browser cache.
  if (!isVideoCorsHost(compatible)) return compatible;

  const priority = options.priority ?? "normal";
  const group = options.group ?? "video";

  // On iOS Safari / WebKit, CoreMedia ignores HTTP Range fetch cache, so only pre-fetch
  // high-priority next-slide videos into our bounded RAM Blob LRU.
  if (isIOSWebKit()) {
    if (priority === "high") {
      enqueueMediaFetch(compatible, 0, "high", group, true);
    }
    return compatible;
  }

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
  enqueueMediaFetch(compatible, bytes, priority, group, false);
  return compatible;
}

export function prefetchAudioChunk(
  url?: string | null,
  group = "audio"
): string | null {
  if (prefetchSuspensionCount > 0) return null;
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (isIOSWebKit()) return trimmed;
  if (!isVideoCorsHost(trimmed)) return trimmed;
  enqueueMediaFetch(trimmed, AUDIO_PREFETCH_BYTES, "normal", group, false);
  return trimmed;
}

export interface PrefetchableReel {
  fileUrl?: string;
  posterUrl?: string | null;
  media?: { url?: string; type?: "image" | "video"; posterUrl?: string }[];
  author?: { profilePicture?: string };
  fallbackAudio?: { url?: string } | null;
}

// Reels prefetch keeps the next three slides warm. Active+1 alone cannot
// survive the roughly one-second swipe cadence in the user's iPhone recording:
// by the time +2 becomes +1, its download has not even started.
export function prefetchReelsWindow(
  reels: PrefetchableReel[],
  activeIndex: number,
  lookahead = 9
): void {
  if (prefetchSuspensionCount > 0) return;
  if (typeof window === "undefined" || !Array.isArray(reels) || reels.length === 0) {
    return;
  }

  const ios = isIOSWebKit();
  const effectiveLookahead = Math.min(Math.max(lookahead, 0), 3);

  const keepUrls = new Set<string>();
  const iosNextBlobUrls: string[] = [];
  const start = Math.max(0, activeIndex);
  // Fast swipes can outrun the video window. Only the smaller posters get a head start.
  const posterLookahead = isDataSaverEnabled() ? effectiveLookahead : effectiveLookahead * 2;
  const end = Math.min(reels.length - 1, activeIndex + posterLookahead);

  for (let i = start; i <= end; i++) {
    const reel = reels[i];
    if (!reel) continue;
    const videoMedia = Array.isArray(reel.media)
      ? reel.media.find((m) => m?.type === "video" && m?.url)
      : null;
    const rawVideo = videoMedia?.url || reel.fileUrl;
    const poster = getVideoPosterUrl(rawVideo, videoMedia?.posterUrl || reel.posterUrl);
    if (poster) prefetchImage(poster);

    const distance = i - activeIndex;
    if (distance > effectiveLookahead) continue;
    if (reel.author?.profilePicture) {
      prefetchImage(reel.author.profilePicture);
    }

    if (rawVideo) {
      const compatible = getCompatibleVideoUrl(rawVideo);
      if (compatible) keepUrls.add(compatible);

      if (distance > 0) {
        if (ios) {
          if (compatible && isVideoCorsHost(compatible)) {
            iosNextBlobUrls.push(compatible);
          }
        } else if (activeIndex < 0 || distance !== 1 || !canPreloadNextVideo()) {
          // Boot has no mounted player. In the viewer, the next clip loads natively.
          const priority = distance === 1 ? "high" : "normal";
          const bytes =
            distance === 1
              ? DEFAULT_HIGH_PRIORITY_BYTES
              : distance === 2
                ? DEFAULT_NORMAL_BYTES
                : MOBILE_NORMAL_BYTES;
          prefetchVideoChunk(rawVideo, { bytes, priority, group: "reels" });
        }
      }
    }

    if (reel.fallbackAudio?.url) {
      keepUrls.add(reel.fallbackAudio.url);
      if (i === activeIndex + 1) {
        prefetchAudioChunk(reel.fallbackAudio.url, "reels");
      }
    }
  }

  cancelGroupOutside("reels", keepUrls);
  if (ios) {
    scheduleIosBlobPrefetch(
      "reels",
      iosNextBlobUrls,
      IOS_REELS_PREFETCH_GRACE_MS
    );
  }
}

export interface PrefetchableStoryItem {
  mediaUrl?: string;
  media?: string;
  posterUrl?: string | null;
  mediaType?: string;
  audioUrl?: string;
  audio?: string;
}

// Prefetch upcoming story slides (images, posters, audio, and opening/RAM-blob video buffer)
export function prefetchStoryItems(
  items: PrefetchableStoryItem[],
  startIndex = 0,
  count = 8
): void {
  if (prefetchSuspensionCount > 0) return;
  if (typeof window === "undefined" || !Array.isArray(items) || items.length === 0) {
    return;
  }
  const ios = isIOSWebKit();
  const iosBlobUrls: string[] = [];
  const end = Math.min(items.length, startIndex + count);

  for (let i = Math.max(0, startIndex); i < end; i++) {
    const item = items[i];
    if (!item) continue;
    const mediaUrl = item.mediaUrl || item.media;
    const isVideo = Boolean(item.mediaType?.includes("video"));
    if (mediaUrl) {
      if (isVideo) {
        const distance = i - startIndex;
        if (ios || canPreloadNextVideo()) {
          const poster = getVideoPosterUrl(mediaUrl, item.posterUrl);
          if (poster) prefetchImage(poster);
          if (ios && distance <= 1) {
            const compatible = getCompatibleVideoUrl(mediaUrl);
            if (compatible) iosBlobUrls.push(compatible);
          }
        } else {
          prefetchVideoChunk(mediaUrl, {
            posterUrl: item.posterUrl,
            priority: distance <= 1 ? "high" : "normal",
            bytes:
              distance <= 1 ? DEFAULT_HIGH_PRIORITY_BYTES : DEFAULT_NORMAL_BYTES,
            group: "story",
          });
        }
      } else {
        prefetchImage(mediaUrl);
      }
    }
    const audioUrl = item.audioUrl || item.audio;
    if (audioUrl) {
      prefetchAudioChunk(audioUrl, "story");
    }
  }

  if (ios && iosBlobUrls.length > 0) {
    scheduleIosBlobPrefetch("story", iosBlobUrls.slice(0, 2));
  }
}

export interface PrefetchableHomePost {
  fileUrl?: string;
  posterUrl?: string | null;
  type?: "image" | "video";
  media?: { url?: string; type?: "image" | "video"; posterUrl?: string }[];
  author?: { profilePicture?: string };
}

// Prefetch upcoming Home feed posts: images/carousels + video posters + opening chunks for next videos
export function prefetchHomePostsWindow(
  posts: PrefetchableHomePost[],
  startIndex = 0,
  count = 8
): void {
  if (prefetchSuspensionCount > 0) return;
  if (typeof window === "undefined" || !Array.isArray(posts) || posts.length === 0) {
    return;
  }
  const ios = isIOSWebKit();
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
        ? [{ url: post.fileUrl, posterUrl: post.posterUrl || undefined, type: post.type || "image" }]
        : [];

    for (const item of mediaList.slice(0, 3)) {
      if (!item?.url) continue;
      if (item.type === "video") {
        const poster = getVideoPosterUrl(item.url, item.posterUrl);
        if (poster) prefetchImage(poster);
        if (!ios && videosQueued < 2 && !(mediaList.length === 1 && canPreloadNextVideo())) {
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
