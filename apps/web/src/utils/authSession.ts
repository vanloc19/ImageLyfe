"use client";

import type { User } from "@/types/User";

// In-memory-only Access Token & Session Store (Facebook / OAuth2 BFF pattern):
// - Access Token (1h) lives ONLY in RAM — never written to localStorage/sessionStorage.
// - Refresh Token (24h, sliding rotation) lives ONLY in an HttpOnly SameSite=Lax first-party cookie (`ig_rt`)
//   proxied via same-origin `/api/*`, rotated on every refresh with reuse detection.

const USER_AVATAR_CACHE_KEY = "ig_user_avatar_url";
const HOME_SESSION_BOOTED_KEY = "ig_home_booted";

export function hasHomeSessionBooted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(HOME_SESSION_BOOTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markHomeSessionBooted(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(HOME_SESSION_BOOTED_KEY, "1");
  } catch {
    // Ignore storage restrictions
  }
}

export function clearHomeSessionBooted(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(HOME_SESSION_BOOTED_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

const SENSITIVE_LEGACY_KEYS = [
  "authToken",
  "token",
  "user",
  "cached_user_profile",
  "id",
  "username",
  "profilePicture",
];

function isValidAvatarUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed === "/api/placeholder/60/60") return false;
  return (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("data:image/")
  );
}

export function getCachedUserAvatar(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_AVATAR_CACHE_KEY);
    return isValidAvatarUrl(raw) ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function setCachedUserAvatar(url?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (isValidAvatarUrl(url)) {
      localStorage.setItem(USER_AVATAR_CACHE_KEY, url.trim());
    } else if (url === null || url === "") {
      localStorage.removeItem(USER_AVATAR_CACHE_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function clearCachedUserAvatar(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(USER_AVATAR_CACHE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

type SessionListener = () => void;

let accessToken: string | null = null;
let accessExpiresAt = 0;
let sessionUser: User | null = null;
let refreshInFlight: Promise<{ accessToken: string; user: User } | null> | null =
  null;
let proactiveTimer: ReturnType<typeof setTimeout> | null = null;
let retryRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let purgedOnce = false;
let sessionVersion = 0;
let authClearEpoch = 0;
let authController: AbortController | null = null;
let oauthInFlight: Promise<{ accessToken: string; user: User } | null> | null = null;
let isAccountSwitching = false;
let authChannel: BroadcastChannel | null = null;
let wakeupListenersInstalled = false;
const AUTH_CHANNEL_NAME = "ig_auth_session";
const listeners = new Set<SessionListener>();

type AuthBroadcastMessage =
  | { type: "session"; accessToken: string; expiresIn: number; user: User | null }
  | { type: "signed_out" };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function broadcastAuthMessage(msg: AuthBroadcastMessage): void {
  if (!authChannel) return;
  try {
    authChannel.postMessage(msg);
  } catch {
    // Ignore closed or unsupported BroadcastChannel
  }
}

function clearRetryRefreshTimer(): void {
  if (retryRefreshTimer) {
    clearTimeout(retryRefreshTimer);
    retryRefreshTimer = null;
  }
}

function scheduleRetryRefresh(): void {
  clearRetryRefreshTimer();
  if (typeof window === "undefined") return;
  if (isSignedOut() || isAccountSwitching || !hasSessionHintCookie()) return;
  retryRefreshTimer = setTimeout(() => {
    retryRefreshTimer = null;
    if (!isSignedOut() && !isAccountSwitching && hasSessionHintCookie()) {
      void refreshAccessToken();
    }
  }, 15_000);
}

function installCrossTabAndWakeup(): void {
  if (typeof window === "undefined") return;
  if (!authChannel && typeof BroadcastChannel !== "undefined") {
    try {
      authChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      authChannel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
        const msg = event.data;
        if (!msg || isAccountSwitching) return;
        if (msg.type === "signed_out") {
          clearAuthSession();
          return;
        }
        if (msg.type === "session" && msg.accessToken && !isSignedOut()) {
          setAuthSession(
            {
              accessToken: msg.accessToken,
              expiresIn: msg.expiresIn,
              user: msg.user,
            },
            false
          );
        }
      };
    } catch {
      authChannel = null;
    }
  }
  if (!wakeupListenersInstalled) {
    wakeupListenersInstalled = true;
    const refreshOnWakeup = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (isSignedOut() || isAccountSwitching || !hasSessionHintCookie()) return;
      if (isAccessTokenExpiringSoon(120_000)) {
        void refreshAccessToken();
      }
    };
    document.addEventListener("visibilitychange", refreshOnWakeup);
    window.addEventListener("focus", refreshOnWakeup);
    window.addEventListener("online", refreshOnWakeup);
  }
}

function resolveDirectUploadOrigin(): string {
  const raw = (
    process.env.NEXT_PUBLIC_UPLOAD_URL ||
    process.env.NEXT_PUBLIC_SOCKET_URL ||
    ""
  ).trim();
  if (!raw) return "";
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProto.replace(/\/+$/, "");
}

// Same-origin `/api/*` rewrite (Next.js -> gateway) keeps the gateway origin out of browser traffic
// and keeps HttpOnly refresh cookies (`ig_rt`) first-party (fixes iOS Safari ITP).
export function getAuthApiBaseUrl(): string {
  return "/api/auth";
}

// Relative API base for normal REST endpoints; Next.js proxies `/api/*` to the gateway.
export function getApiBaseUrl(): string {
  return "/api";
}

// Large multipart uploads bypass the Vercel rewrite (4.5MB body limit) and hit the gateway directly.
// Falls back to same-origin `/api` when no direct upload/socket origin is configured (local dev).
export function getUploadApiBaseUrl(): string {
  const origin = resolveDirectUploadOrigin();
  return origin ? `${origin}/api` : "/api";
}

export function purgeSensitiveLocalStorage(): void {
  if (typeof window === "undefined") return;
  try {
    SENSITIVE_LEGACY_KEYS.forEach((key) => {
      localStorage.removeItem(key);
    });
    // Also wipe any legacy persisted SWR cache entries that could contain user profiles/posts
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("ig_swr_v1:")) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage restrictions
  }
}

function ensurePurged(): void {
  if (typeof window === "undefined") return;
  installCrossTabAndWakeup();
  if (purgedOnce) return;
  purgedOnce = true;
  purgeSensitiveLocalStorage();
}

function notifyListeners(): void {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function clearProactiveTimer(): void {
  if (proactiveTimer) {
    clearTimeout(proactiveTimer);
    proactiveTimer = null;
  }
}

function scheduleProactiveRefresh(expiresInSeconds: number): void {
  clearProactiveTimer();
  if (typeof window === "undefined") return;
  // Refresh 10 minutes before 1h expiry (or 20% lead time, min 60s) to survive background timer throttling
  const leadSec = Math.min(600, Math.max(60, Math.floor(expiresInSeconds * 0.2)));
  const delayMs = Math.max(30_000, (expiresInSeconds - leadSec) * 1000);
  proactiveTimer = setTimeout(() => {
    void refreshAccessToken();
  }, delayMs);
}

export function isAccessTokenExpiringSoon(bufferMs = 120_000): boolean {
  ensurePurged();
  if (!accessToken) return true;
  return accessExpiresAt > 0 && Date.now() >= accessExpiresAt - bufferMs;
}

export function isSignedOut(): boolean {
  return typeof document !== "undefined" && /(?:^|;\s*)ig_signed_out=1(?:;|$)/.test(document.cookie);
}

export function beginSignIn(): void {
  clearAuthSession();
  if (typeof document !== "undefined") document.cookie = "ig_signed_out=; Max-Age=0; Path=/; SameSite=Lax";
}

// Lock out silent /refresh calls during account add/switch/OAuth-add without clearing
// the current RAM session or notifying listeners (prevents both concurrent /refresh
// races that revoke vault tokens and Auth-screen flashes before full page reload).
export function beginAccountSwitch(): void {
  isAccountSwitching = true;
  clearProactiveTimer();
  authController?.abort();
  authController = null;
  if (typeof document !== "undefined") {
    document.cookie = "ig_signed_out=; Max-Age=0; Path=/; SameSite=Lax";
  }
}

export function endAccountSwitch(): void {
  isAccountSwitching = false;
}

export function isAccountSwitchInProgress(): boolean {
  return isAccountSwitching;
}

export function isOAuthInFlight(): boolean {
  return Boolean(oauthInFlight);
}

export function signOutSession(): void {
  if (typeof document !== "undefined") {
    document.cookie = "ig_signed_out=1; Max-Age=31536000; Path=/; SameSite=Lax";
    document.cookie = "ig_session_hint=; Max-Age=0; Path=/; SameSite=Lax";
  }
  clearAuthSession();
  broadcastAuthMessage({ type: "signed_out" });
}

export function hasSessionHintCookie(): boolean {
  if (typeof document === "undefined" || isSignedOut()) return false;
  return /(?:^|;\s*)ig_session_hint=1(?:;|$)/.test(document.cookie);
}

export function getAccessToken(): string | null {
  ensurePurged();
  return accessToken;
}

export function getSessionUser(): User | null {
  ensurePurged();
  return sessionUser;
}

export function getSessionUserId(): string | null {
  ensurePurged();
  return sessionUser?._id || sessionUser?.id || null;
}

export function getSessionUsername(): string | null {
  ensurePurged();
  return sessionUser?.username || null;
}

export function isSessionAuthenticated(): boolean {
  ensurePurged();
  return Boolean(accessToken && sessionUser);
}

export function hasClientAuthSession(): boolean {
  return Boolean(getSessionUserId() || getAccessToken() || hasSessionHintCookie());
}

export function setAuthSession(
  params: {
    accessToken?: string | null;
    expiresIn?: number;
    user?: User | null;
  },
  broadcast = true
): void {
  ensurePurged();
  sessionVersion++;
  let resolvedTtlSec = 3600;
  if (params.accessToken !== undefined) {
    accessToken = params.accessToken || null;
    resolvedTtlSec = params.expiresIn && params.expiresIn > 0 ? params.expiresIn : 3600;
    accessExpiresAt = accessToken ? Date.now() + resolvedTtlSec * 1000 : 0;
    if (accessToken) {
      markHomeSessionBooted();
      clearRetryRefreshTimer();
      scheduleProactiveRefresh(resolvedTtlSec);
    } else {
      clearProactiveTimer();
    }
  }
  if (params.user !== undefined) {
    if (params.user) {
      const normalized: User = {
        ...params.user,
        _id: params.user._id || params.user.id,
        id: params.user.id || params.user._id,
      };
      sessionUser = normalized;
      if (isValidAvatarUrl(normalized.profilePicture)) {
        setCachedUserAvatar(normalized.profilePicture);
      }
    } else {
      sessionUser = null;
      clearCachedUserAvatar();
    }
  }
  if (broadcast && params.accessToken) {
    broadcastAuthMessage({
      type: "session",
      accessToken: params.accessToken,
      expiresIn: resolvedTtlSec,
      user: sessionUser,
    });
  }
  notifyListeners();
}

export function patchSessionUser(patch: Partial<User>): void {
  if (!sessionUser) return;
  sessionUser = { ...sessionUser, ...patch };
  if (patch.profilePicture !== undefined) {
    setCachedUserAvatar(patch.profilePicture || null);
  }
  notifyListeners();
}

export function clearAuthSession(): void {
  sessionVersion++;
  authClearEpoch++;
  authController?.abort();
  authController = null;
  refreshInFlight = null;
  oauthInFlight = null;
  accessToken = null;
  accessExpiresAt = 0;
  sessionUser = null;
  clearProactiveTimer();
  clearRetryRefreshTimer();
  purgeSensitiveLocalStorage();
  clearCachedUserAvatar();
  clearHomeSessionBooted();
  notifyListeners();
}

export function subscribeAuthSession(cb: SessionListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

async function withCrossTabRefreshLock<T>(run: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    try {
      return await navigator.locks.request("ig_auth_refresh", run);
    } catch {
      // Fallback if Web Locks API is blocked in restricted context
    }
  }
  return run();
}

// Single-flight + cross-tab locked silent refresh: concurrent 401s and sibling tabs share ONE
// rotation or cleanly retry 409 race responses without wiping valid sessions on transient 5xx.
export async function refreshAccessToken(): Promise<{
  accessToken: string;
  user: User;
} | null> {
  ensurePurged();
  if (isSignedOut() || isAccountSwitching) return null;
  if (oauthInFlight) return oauthInFlight;
  if (refreshInFlight) return refreshInFlight;
  const clearEpoch = authClearEpoch;
  const tokenBeforeRefresh = accessToken;
  const controller = new AbortController();
  authController = controller;

  const task = withCrossTabRefreshLock(async () => {
    if (clearEpoch !== authClearEpoch || isSignedOut() || isAccountSwitching) return null;
    if (
      accessToken &&
      accessToken !== tokenBeforeRefresh &&
      accessExpiresAt > Date.now() + 60_000 &&
      sessionUser
    ) {
      return { accessToken, user: sessionUser };
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      if (clearEpoch !== authClearEpoch || isSignedOut() || isAccountSwitching) return null;
      try {
        const res = await fetch(`${getAuthApiBaseUrl()}/refresh`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (clearEpoch !== authClearEpoch || isSignedOut()) return null;

        if (res.status === 409) {
          await sleep(250 * (attempt + 1));
          if (
            accessToken &&
            accessToken !== tokenBeforeRefresh &&
            accessExpiresAt > Date.now() + 60_000 &&
            sessionUser
          ) {
            return { accessToken, user: sessionUser };
          }
          continue;
        }

        if (res.status === 401 || res.status === 403) {
          clearAuthSession();
          broadcastAuthMessage({ type: "signed_out" });
          return null;
        }

        if (!res.ok) {
          if (attempt < 1) {
            await sleep(600);
            continue;
          }
          scheduleRetryRefresh();
          return null;
        }

        const data = await res.json();
        if (clearEpoch !== authClearEpoch || isSignedOut()) return null;
        const nextToken = data?.accessToken || data?.token || null;
        const nextUser = (data?.user as User) || null;
        if (!data?.success || !nextToken || !nextUser) {
          clearAuthSession();
          broadcastAuthMessage({ type: "signed_out" });
          return null;
        }

        setAuthSession({
          accessToken: nextToken,
          expiresIn: typeof data.expiresIn === "number" ? data.expiresIn : 3600,
          user: nextUser,
        });
        clearRetryRefreshTimer();

        return { accessToken: nextToken, user: nextUser };
      } catch (err) {
        if (
          (err as { name?: string })?.name === "AbortError" ||
          clearEpoch !== authClearEpoch ||
          isSignedOut()
        ) {
          return null;
        }
        if (attempt < 1) {
          await sleep(600);
          continue;
        }
        scheduleRetryRefresh();
        return null;
      }
    }

    return null;
  }).finally(() => {
    if (refreshInFlight === task) {
      refreshInFlight = null;
    }
  });

  refreshInFlight = task;
  return task;
}

export async function exchangeOAuthCodeSession(
  code: string
): Promise<{ accessToken: string; user: User } | null> {
  ensurePurged();
  if (!code) return null;
  if (oauthInFlight) return oauthInFlight;
  // Clear ig_signed_out and abort stale refreshes WITHOUT calling clearAuthSession()/notifyListeners()
  // so HomeGate stays covered by the full-screen Loading splash throughout the exchange.
  if (typeof document !== "undefined") {
    document.cookie = "ig_signed_out=; Max-Age=0; Path=/; SameSite=Lax";
  }
  authController?.abort();
  authController = null;
  clearProactiveTimer();
  const version = sessionVersion;
  const controller = new AbortController();
  authController = controller;
  const task = (async () => {
  try {
    const res = await fetch(`${getAuthApiBaseUrl()}/oauth/exchange`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok || version !== sessionVersion || isSignedOut()) return null;
    const data = await res.json();
    if (version !== sessionVersion || isSignedOut()) return null;
    const nextToken = data?.accessToken || data?.token || null;
    const nextUser = (data?.user as User) || null;
    if (!data?.success || !nextToken || !nextUser) return null;

    setAuthSession({
      accessToken: nextToken,
      expiresIn: typeof data.expiresIn === "number" ? data.expiresIn : 900,
      user: nextUser,
    });
    return { accessToken: nextToken, user: nextUser };
  } catch {
    return null;
  }
  })().finally(() => {
    if (oauthInFlight === task) oauthInFlight = null;
  });
  oauthInFlight = task;
  return task;
}

// Auto-authenticating fetch wrapper: attaches RAM Bearer token + credentials, proactively refreshes
// when expired/missing (if session hint exists), and transparently retries once on 401.
export async function apiFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  ensurePurged();

  // If access token is missing or within 15s of expiry and a session cookie exists, refresh silently first
  const needsPreRefresh =
    (!accessToken && hasSessionHintCookie()) ||
    (Boolean(accessToken) && accessExpiresAt > 0 && Date.now() >= accessExpiresAt - 15_000);

  if (
    needsPreRefresh &&
    !isAccountSwitching &&
    !input.includes("/auth/refresh") &&
    !input.includes("/auth/logout")
  ) {
    await refreshAccessToken();
  }

  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(init.headers || {});
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return headers;
  };

  const firstRes = await fetch(input, {
    ...init,
    credentials: "include",
    headers: buildHeaders(accessToken),
  });

  if (
    firstRes.status === 401 &&
    !isAccountSwitching &&
    !input.includes("/auth/refresh") &&
    !input.includes("/auth/login") &&
    !input.includes("/auth/register") &&
    !input.includes("/auth/logout")
  ) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.accessToken) {
      const retryHeaders = new Headers(init.headers || {});
      retryHeaders.set("Authorization", `Bearer ${refreshed.accessToken}`);
      return fetch(input, {
        ...init,
        credentials: "include",
        headers: retryHeaders,
      });
    }
  }

  return firstRes;
}
