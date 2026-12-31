// Unified Profile & App-Boot prefetcher for near-0ms navigation across Profile, Reels, and Stories.

import { getUser } from "@/services/UserService";
import { getUserPosts, getReels } from "@/services/PostService";
import { getUserHighlights, type Highlight } from "@/services/HighlightService";
import type { GetUserResponse, User } from "@/types/User";
import {
  getSessionUserId,
  getSessionUsername,
} from "@/utils/authSession";
import {
  dedupeRequest,
  getSessionFeedSeed,
  readSWR,
  writeSWR,
} from "@/utils/fastCache";
import {
  prefetchImage,
  prefetchReelsWindow,
  type PrefetchableReel,
} from "@/utils/mediaPrefetch";
import { getOptimizedImageUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { warmExplore } from "@/utils/exploreWarm";

export const PROFILE_TTL_MS = 300_000;
export const PROFILE_POSTS_TTL_MS = 300_000;
export const PROFILE_HIGHLIGHTS_TTL_MS = 300_000;

export function getProfileCacheKey(identifier: string): string {
  return `profile:${identifier.trim().toLowerCase()}`;
}

export function getProfilePostsCacheKey(identifier: string): string {
  return `profilePosts:${identifier.trim().toLowerCase()}`;
}

export function getProfileHighlightsCacheKey(identifier: string): string {
  return `profileHighlights:${identifier.trim().toLowerCase()}`;
}

export function writeProfileToCache(
  user: GetUserResponse["user"],
  rawIdentifier?: string
): void {
  if (!user) return;
  const keys = new Set<string>();
  if (rawIdentifier) keys.add(rawIdentifier);
  if (user.username) keys.add(user.username);
  if (user._id) keys.add(user._id);
  if (user.id) keys.add(user.id);

  keys.forEach((k) => {
    writeSWR(getProfileCacheKey(k), user, { persist: true });
  });
}

export function readProfileFromCache(
  identifier: string
): { data: GetUserResponse["user"]; isFresh: boolean } | null {
  if (!identifier) return null;
  const hit = readSWR<GetUserResponse["user"]>(
    getProfileCacheKey(identifier),
    PROFILE_TTL_MS
  );
  return hit ? { data: hit.data, isFresh: hit.isFresh } : null;
}

export async function fetchAndCacheProfile(
  identifier: string
): Promise<GetUserResponse["user"] | null> {
  const norm = identifier.trim();
  if (!norm) return null;

  return dedupeRequest(`req:profile:${norm.toLowerCase()}`, async () => {
    const res = await getUser(norm);
    if (res?.user) {
      writeProfileToCache(res.user, norm);
      if (res.user.profilePicture) {
        prefetchImage(getOptimizedImageUrl(res.user.profilePicture, 320, 'avatar'));
      }
      return res.user;
    }
    return null;
  });
}

export async function fetchAndCacheProfilePosts<T = unknown>(params: {
  userId?: string;
  username?: string;
}): Promise<T[]> {
  const primaryKey = params.username || params.userId || "";
  if (!primaryKey) return [];

  return dedupeRequest(`req:profilePosts:${primaryKey.toLowerCase()}`, async () => {
    const data = await getUserPosts(params);
    const list: T[] = Array.isArray(data) ? data : [];

    const keys = [params.username, params.userId].filter(Boolean) as string[];
    keys.forEach((k) => {
      writeSWR(getProfilePostsCacheKey(k), list, { persist: true });
    });

    // Warm top 6 profile grid thumbnails immediately
    list.slice(0, 6).forEach((item) => {
      const p = item as {
        fileUrl?: string;
        type?: string;
        media?: { url?: string; type?: string; posterUrl?: string }[];
      };
      const firstMedia =
        Array.isArray(p?.media) && p.media.length > 0 ? p.media[0] : null;
      const url = firstMedia?.url || p?.fileUrl;
      const isVideo =
        firstMedia?.type === "video" ||
        (!firstMedia && p?.type === "video");
      if (!url) return;
      if (isVideo) {
        const poster = getVideoPosterUrl(url, firstMedia?.posterUrl);
        if (poster) prefetchImage(poster);
      } else {
        prefetchImage(getOptimizedImageUrl(url, undefined, 'thumb'));
      }
    });

    return list;
  });
}

export async function fetchAndCacheHighlights(
  identifier: string
): Promise<Highlight[]> {
  const norm = identifier.trim();
  if (!norm) return [];

  return dedupeRequest(`req:profileHighlights:${norm.toLowerCase()}`, async () => {
    const list = await getUserHighlights(norm);
    writeSWR(getProfileHighlightsCacheKey(norm), list, { persist: true });
    list.slice(0, 6).forEach((h) => {
      if (h?.coverUrl) prefetchImage(getOptimizedImageUrl(h.coverUrl, 176, 'thumb'));
    });
    return list;
  });
}

// Prefetch a complete profile bundle (user info + posts grid + highlights + thumbnails)
// Triggered on hover/touch of avatars/usernames and on app boot for current user.
const recentPrefetchAt = new Map<string, number>();

export function prefetchProfileBundle(identifier?: string | null): void {
  if (typeof window === "undefined" || !identifier) return;
  const norm = identifier.trim();
  if (!norm) return;

  const key = norm.toLowerCase();
  const now = Date.now();
  const last = recentPrefetchAt.get(key) || 0;
  if (now - last < 25_000) return;
  recentPrefetchAt.set(key, now);

  const cachedUser = readProfileFromCache(norm);
  const userPromise =
    cachedUser && cachedUser.isFresh
      ? Promise.resolve(cachedUser.data)
      : fetchAndCacheProfile(norm).catch(() => null);

  const cachedPosts = readSWR(getProfilePostsCacheKey(norm), PROFILE_POSTS_TTL_MS);
  if (!cachedPosts || !cachedPosts.isFresh) {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(norm);
    void fetchAndCacheProfilePosts(
      isObjectId ? { userId: norm } : { username: norm }
    ).catch(() => {});
  }

  const cachedHighlights = readSWR(
    getProfileHighlightsCacheKey(norm),
    PROFILE_HIGHLIGHTS_TTL_MS
  );
  if (!cachedHighlights || !cachedHighlights.isFresh) {
    void fetchAndCacheHighlights(norm).catch(() => {});
  }

  void userPromise;
}

// Idle background boot warmup for EVERY user (including brand-new accounts):
// warms own profile + Reels page 1 (with first 4 videos' opening chunks & posters).
let bootWarmedScope = "";

export function scheduleAppBootWarmup(currentUser?: Partial<User> | null): void {
  if (typeof window === "undefined") return;
  const identifier =
    currentUser?.username ||
    currentUser?._id ||
    getSessionUsername() ||
    getSessionUserId() ||
    "";
  const scope = identifier || "guest";
  if (bootWarmedScope === scope) return;
  bootWarmedScope = scope;

  const runWarmup = () => {
    if (identifier) {
      prefetchProfileBundle(identifier);
      if (window.innerWidth <= 768) void warmExplore().catch(() => {});
    }

    // Warm Reels page 1 into SWR cache + preload first 4 Reels opening chunks so tapping Reels is instant
    const seed = getSessionFeedSeed("reels");
    const reelsCacheKey = `reels:page1:${seed}`;
    const cachedReels = readSWR<{ reels: PrefetchableReel[]; hasMore: boolean }>(
      reelsCacheKey,
      180_000
    );
    if (!cachedReels) {
      void dedupeRequest(`req:${reelsCacheKey}`, () => getReels(1, 14, seed))
        .then((res) => {
          const list: PrefetchableReel[] = Array.isArray(res?.reels)
            ? res.reels
            : Array.isArray(res?.posts)
            ? res.posts
            : [];
          if (list.length > 0) {
            writeSWR(
              reelsCacheKey,
              { reels: list, hasMore: Boolean(res?.hasMore) },
              { persist: false }
            );
            writeSWR(
              "reels:latest",
              { reels: list.slice(0, 14), hasMore: Boolean(res?.hasMore) },
              { persist: true }
            );
            // Warm first 4 Reels (posters + ~2-3 MB video chunks) gently in background
            prefetchReelsWindow(list, -1, 4);
          }
        })
        .catch(() => {});
    }
  };

  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === "function") {
    w.requestIdleCallback(runWarmup, { timeout: 1400 });
  } else {
    window.setTimeout(runWarmup, 700);
  }
}
