// In-memory Stale-While-Revalidate cache + in-flight request deduplication + per-visit random feed seeds.
// Strictly RAM-only (no PII/feed data persisted to localStorage) for clean DevTools & zero XSS data exposure.

import { getSessionUserId, getSessionUsername } from "@/utils/authSession";

const MAX_RAM_ENTRIES = 250;

type CacheRecord<T> = {
  data: T;
  updatedAt: number;
};

const ramCache = new Map<string, CacheRecord<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();
const sessionSeeds = new Map<string, number>();

function getUserScope(): string {
  if (typeof window === "undefined") return "ssr";
  return getSessionUserId() || getSessionUsername() || "guest";
}

function buildScopedKey(key: string): string {
  return `${getUserScope()}::${key}`;
}

function pruneRamIfNeeded(): void {
  while (ramCache.size >= MAX_RAM_ENTRIES) {
    const oldest = ramCache.keys().next().value;
    if (oldest === undefined) break;
    ramCache.delete(oldest);
  }
}

export function readSWR<T>(
  key: string,
  maxAgeMs = 120_000
): { data: T; isFresh: boolean; updatedAt: number } | null {
  const scopedKey = buildScopedKey(key);
  const fromRam = ramCache.get(scopedKey) as CacheRecord<T> | undefined;
  if (!fromRam) return null;
  return {
    data: fromRam.data,
    isFresh: Date.now() - fromRam.updatedAt <= maxAgeMs,
    updatedAt: fromRam.updatedAt,
  };
}

export function writeSWR<T>(
  key: string,
  data: T,
  options?: { persist?: boolean; maxBytes?: number }
): void {
  void options;
  const scopedKey = buildScopedKey(key);
  pruneRamIfNeeded();
  ramCache.set(scopedKey, {
    data,
    updatedAt: Date.now(),
  });
}

export function invalidateSWR(prefix: string): void {
  const scopePrefix = `${getUserScope()}::${prefix}`;
  for (const k of Array.from(ramCache.keys())) {
    if (k.startsWith(scopePrefix)) {
      ramCache.delete(k);
    }
  }
}

export function clearAllSWR(): void {
  ramCache.clear();
  inflightRequests.clear();
  sessionSeeds.clear();
}

export function dedupeRequest<T>(
  key: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const scopedKey = buildScopedKey(key);
  const existing = inflightRequests.get(scopedKey) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    if (inflightRequests.get(scopedKey) === promise) {
      inflightRequests.delete(scopedKey);
    }
  });
  inflightRequests.set(scopedKey, promise);
  return promise;
}

export type FeedSeedChannel = "home" | "reels" | "explore" | "story";

function createFreshSeed(): number {
  return (
    (((Date.now() & 0xffff) << 16) ^
      Math.floor(Math.random() * 0xffffffff)) >>>
      0 || 1
  );
}

// Per-page-load seed: F5 generates a fresh seed so Story & Home feed update on reload,
// while SPA navigation and pagination within the same load reuse the same seed & cached payloads.
export function getSessionFeedSeed(channel: FeedSeedChannel): number {
  const existing = sessionSeeds.get(channel);
  if (existing) return existing;
  const fresh = createFreshSeed();
  sessionSeeds.set(channel, fresh);
  return fresh;
}

export function resetSessionFeedSeed(channel: FeedSeedChannel): number {
  const prev = sessionSeeds.get(channel);
  sessionSeeds.delete(channel);
  let next = createFreshSeed();
  if (prev !== undefined && next === prev) {
    next = ((prev ^ 0x9e3779b9) + 1) >>> 0 || 1;
  }
  sessionSeeds.set(channel, next);
  return next;
}
