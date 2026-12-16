"use client";

import type { User } from "@/types/User";

// In-memory-only Access Token & Session Store (Facebook / OAuth2 BFF pattern):
// - Access Token (1h) lives ONLY in RAM — never written to localStorage/sessionStorage.
// - Refresh Token (24h, sliding rotation) lives ONLY in an HttpOnly SameSite=Lax first-party cookie (`ig_rt`)
//   proxied via Next.js `/api/v1/*`, rotated on every refresh with reuse detection.

const USER_AVATAR_CACHE_KEY = "ig_user_avatar_url";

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
let purgedOnce = false;
let sessionVersion = 0;
let authController: AbortController | null = null;
let oauthInFlight: Promise<{ accessToken: string; user: User } | null> | null = null;
let isAccountSwitching = false;
const listeners = new Set<SessionListener>();

function resolveDirectApiOrigin(): string {
  const raw = (
    typeof window !== "undefined"
      ? process.env.NEXT_PUBLIC_API_URL || ""
      : process.env.BACKEND_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || ""
  ).trim();
  if (!raw) return "";
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProto.replace(/\/+$/, "");
}

// Same-origin proxy strictly for Auth endpoints so HttpOnly refresh cookies (`ig_rt`)
// stay first-party (fixes iOS Safari ITP & enables Edge middleware session checks).
export function getAuthApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return "/api/v1/auth";
  }
  const origin = resolveDirectApiOrigin();
  return origin ? `${origin}/api/auth` : "/api/v1/auth";
}

// Direct backend API base URL for data endpoints (authenticated via RAM Bearer token —
// avoids adding an unnecessary Vercel proxy hop on feed, Reels, Story, Profile, and Messenger calls).
export function getApiBaseUrl(): string {
  const origin = resolveDirectApiOrigin();
  return origin ? `${origin}/api` : "/api/v1";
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
  if (purgedOnce || typeof window === "undefined") return;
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
  // Refresh 60s before expiry (minimum 30s delay) so active sessions never hit a 401
  const delayMs = Math.max(30_000, (expiresInSeconds - 60) * 1000);
  proactiveTimer = setTimeout(() => {
    void refreshAccessToken();
  }, delayMs);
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

export function setAuthSession(params: {
  accessToken?: string | null;
  expiresIn?: number;
  user?: User | null;
}): void {
  ensurePurged();
  sessionVersion++;
  if (params.accessToken !== undefined) {
    accessToken = params.accessToken || null;
    const ttlSec = params.expiresIn && params.expiresIn > 0 ? params.expiresIn : 3600;
    accessExpiresAt = accessToken ? Date.now() + ttlSec * 1000 : 0;
    if (accessToken) {
      scheduleProactiveRefresh(ttlSec);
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
  authController?.abort();
  authController = null;
  refreshInFlight = null;
  oauthInFlight = null;
  accessToken = null;
  accessExpiresAt = 0;
  sessionUser = null;
  clearProactiveTimer();
  purgeSensitiveLocalStorage();
  clearCachedUserAvatar();
  notifyListeners();
}

export function subscribeAuthSession(cb: SessionListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// Single-flight silent refresh: concurrent 401s share ONE refresh call so refresh-token rotation
// never triggers false reuse detection.
export async function refreshAccessToken(): Promise<{
  accessToken: string;
  user: User;
} | null> {
  ensurePurged();
  if (isSignedOut() || isAccountSwitching) return null;
  if (oauthInFlight) return oauthInFlight;
  if (refreshInFlight) return refreshInFlight;
  const version = sessionVersion;
  const controller = new AbortController();
  authController = controller;

  const task = (async () => {
    try {
      const res = await fetch(`${getAuthApiBaseUrl()}/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      if (version !== sessionVersion || isSignedOut()) return null;

      if (!res.ok) {
        clearAuthSession();
        return null;
      }

      const data = await res.json();
      if (version !== sessionVersion || isSignedOut()) return null;
      const nextToken = data?.accessToken || data?.token || null;
      const nextUser = (data?.user as User) || null;
      if (!data?.success || !nextToken || !nextUser) {
        clearAuthSession();
        return null;
      }

      setAuthSession({
        accessToken: nextToken,
        expiresIn: typeof data.expiresIn === "number" ? data.expiresIn : 3600,
        user: nextUser,
      });

      return { accessToken: nextToken, user: nextUser };
    } catch {
      return null;
    }
  })().finally(() => {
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
