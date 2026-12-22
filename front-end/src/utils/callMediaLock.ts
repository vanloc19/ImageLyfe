"use client";

const STORAGE_KEY = "ig_active_call_media_lock_v1";
const CHANNEL_NAME = "ig_active_call_media_lock_v1";
const LOCK_EVENT = "ig:active-call-media-lock";
const HEARTBEAT_MS = 2000;
const LEASE_TTL_MS = 6500;

type StoredLock = {
  owners: Record<string, number>;
};

let channel: BroadcastChannel | null = null;
let guardInitialized = false;
let lastNotifiedLocked = false;
const localOwners = new Set<string>();
const lockListeners = new Set<(locked: boolean) => void>();

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  if (!channel) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return channel;
}

function readStoredOwners(now = Date.now()): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<StoredLock> | null;
    const owners = parsed?.owners;
    if (!owners || typeof owners !== "object") return {};
    const fresh: Record<string, number> = {};
    for (const [key, exp] of Object.entries(owners)) {
      if (typeof exp === "number" && exp > now) {
        fresh[key] = exp;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeStoredOwners(owners: Record<string, number>): void {
  if (typeof window === "undefined") return;
  try {
    if (Object.keys(owners).length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ owners }));
    }
  } catch {
    // Storage may be blocked in private browsing; BroadcastChannel + localOwners still work.
  }
}

function isCallModalPage(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.pathname.startsWith("/call-modal")
  );
}

export function isActiveCallMediaLocked(): boolean {
  if (localOwners.size > 0) return true;
  if (typeof window === "undefined") return false;
  return Object.keys(readStoredOwners()).length > 0;
}

export function pauseAllNonCallMedia(): void {
  if (typeof document === "undefined" || isCallModalPage()) return;
  const elements = document.querySelectorAll<HTMLMediaElement>("video, audio");
  elements.forEach((el) => {
    if (el.dataset.callMedia === "true") return;
    if (!el.paused) {
      try {
        el.pause();
      } catch {
        // Ignore pause errors on detached or unready media elements.
      }
    }
  });
}

function notifyLockState(force = false): void {
  const locked = isActiveCallMediaLocked();
  if (locked) {
    pauseAllNonCallMedia();
  }
  if (!force && locked === lastNotifiedLocked) return;
  lastNotifiedLocked = locked;
  lockListeners.forEach((cb) => {
    try {
      cb(locked);
    } catch {
      // Isolate listener errors.
    }
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(LOCK_EVENT, { detail: { locked } }));
  }
}

function broadcastState(locked: boolean): void {
  try {
    getChannel()?.postMessage({ type: "call-lock", locked, ts: Date.now() });
  } catch {
    // Ignore channel post failures.
  }
}

export function acquireActiveCallMediaLock(ownerId: string): () => void {
  if (typeof window === "undefined") return () => {};
  const key = ownerId || `call-${Date.now()}`;
  let released = false;
  localOwners.add(key);

  const renew = () => {
    if (released) return;
    const now = Date.now();
    const owners = readStoredOwners(now);
    owners[key] = now + LEASE_TTL_MS;
    writeStoredOwners(owners);
  };

  renew();
  broadcastState(true);
  notifyLockState(true);

  const heartbeat = window.setInterval(() => {
    renew();
    broadcastState(true);
  }, HEARTBEAT_MS);

  const release = () => {
    if (released) return;
    released = true;
    window.clearInterval(heartbeat);
    window.removeEventListener("beforeunload", release);
    window.removeEventListener("pagehide", release);
    localOwners.delete(key);
    const owners = readStoredOwners();
    delete owners[key];
    writeStoredOwners(owners);
    const stillLocked = isActiveCallMediaLocked();
    broadcastState(stillLocked);
    notifyLockState(true);
  };

  window.addEventListener("beforeunload", release);
  window.addEventListener("pagehide", release);

  return release;
}

export function subscribeActiveCallMediaLock(
  listener: (locked: boolean) => void
): () => void {
  initGlobalCallMediaGuard();
  lockListeners.add(listener);
  return () => {
    lockListeners.delete(listener);
  };
}

export function initGlobalCallMediaGuard(): void {
  if (guardInitialized || typeof window === "undefined") return;
  guardInitialized = true;
  lastNotifiedLocked = isActiveCallMediaLocked();

  const ch = getChannel();
  if (ch) {
    ch.addEventListener("message", (event: MessageEvent) => {
      if (event.data?.type !== "call-lock") return;
      if (event.data.locked) {
        pauseAllNonCallMedia();
      }
      notifyLockState(true);
    });
  }

  window.addEventListener("storage", (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    notifyLockState(true);
  });

  // Defense-in-depth: block any non-call video/audio (feed, Reels, Story, PostModal) from starting while a call is active.
  document.addEventListener(
    "play",
    (event) => {
      if (isCallModalPage()) return;
      const target = event.target;
      if (!(target instanceof HTMLMediaElement)) return;
      if (target.dataset.callMedia === "true") return;
      if (isActiveCallMediaLocked()) {
        try {
          target.pause();
        } catch {
          // Ignore pause failures.
        }
      }
    },
    true
  );

  // Periodically expire stale locks if a call tab crashed without firing pagehide.
  window.setInterval(() => {
    if (lastNotifiedLocked && !isActiveCallMediaLocked()) {
      notifyLockState(true);
    }
  }, 2500);
}
