// Lightweight bounded in-memory TTL cache + deterministic seeded shuffle for feed/Reels/profile endpoints.
// Keeps read latency minimal on Render/Atlas while invalidating cleanly on user mutations.

const MAX_CACHE_ENTRIES = 800;
const store = new Map();

export function getCache(key) {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
}

export function setCache(key, value, ttlMs = 30_000) {
  if (store.size >= MAX_CACHE_ENTRIES) {
    // Evict oldest entry (Map preserves insertion order)
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) {
      store.delete(oldestKey);
    }
  }
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
  return value;
}

export function deleteCache(key) {
  store.delete(key);
}

export function invalidateCacheByPrefix(prefix) {
  if (!prefix) return;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export function invalidateFeedCaches() {
  invalidateCacheByPrefix("home:");
  invalidateCacheByPrefix("reels:");
  invalidateCacheByPrefix("explore:");
  invalidateCacheByPrefix("posts:");
}

export function invalidateStoryCaches() {
  invalidateCacheByPrefix("story:");
  invalidateCacheByPrefix("home:");
  invalidateCacheByPrefix("user:");
}

export function invalidateUserCaches(identifier) {
  if (identifier) {
    const norm = String(identifier).trim().toLowerCase();
    for (const key of store.keys()) {
      if (key.startsWith("user:") && key.toLowerCase().includes(norm)) {
        store.delete(key);
      }
    }
  } else {
    invalidateCacheByPrefix("user:");
  }
}

export function parseFeedSeed(rawSeed) {
  if (rawSeed === undefined || rawSeed === null || rawSeed === "") return 0;
  const parsed = Number.parseInt(String(rawSeed), 10);
  if (Number.isNaN(parsed) || parsed === 0) return 0;
  return parsed >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pure deterministic Fisher-Yates shuffle: identical order across pages for a given seed,
// fresh random order on each visit/refresh when client supplies a new seed.
export function seededShuffle(items, seed) {
  if (!Array.isArray(items) || items.length <= 1 || !seed) {
    return Array.isArray(items) ? [...items] : [];
  }
  const out = [...items];
  const rand = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
