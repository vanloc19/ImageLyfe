// Native players prepare the next clip; fetch only opening ranges for distant media.
import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { canPreloadNextVideo, isMobileVideoEnvironment, isVideoCorsHost } from "@/utils/iosVideoPool";

const MAX_PREFETCHED_URL_SET = 180;

const DEFAULT_HIGH_PRIORITY_BYTES = Math.round(1.5 * 1024 * 1024);
const DEFAULT_NORMAL_BYTES = 1024 * 1024;
const MOBILE_HIGH_PRIORITY_BYTES = 640 * 1024;
const MOBILE_NORMAL_BYTES = 384 * 1024;
const AUDIO_PREFETCH_BYTES = 256 * 1024;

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
let prefetchSuspensionCount = 0;
let runningCount = 0;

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

function pumpQueue(): void {
  if (prefetchSuspensionCount > 0) return;
  const maxConc = isMobileVideoEnvironment() ? 1 : 2;
  while (runningCount < maxConc && pendingQueue.length > 0) {
    let idx = pendingQueue.findIndex((t) => t.priority === "high");
    if (idx === -1) idx = 0;
    const task = pendingQueue.splice(idx, 1)[0];
    if (!task || task.controller.signal.aborted || prefetchedMedia.has(task.url)) continue;

    runningCount += 1;
    activeTasks.set(task.id, task.controller);

    fetch(task.url, {
      method: "GET",
      headers: { Range: `bytes=0-${task.bytes - 1}` },
      mode: "cors",
      credentials: "omit",
      signal: task.controller.signal,
    })
      .then(async (res) => {
        // Do not buffer the full file if the origin ignores the Range header.
        if (res.status !== 206) {
          await res.body?.cancel();
          return;
        }
        await res.arrayBuffer();
        if (task.controller.signal.aborted) return;
        prefetchedMedia.add(task.url);
        trimSet(prefetchedMedia, MAX_PREFETCHED_URL_SET);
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
  group: string
): void {
  if (typeof window === "undefined" || !url || isDataSaverEnabled()) return;
  if (url.startsWith("data:") || url.startsWith("blob:") || prefetchedMedia.has(url)) return;
  if (!Number.isSafeInteger(bytes) || bytes <= 0) return;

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

export function pumpMediaPrefetch(): void {
  pumpQueue();
}

export function suspendMediaPrefetch(): () => void {
  prefetchSuspensionCount += 1;
  if (prefetchSuspensionCount === 1) {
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
  cancelGroupOutside(group, new Set());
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
  if (!isVideoCorsHost(compatible)) return compatible;

  const priority = options.priority ?? "normal";
  const group = options.group ?? "video";
  const mobile = isMobileVideoEnvironment();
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
  enqueueMediaFetch(compatible, bytes, priority, group);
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
  if (!isVideoCorsHost(trimmed)) return trimmed;
  enqueueMediaFetch(trimmed, AUDIO_PREFETCH_BYTES, "normal", group);
  return trimmed;
}

export interface PrefetchableReel {
  fileUrl?: string;
  posterUrl?: string | null;
  media?: { url?: string; type?: "image" | "video"; posterUrl?: string }[];
  author?: { profilePicture?: string };
  fallbackAudio?: { url?: string } | null;
}

export function prefetchReelsWindow(
  reels: PrefetchableReel[],
  activeIndex: number,
  lookahead = 9
): void {
  if (prefetchSuspensionCount > 0) return;
  if (typeof window === "undefined" || !Array.isArray(reels) || reels.length === 0) {
    return;
  }

  const effectiveLookahead = Math.min(Math.max(lookahead, 0), 3);
  const keepUrls = new Set<string>();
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

      // Boot has no mounted player. In the viewer, the next clip loads natively.
      if (distance > 0 && (activeIndex < 0 || distance !== 1 || !canPreloadNextVideo())) {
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

    if (reel.fallbackAudio?.url) {
      keepUrls.add(reel.fallbackAudio.url);
      if (i === activeIndex + 1) {
        prefetchAudioChunk(reel.fallbackAudio.url, "reels");
      }
    }
  }

  cancelGroupOutside("reels", keepUrls);
}

export interface PrefetchableStoryItem {
  mediaUrl?: string;
  media?: string;
  posterUrl?: string | null;
  mediaType?: string;
  audioUrl?: string;
  audio?: string;
}

export function prefetchStoryItems(
  items: PrefetchableStoryItem[],
  startIndex = 0,
  count = 8
): void {
  if (prefetchSuspensionCount > 0) return;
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
        if (canPreloadNextVideo()) {
          const poster = getVideoPosterUrl(mediaUrl, item.posterUrl);
          if (poster) prefetchImage(poster);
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
        if (videosQueued < 2 && !(mediaList.length === 1 && canPreloadNextVideo())) {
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
