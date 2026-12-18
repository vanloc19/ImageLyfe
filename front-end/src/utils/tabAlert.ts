"use client";

const ORIGINAL_FAVICON = "/favicon.ico?v=3";
const UNREAD_TITLE_KEY = "imagelyfe-unread-tab-title";
const UNREAD_TITLE_SESSION_KEY = "imagelyfe-tab-session";

let baseTitle = "";
let blinkTimer: number | null = null;
let blinkPhase = false;
let callAlertLabel: string | null = null;
let callAlertAlt: string | null = null;
let activityCount = 0;
let activityLabel = "";
let unreadTitle = "";
let lastFrame = "";
let restoredUnread = false;
let audioCtx: AudioContext | null = null;
let unlockBound = false;
let visibilityBound = false;
let badgedFaviconUrl: string | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx || audioCtx.state === "closed") {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function initTabAlertAudioUnlock(): void {
  if (typeof window === "undefined" || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    const ctx = ensureAudioContext();
    if (ctx && ctx.state !== "running") void ctx.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", unlock, { passive: true, capture: true });
  window.addEventListener("pointerup", unlock, { passive: true, capture: true });
  window.addEventListener("keydown", unlock, { capture: true });
}

let resuming = false;

export async function playSoftNotificationChime(): Promise<void> {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state !== "running") {
      if (resuming) return;
      resuming = true;
      const started = Date.now();
      try {
        await ctx.resume();
      } finally {
        resuming = false;
      }
      // Autoplay may hold resume() until a much later gesture.
      if (Date.now() - started > 1000 || ctx !== audioCtx) return;
    }
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.32, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };
    playTone(880, 0, 0.14);
    playTone(1174.66, 0.11, 0.18);
  } catch {
    // non-fatal audio chime error
  }
}

function ensureUnreadTabSession(): string {
  try {
    let id = sessionStorage.getItem(UNREAD_TITLE_SESSION_KEY);
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem(UNREAD_TITLE_SESSION_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

function currentTabSession(): string {
  try { return sessionStorage.getItem(UNREAD_TITLE_SESSION_KEY) || ""; } catch { return ""; }
}

function readUnreadTabTitle(): string {
  try {
    const saved = sessionStorage.getItem(UNREAD_TITLE_KEY) || "";
    const count = Number(sessionStorage.getItem("imagelyfe-unread-tab-count")) || 0;
    const prefix = `${currentTabSession()}|`;
    return count && saved.startsWith(prefix) ? saved.slice(prefix.length) : "";
  } catch { return ""; }
}

function persistUnreadTabTitle(title: string): void {
  try {
    const sessionId = title ? ensureUnreadTabSession() : currentTabSession();
    if (title && sessionId) sessionStorage.setItem(UNREAD_TITLE_KEY, `${sessionId}|${title}`);
    else sessionStorage.removeItem(UNREAD_TITLE_KEY);
  } catch {
    // The notification still works for this document when session storage is unavailable.
  }
}

function getFaviconLink(): HTMLLinkElement | null {
  if (typeof document === "undefined") return null;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  return link;
}

function buildBadgedFavicon(callback: (url: string) => void): void {
  if (badgedFaviconUrl) {
    callback(badgedFaviconUrl);
    return;
  }
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const drawBadge = () => {
    ctx.beginPath();
    ctx.arc(48, 16, 14, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(48, 16, 11, 0, Math.PI * 2);
    ctx.fillStyle = "#ed4956";
    ctx.fill();
    badgedFaviconUrl = canvas.toDataURL("image/png");
    callback(badgedFaviconUrl);
  };

  const img = new window.Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    ctx.drawImage(img, 0, 0, 64, 64);
    drawBadge();
  };
  img.onerror = () => {
    ctx.fillStyle = "#121212";
    ctx.fillRect(0, 0, 64, 64);
    drawBadge();
  };
  img.src = ORIGINAL_FAVICON;
}

function setFaviconBadged(active: boolean): void {
  const link = getFaviconLink();
  if (!link) return;
  if (!active) {
    link.href = ORIGINAL_FAVICON;
    return;
  }
  buildBadgedFavicon((url) => {
    if (callAlertLabel || unreadTitle || activityCount > 0) {
      link.href = url;
    }
  });
}

function captureBaseTitleIfIdle(): void {
  if (typeof document === "undefined") return;
  if (!callAlertLabel && !unreadTitle && activityCount === 0) {
    baseTitle = document.title || "Imagelyfe";
  }
}

function stopBlinkTimer(): void {
  if (blinkTimer !== null) {
    window.clearInterval(blinkTimer);
    blinkTimer = null;
  }
}

function syncAlertLoop(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  stopBlinkTimer();

  if (!callAlertLabel && !unreadTitle && activityCount === 0) {
    if (lastFrame && document.title === lastFrame) document.title = baseTitle;
    lastFrame = "";
    setFaviconBadged(false);
    return;
  }

  setFaviconBadged(true);
  blinkPhase = false;

  const applyFrame = () => {
    // Next may replace the page title on navigation while alerts are active.
    if (lastFrame && document.title !== lastFrame) baseTitle = document.title;
    if (callAlertLabel) {
      document.title = blinkPhase
        ? callAlertAlt || baseTitle || "Imagelyfe"
        : callAlertLabel;
    } else if (unreadTitle) {
      document.title = blinkPhase ? `● ${unreadTitle}` : unreadTitle;
    } else if (activityCount > 0) {
      document.title = blinkPhase
        ? baseTitle || "Imagelyfe"
        : `(${activityCount}) ${activityLabel}`;
    }
    lastFrame = document.title;
    blinkPhase = !blinkPhase;
  };

  applyFrame();
  blinkTimer = window.setInterval(applyFrame, callAlertLabel ? 900 : 1100);
}

export function ensureUnreadTabTitleRestored(): void {
  if (restoredUnread || typeof window === "undefined") return;
  let sessionId = currentTabSession();
  if (!sessionId) {
    sessionId = ensureUnreadTabSession();
    try { sessionStorage.setItem("imagelyfe-unread-tab-count", "1"); } catch { /* best effort */ }
  }
  if (sessionId) unreadTitle = readUnreadTabTitle();
  restoredUnread = true;
  if (unreadTitle) {
    baseTitle = document.title || "Imagelyfe";
    syncAlertLoop();
  }
}

export function setUnreadTabTitle(count: number, label: string): void {
  ensureUnreadTabTitleRestored();
  const title = count ? `(${count}) ${label}` : "";
  try {
    if (title) {
      const existing = Number(sessionStorage.getItem("imagelyfe-unread-tab-count")) || 0;
      sessionStorage.setItem("imagelyfe-unread-tab-count", String(Math.max(existing, count)));
    } else {
      sessionStorage.removeItem("imagelyfe-unread-tab-count");
    }
  } catch { /* Tab state is best effort. */ }
  if (title === unreadTitle) {
    if (count) persistUnreadTabTitle(title);
    return;
  }
  captureBaseTitleIfIdle();
  unreadTitle = title;
  persistUnreadTabTitle(title);
  syncAlertLoop();
}

export function clearUnreadTabTitle(): void {
  unreadTitle = "";
  try { sessionStorage.removeItem("imagelyfe-unread-tab-count"); } catch { /* Tab state is best effort. */ }
  persistUnreadTabTitle("");
  syncAlertLoop();
}

function clearActivityOnReturn(): void {
  if (document.hidden || !document.hasFocus() || !activityCount) return;
  activityCount = 0;
  activityLabel = "";
  syncAlertLoop();
}

function ensureVisibilityCleanup(): void {
  if (typeof document === "undefined" || typeof window === "undefined" || visibilityBound) return;
  visibilityBound = true;
  document.addEventListener("visibilitychange", clearActivityOnReturn);
  window.addEventListener("focus", clearActivityOnReturn);
}

export function startCallTabAlert(callerName: string, callType: "audio" | "video"): void {
  if (typeof document === "undefined") return;
  ensureVisibilityCleanup();
  captureBaseTitleIfIdle();
  callAlertLabel = `📞 ${callerName} đang gọi...`;
  callAlertAlt =
    callType === "video"
      ? "📹 Cuộc gọi video đến • Imagelyfe"
      : "🔔 Cuộc gọi thoại đến • Imagelyfe";
  syncAlertLoop();
}

export function stopCallTabAlert(): void {
  callAlertLabel = null;
  callAlertAlt = null;
  syncAlertLoop();
}

export function triggerTabActivityAlert(label: string): void {
  if (typeof window === "undefined" || typeof document === "undefined" || !document.hidden) return;
  ensureUnreadTabTitleRestored();
  ensureVisibilityCleanup();
  captureBaseTitleIfIdle();
  activityCount += 1;
  activityLabel = label;
  syncAlertLoop();
}

export async function hasGrantedMediaPermission(
  kind: "microphone" | "camera"
): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return false;
  }
  try {
    const status = await navigator.permissions.query({
      name: kind as PermissionName,
    });
    return status.state === "granted";
  } catch {
    return false;
  }
}
