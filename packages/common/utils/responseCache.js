// Lightweight bounded in-memory TTL cache + deterministic seeded shuffle for feed/Reels/profile endpoints.
// Keeps read latency minimal on Render/Atlas while invalidating cleanly on user mutations.

const MAX_CACHE_ENTRIES = 800;
const store = new Map();
const inflight = new Map();
let cacheGeneration = 0;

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
    staleUntil: Date.now() + ttlMs * 5,
  });
  return value;
}

export function deleteCache(key) {
  store.delete(key);
}

// Stale-while-revalidate with request coalescing: after the fresh TTL, serve
// the stale value instantly and refresh once in the background instead of
// making the first request after expiry pay the full DB + generation cost.
export async function getOrSetCache(key, ttlMs, loader) {
  const entry = store.get(key);
  const now = Date.now();
  if (entry && entry.expiresAt > now) return entry.value;
  const generation = cacheGeneration;
  const refresh = () => {
    if (!inflight.has(key)) {
      const promise = Promise.resolve()
        .then(loader)
        .then((value) => {
          if (generation === cacheGeneration) setCache(key, value, ttlMs);
          return value;
        })
        .finally(() => {
          if (inflight.get(key) === promise) inflight.delete(key);
        });
      inflight.set(key, promise);
    }
    return inflight.get(key);
  };
  if (entry && entry.staleUntil > now) {
    void refresh().catch(() => {});
    return entry.value;
  }
  return refresh();
}

export function invalidateCacheByPrefix(prefix) {
  if (!prefix) return;
  cacheGeneration += 1;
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
  invalidateCacheByPrefix("suggest:");
  invalidateCacheByPrefix("sitemap:");
}

export function invalidateStoryCaches() {
  invalidateCacheByPrefix("story:");
  invalidateCacheByPrefix("home:");
  invalidateCacheByPrefix("user:");
}

export function invalidateNotificationCaches(userId) {
  if (userId) {
    invalidateCacheByPrefix(`notif:${String(userId)}:`);
  } else {
    invalidateCacheByPrefix("notif:");
  }
}

function hashPayloadForEtag(json) {
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < json.length; i++) {
    const ch = json.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ ch, 2246822507) >>> 0;
  }
  return `W/"${json.length.toString(36)}-${h1.toString(16)}${h2.toString(16)}"`;
}

// Send cached JSON with a deterministic weak ETag; when the client already holds
// the same version, respond 304 Not Modified with zero body bytes.
export function sendJsonWithEtag(req, res, payload, maxAgeSec = 0) {
  const json = JSON.stringify(payload);
  const etag = hashPayloadForEtag(json);
  res.setHeader("ETag", etag);
  res.setHeader(
    "Cache-Control",
    maxAgeSec > 0
      ? `private, max-age=${maxAgeSec}, stale-while-revalidate=60`
      : "private, no-cache"
  );
  if (req?.headers?.["if-none-match"] === etag) {
    return res.status(304).end();
  }
  return res.status(200).type("application/json").send(json);
}

export function invalidateUserCaches(identifier) {
  invalidateCacheByPrefix("sitemap:users");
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
