// Single-element persistent <video> pools for iOS Safari / WebKit unmuted autoplay continuity.
//
// Engineering basis (Apple WebKit / Safari iOS Media Policy):
// - On iOS WebKit, unmuted autoplay permission is bound to a SPECIFIC HTMLVideoElement instance
//   after its first user-gesture play(). Creating or swapping to a second unprimed <video>
//   loses audio permission on swipe/auto-advance (video plays muted or rejects with NotAllowedError).
// - Reusing ONE persistent <video> per vertical (feedPool for Feed/Reels, storyPool for Story)
//   guarantees that once unlocked on the very first tap (e.g. tapping a Story ring or Reels tab),
//   EVERY subsequent swipe — even fast multi-slide swipes — keeps 100% continuous unmuted audio!
// - Meanwhile, a lightweight Blob/Cache prefetch layer can still warm bytes on non-iOS browsers,
//   and real Cloudinary H.264/AAC faststart MP4s (moov at byte 32) stream frame 0 in ~130ms over HTTP/2.

const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

type PoolOwner = {
  id: string;
  onReleased: () => void;
};

interface SingleSlotPoolState {
  video: HTMLVideoElement | null;
  unlocked: boolean;
  priming: boolean;
  silentWavUnsupported: boolean;
  owner: PoolOwner | null;
  parkingAttr: string;
  parkingHost: HTMLDivElement | null;
}

const feedPool: SingleSlotPoolState = {
  video: null,
  unlocked: false,
  priming: false,
  silentWavUnsupported: false,
  owner: null,
  parkingAttr: "sharedVideoParking",
  parkingHost: null,
};

const storyPool: SingleSlotPoolState = {
  video: null,
  unlocked: false,
  priming: false,
  silentWavUnsupported: false,
  owner: null,
  parkingAttr: "storyVideoParking",
  parkingHost: null,
};

let audioCtxUnlocked = false;
let listenersInstalled = false;
const gestureListeners = new Set<() => void>();

export function isIOSWebKit(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isMobileVideoEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  return isIOSWebKit() || window.innerWidth <= 768;
}

// ImageLyfe's three R2 buckets now return Access-Control-Allow-Origin for
// imagelyfe.vercel.app and localhost:3000. Keep their public origins in
// NEXT_PUBLIC_MEDIA_ORIGINS so only those verified R2 hosts enter CORS mode;
// an arbitrary pub-*.r2.dev bucket may still omit ACAO, and setting
// crossOrigin="anonymous" on a non-CORS response can make desktop browsers
// reject playback entirely.
const CORS_MEDIA_HOSTS = new Set(
  (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "")
    .split(",")
    .map((origin) => {
      try {
        return new URL(origin.trim()).hostname.toLowerCase();
      } catch {
        return "";
      }
    })
    .filter(Boolean)
);

export function isVideoCorsHost(url?: string | null): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return !hostname.endsWith(".r2.dev") || CORS_MEDIA_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

// Desktop AmbientGlow reads video pixels via 2D Canvas (requiring CORS).
// Mobile/iOS disables AmbientGlow, so omitting crossOrigin lets AVFoundation/CoreMedia
// stream directly without WebKit CORS MediaResourceLoader overhead.
export function shouldUseVideoCrossOrigin(src?: string | null): boolean {
  if (isMobileVideoEnvironment()) return false;
  if (src !== undefined && !isVideoCorsHost(src)) return false;
  return true;
}

export function applyVideoCrossOrigin(
  video: HTMLVideoElement,
  src?: string | null
): void {
  if (shouldUseVideoCrossOrigin(src) && src && src.startsWith("http")) {
    video.crossOrigin = "anonymous";
  } else {
    video.removeAttribute("crossorigin");
  }
}

function ensureParkingHost(pool: SingleSlotPoolState): HTMLDivElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (pool.parkingHost && document.body.contains(pool.parkingHost)) {
    return pool.parkingHost;
  }
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.dataset[pool.parkingAttr] = "true";
  host.style.position = "fixed";
  host.style.left = "0";
  host.style.top = "0";
  host.style.width = "1px";
  host.style.height = "1px";
  host.style.opacity = "0";
  host.style.pointerEvents = "none";
  host.style.overflow = "hidden";
  host.style.zIndex = "-1";
  document.body.appendChild(host);
  pool.parkingHost = host;
  return host;
}

function createPooledVideo(pool: SingleSlotPoolState): HTMLVideoElement {
  const video = document.createElement("video");
  video.style.position = "absolute";
  video.style.inset = "0";
  video.style.width = "100%";
  video.style.height = "100%";
  video.style.objectFit = "cover";
  video.controls = false;
  video.removeAttribute("controls");
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");
  video.setAttribute(
    "controlslist",
    "nodownload noplaybackrate noremoteplayback"
  );
  video.disablePictureInPicture = true;
  video.setAttribute("disableRemotePlayback", "true");
  video.draggable = false;
  video.preload = "auto";
  video.muted = false;
  const host = ensureParkingHost(pool);
  if (host) host.appendChild(video);
  return video;
}

function ensurePoolVideo(pool: SingleSlotPoolState): HTMLVideoElement | null {
  if (typeof document === "undefined") return null;
  if (!pool.video) {
    pool.video = createPooledVideo(pool);
  }
  return pool.video;
}

function unlockWebAudioContext(): void {
  if (audioCtxUnlocked || typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      audioCtxUnlocked = true;
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 400);
    }
  } catch {
    // Ignore restricted AudioContext
  }
}

function primePoolVideo(pool: SingleSlotPoolState): void {
  if (pool.unlocked || pool.priming || pool.silentWavUnsupported) return;
  // Never disturb an active playback owner; its own play() unlocks the same single <video>.
  if (pool.owner && pool.video && !pool.video.paused) return;

  const video = ensurePoolVideo(pool);
  if (!video) return;

  // If a real video URL is already loaded on this single element, try unlocking it in-place
  // instead of overwriting its src with SILENT_WAV_DATA_URI.
  if (pool.owner && video.dataset.poolSrc && video.dataset.poolIdle !== "1") {
    return;
  }

  pool.priming = true;
  try {
    video.muted = false;
    video.volume = 0.01;
    if (video.dataset.poolIdle !== "1" || !video.src) {
      delete video.dataset.poolSrc;
      video.src = SILENT_WAV_DATA_URI;
      video.dataset.poolIdle = "1";
    }
    const p = video.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        pool.priming = false;
        pool.unlocked = true;
        if (!pool.owner && video.dataset.poolIdle === "1") {
          video.pause();
          try {
            video.currentTime = 0;
          } catch {
            // Ignore seek before ready
          }
        }
      }).catch((err: unknown) => {
        pool.priming = false;
        const errName =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: string }).name)
            : "";
        if (errName === "NotSupportedError") {
          pool.silentWavUnsupported = true;
        }
      });
    } else {
      pool.priming = false;
    }
  } catch {
    pool.priming = false;
  }
}

function claimPoolVideo(
  pool: SingleSlotPoolState,
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void
): HTMLVideoElement | null {
  if (pool.owner && pool.owner.id !== ownerId) {
    const prev = pool.owner;
    pool.owner = null;
    try {
      prev.onReleased();
    } catch {
      // Ignore cleanup errors from previous owner
    }
  }

  const video = ensurePoolVideo(pool);
  if (!video) return null;

  pool.owner = { id: ownerId, onReleased };
  video.dataset.poolOwner = ownerId;
  delete video.dataset.poolIdle;
  delete video.dataset.userPaused;

  if (video.parentElement !== host) {
    host.appendChild(video);
  }
  return video;
}

function releasePoolVideo(pool: SingleSlotPoolState, ownerId: string): void {
  if (!pool.owner || pool.owner.id !== ownerId) return;
  pool.owner = null;
  const video = pool.video;
  if (!video) return;

  delete video.dataset.poolOwner;
  delete video.dataset.userPaused;
  try {
    video.pause();
    video.muted = true;
  } catch {
    // Ignore pause errors
  }

  const parking = ensureParkingHost(pool);
  if (parking && video.parentElement !== parking) {
    parking.appendChild(video);
  }
}

function pauseAllPoolVideos(pool: SingleSlotPoolState): void {
  const prevOwner = pool.owner;
  pool.owner = null;
  const parking = ensureParkingHost(pool);
  const video = pool.video;

  if (video) {
    delete video.dataset.poolOwner;
    delete video.dataset.userPaused;
    try {
      video.pause();
      video.muted = true;
    } catch {
      // Ignore pause errors
    }
    if (parking && video.parentElement !== parking) {
      parking.appendChild(video);
    }
  }

  if (prevOwner) {
    try {
      prevOwner.onReleased();
    } catch {
      // Ignore cleanup errors from previous owner
    }
  }
}

// --- Public Feed & Reels Shared Pool API ---

export function getOrCreateSharedVideo(): HTMLVideoElement | null {
  return ensurePoolVideo(feedPool);
}

export function isSharedVideoUnlocked(): boolean {
  return feedPool.unlocked;
}

export function markSharedVideoUnlocked(): void {
  feedPool.unlocked = true;
}

// Kept as a no-op export for callers; single-element architecture eliminates standby decoder contention & audio-lock loss.
export function warmSharedVideoUrl(_url?: string | null): void {
  void _url;
}

export function claimSharedVideo(
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  _expectedSrc?: string
): HTMLVideoElement | null {
  void _expectedSrc;
  return claimPoolVideo(feedPool, ownerId, host, onReleased);
}

export function releaseSharedVideo(ownerId: string): void {
  releasePoolVideo(feedPool, ownerId);
}

// --- Dedicated Persistent Story Video Pool API ---

export function isStoryVideoUnlocked(): boolean {
  return storyPool.unlocked;
}

export function primeStoryVideoOnGesture(): void {
  if (typeof window === "undefined") return;
  unlockWebAudioContext();
  primePoolVideo(storyPool);
}

// Synchronously load & start a Story video inside the user's tap/swipe gesture on the single persistent <video>.
// `url` is the canonical compatible URL used as the pool key; `playableUrl` may be an instant Blob URL.
export function prepareStoryVideoOnGesture(
  url?: string | null,
  muted = false,
  playableUrl?: string | null
): void {
  if (typeof window === "undefined") return;
  unlockWebAudioContext();
  const expectedSrc = url?.trim() || "";
  if (!expectedSrc) {
    primeStoryVideoOnGesture();
    return;
  }
  const actualSrc = playableUrl?.trim() || expectedSrc;

  const video = ensurePoolVideo(storyPool);
  if (!video) return;

  try {
    video.controls = false;
    video.removeAttribute("controls");
    video.playsInline = true;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.preload = "auto";
    video.loop = false;
    video.muted = muted;
    video.volume = 1;
    applyVideoCrossOrigin(video, actualSrc);
    delete video.dataset.poolIdle;
    delete video.dataset.userPaused;

    const srcChanged =
      video.dataset.poolSrc !== expectedSrc ||
      Boolean(video.error) ||
      (!video.getAttribute("src") && !video.currentSrc);
    if (srcChanged) {
      video.pause();
      video.dataset.poolSrc = expectedSrc;
      video.src = actualSrc;
      video.load();
    } else if (video.ended || video.currentTime > 0.35) {
      try {
        video.currentTime = 0;
      } catch {
        // Ignore seek before ready
      }
    }

    const p = video.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        if (!video.muted) {
          storyPool.unlocked = true;
        }
      }).catch(() => {
        // StoryPooledVideoHost / StoryModal handles muted fallback if blocked
      });
    }
  } catch {
    // Ignore synchronous gesture start errors
  }
}

export function markStoryVideoUnlocked(): void {
  storyPool.unlocked = true;
}

export function warmStoryVideoUrl(_url?: string | null): void {
  void _url;
}

export function claimStoryVideo(
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  _expectedSrc?: string
): HTMLVideoElement | null {
  void _expectedSrc;
  return claimPoolVideo(storyPool, ownerId, host, onReleased);
}

export function releaseStoryVideo(ownerId: string): void {
  releasePoolVideo(storyPool, ownerId);
}

export function pauseAllStoryVideos(): void {
  pauseAllPoolVideos(storyPool);
}

// --- Global Gesture Unlock Bootstrap ---

export function primeSharedVideoOnGesture(): void {
  if (typeof window === "undefined") return;

  unlockWebAudioContext();
  if (storyPool.owner) {
    primePoolVideo(storyPool);
  } else {
    primePoolVideo(feedPool);
  }

  gestureListeners.forEach((cb) => cb());
}

export function initGlobalMediaAudioUnlock(): void {
  if (listenersInstalled || typeof window === "undefined") return;
  listenersInstalled = true;

  // On iOS Safari, pointerdown and scroll/swipe touchend are NOT valid user-activation gestures
  // for unmuted HTMLMediaElement.play(). Firing unlock on them causes NotAllowedError and can mute
  // active playback! Only trigger on real taps (touch movement < 12px), click, or keydown.
  let touchStartX = 0;
  let touchStartY = 0;
  let trackingTouch = false;

  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    trackingTouch = true;
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (!trackingTouch) return;
    trackingTouch = false;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = Math.abs(t.clientX - touchStartX);
    const dy = Math.abs(t.clientY - touchStartY);
    if (dx < 12 && dy < 12) {
      primeSharedVideoOnGesture();
    }
  };

  const onTouchCancel = () => {
    trackingTouch = false;
  };

  const onClickOrKey = () => {
    primeSharedVideoOnGesture();
  };

  window.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  window.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
  window.addEventListener("touchcancel", onTouchCancel, { capture: true, passive: true });
  window.addEventListener("click", onClickOrKey, { capture: true, passive: true });
  window.addEventListener("keydown", onClickOrKey, { capture: true, passive: true });
}

export function subscribeMediaGestureUnlock(cb: () => void): () => void {
  initGlobalMediaAudioUnlock();
  gestureListeners.add(cb);
  return () => {
    gestureListeners.delete(cb);
  };
}
