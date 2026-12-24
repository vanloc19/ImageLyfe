// IndexNow (Bing, Yandex, Seznam, Naver) submission helper.
// Key file is public by protocol: served at <site>/<key>.txt from apps/web/public.
// Pings are fire-and-forget and must never throw into request handlers.

export const INDEXNOW_KEY = "8f3b6d2c9e4a41f7b5c8d1e6a2f9c743";

export function resolvePublicSiteUrl(env = process.env) {
  const raw = String(
    env.SITE_URL ||
      env.PUBLIC_SITE_URL ||
      env.NEXT_PUBLIC_SITE_URL ||
      env.CLIENT_URL ||
      "https://imagelyfe.vercel.app"
  ).trim();
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProto.replace(/\/+$/, "");
}

export function buildIndexNowPayload(urls, { siteUrl = resolvePublicSiteUrl(), key = INDEXNOW_KEY } = {}) {
  const normalizedSite = String(siteUrl || "").replace(/\/+$/, "");
  const host = new URL(normalizedSite).host;
  const list = Array.from(
    new Set(
      (Array.isArray(urls) ? urls : [urls])
        .map((u) => String(u || "").trim())
        .filter((u) => /^https?:\/\//i.test(u))
    )
  ).slice(0, 10000);
  return {
    host,
    key,
    keyLocation: `${normalizedSite}/${key}.txt`,
    urlList: list,
  };
}

export async function submitIndexNow(
  urls,
  {
    env = process.env,
    fetchImpl = globalThis.fetch,
    endpoint = "https://api.indexnow.org/indexnow",
    timeoutMs = 4000,
  } = {}
) {
  try {
    if (String(env.INDEXNOW_DISABLED || "").trim() === "1") {
      return { submitted: false, reason: "disabled", count: 0 };
    }
    if (typeof fetchImpl !== "function") {
      return { submitted: false, reason: "no_fetch", count: 0 };
    }
    const payload = buildIndexNowPayload(urls, {
      siteUrl: resolvePublicSiteUrl(env),
      key: INDEXNOW_KEY,
    });
    if (payload.urlList.length === 0) {
      return { submitted: false, reason: "no_urls", count: 0 };
    }
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    return { submitted: res.ok, status: res.status, count: payload.urlList.length };
  } catch (error) {
    return {
      submitted: false,
      reason: error instanceof Error ? error.message : String(error),
      count: 0,
    };
  }
}

export function pingPublicPaths(paths, options = {}) {
  const siteUrl = resolvePublicSiteUrl(options.env || process.env);
  const urls = (Array.isArray(paths) ? paths : [paths])
    .filter((p) => typeof p === "string" && p.startsWith("/"))
    .map((p) => `${siteUrl}${p}`);
  if (urls.length === 0) return Promise.resolve({ submitted: false, reason: "no_urls", count: 0 });
  return submitIndexNow(urls, options);
}
