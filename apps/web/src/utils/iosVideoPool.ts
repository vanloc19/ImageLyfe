// Feed/Reels and Story each have one playback owner and at most one paused standby.

export const SILENT_WAV_DATA_URI =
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
  standby?: HTMLVideoElement;
  handoffTimer?: ReturnType<typeof setTimeout>;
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

export function isMobileVideoEnvironment(): boolean {
  return typeof window !== "undefined" && window.innerWidth <= 768;
}

export function requiresMediaGestureElement(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  // WebKit grants native sound to the tapped element, not its replacement.
  return /AppleWebKit\//.test(ua) && !/(?:Chrome|Chromium|Edg|OPR)\//.test(ua);
}

// ImageLyfe's three R2 buckets now return Access-Control-Allow-Origin for
// imagelyfe.vercel.app and localhost:3000. Keep their public origins in
// NEXT_PUBLIC_MEDIA_ORIGINS so only those verified R2 hosts enter CORS mode;
// an arbitrary pub-*.r2.dev bucket may still omit ACAO, and setting
// crossOrigin="anonymous" on a non-CORS response can make desktop browsers
// reject playback entirely.
const mediaOrigins = (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || "")
  .split(",")
  .flatMap((origin) => {
    try {
      return [new URL(origin.trim())];
    } catch {
      return [];
    }
  });
const CORS_MEDIA_HOSTS = new Set(mediaOrigins.map(url => url.hostname));

// Chromium can stall moving frames when switching from muted to native audio.
// Only CORS-readable media can use Web Audio, and the binding is permanent.
let videoAudioContext: AudioContext | undefined;
const routedVideos = new WeakMap<HTMLVideoElement, { source: MediaElementAudioSourceNode; connected: boolean }>();

export function canRouteVideoAudio(src: string): boolean {
  // A foreground player can start while its dialog suspends background preloads.
  if (!src || typeof window === "undefined" || requiresMediaGestureElement() || !supportsVideoPreload() || !window.AudioContext) return false;
  try {
    const url = new URL(src, window.location.href);
    if (url.protocol === "blob:") return url.origin === window.location.origin;
    return (url.protocol === "https:" || url.protocol === "http:") &&
      (url.origin === window.location.origin || mediaOrigins.some(o => o.origin === url.origin));
  } catch {
    return false;
  }
}

export function prepareVideoAudio(video: HTMLVideoElement): void {
  if (video.crossOrigin !== "anonymous" || !canRouteVideoAudio(video.src)) return;
  try {
    videoAudioContext ??= new window.AudioContext();
    if (videoAudioContext.state !== "running") return;
    const route = routedVideos.get(video);
    if (route) {
      if (!route.connected) {
        route.source.connect(videoAudioContext.destination);
        route.connected = true;
      }
    } else if (video.paused) {
      // Bind before the first play, including while metadata is still loading.
      const source = videoAudioContext.createMediaElementSource(video);
      source.connect(videoAudioContext.destination);
      routedVideos.set(video, { source, connected: true });
    }
  } catch {
    // A restricted browser or a player already bound elsewhere keeps its own output.
  }
}

export function releaseVideoAudio(video: HTMLVideoElement): void {
  const route = routedVideos.get(video);
  if (!route?.connected) return;
  route.source.disconnect();
  route.connected = false;
}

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
  src?: string | null,
  routeAudio = false,
): void {
  if (routeAudio || (shouldUseVideoCrossOrigin(src) && src?.startsWith("http"))) {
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
  // Full size, not 1px: iOS keeps painting a parked video at its old size for a moment
  // after it is moved into a slide, which looks like a small frame zooming up.
  host.style.width = "100%";
  host.style.height = "100%";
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
  if (pool.unlocked || pool.priming || pool.silentWavUnsupported || pool.handoffTimer !== undefined) return;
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

let standbyPaused = false;
export function pauseStandby(paused: boolean): void {
  standbyPaused = paused;
  if (paused) {
    clearStandby(feedPool);
    clearStandby(storyPool);
  }
}

// One Home rule for every phone: the first single-video post within four posts below.
export function findNextSingleVideoPost<
  T extends { type?: string; fileUrl?: string; media?: unknown[] },
>(posts: T[], index: number): T | undefined {
  return posts.slice(index + 1, index + 5).find(
    (post) => post.type === "video" && post.fileUrl && (post.media?.length ?? 0) <= 1,
  );
}

export function canPreloadNextVideo(): boolean {
  return !standbyPaused && supportsVideoPreload();
}

export function supportsVideoPreload(): boolean {
  if (!isMobileVideoEnvironment() || typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  return !connection?.saveData && connection?.effectiveType !== "slow-2g";
}

function emptyVideo(video: HTMLVideoElement): void {
  video.removeAttribute("src");
  video.load();
  delete video.dataset.poolSrc;
}

function clearStandby(pool: SingleSlotPoolState): void {
  const video = pool.standby;
  if (!video) return;
  pool.standby = undefined;
  emptyVideo(video);
  video.remove();
}

function warmPoolVideo(pool: SingleSlotPoolState, url?: string | null, routeEmbeddedAudio = false): void {
  if (!url || !canPreloadNextVideo() || url === pool.video?.dataset.poolSrc) {
    clearStandby(pool);
    return;
  }
  if (typeof document === "undefined") return;
  // ponytail: keep one forward candidate per pool; distant jumps stream normally.
  const video = pool.standby ?? (pool.standby = createPooledVideo(pool));
  if (video.dataset.poolSrc === url && !video.error) return;
  video.muted = true;
  video.preload = "auto";
  applyVideoCrossOrigin(video, url, routeEmbeddedAudio && canRouteVideoAudio(url));
  video.dataset.poolSrc = url;
  video.src = url;
  video.load();
}

function promoteStandby(pool: SingleSlotPoolState, expectedSrc?: string): void {
  const standby = pool.standby;
  // Reuse an in-flight request too; the player separately gates frame visibility.
  if (!standby || !canPreloadNextVideo() || standby.dataset.poolSrc !== expectedSrc || standby.error) return;
  // WebKit grants sound to the original element. Warm the URL, not a replacement player.
  if (pool.video && requiresMediaGestureElement()) {
    clearStandby(pool);
    return;
  }
  if (pool.owner) pauseAllPoolVideos(pool);
  pool.standby = undefined;
  discardPoolVideo(pool);
  pool.video = standby;
}

function discardPoolVideo(pool: SingleSlotPoolState): void {
  const outgoing = pool.video;
  if (!outgoing) return;
  pool.video = null;
  outgoing.pause();
  releaseVideoAudio(outgoing);
  outgoing.removeAttribute("src");
  outgoing.load();
  outgoing.remove();
  delete outgoing.dataset.poolOwner;
}

function videoForSource(pool: SingleSlotPoolState, expectedSrc: string | undefined, routeAudio: boolean) {
  // A MediaElementSource cannot be detached to restore native output.
  if (pool.video && routedVideos.has(pool.video) &&
      (pool.video.dataset.poolSrc !== expectedSrc || !routeAudio)) {
    discardPoolVideo(pool);
  }
  return ensurePoolVideo(pool);
}

function claimPoolVideo(
  pool: SingleSlotPoolState,
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  expectedSrc?: string,
  routeAudio = false,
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

  if (!pool.owner) promoteStandby(pool, expectedSrc);
  const video = videoForSource(pool, expectedSrc, routeAudio);
  if (!video) return null;

  endHandoff(pool);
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
  // The next player takes this element over while it is still playing.
  if (pool.handoffTimer !== undefined) return;
  // A player that re-runs its claim releases and reclaims in one commit; let that happen first.
  if (pool === feedPool && !video.paused && requiresMediaGestureElement()) {
    queueMicrotask(() => {
      if (!pool.owner && pool.video === video) parkVideo(pool, video);
    });
  } else {
    parkVideo(pool, video);
  }
}

function parkVideo(pool: SingleSlotPoolState, video: HTMLVideoElement): void {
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

function endHandoff(pool: SingleSlotPoolState): void {
  clearTimeout(pool.handoffTimer);
  pool.handoffTimer = undefined;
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

export function isSharedVideoStandby(media: HTMLMediaElement): boolean {
  return media === feedPool.standby;
}

export function getOrCreateSharedVideo(): HTMLVideoElement | null {
  return ensurePoolVideo(feedPool);
}

export function isSharedVideoUnlocked(): boolean {
  return feedPool.unlocked;
}

export function markSharedVideoUnlocked(): void {
  feedPool.unlocked = true;
}

export function warmSharedVideoUrl(url?: string | null, routeEmbeddedAudio = false): void {
  warmPoolVideo(feedPool, url, routeEmbeddedAudio);
}

export function claimSharedVideo(
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  expectedSrc?: string,
  routeAudio = false,
): HTMLVideoElement | null {
  return claimPoolVideo(feedPool, ownerId, host, onReleased, expectedSrc, routeAudio);
}

export function releaseSharedVideo(ownerId: string): void {
  releasePoolVideo(feedPool, ownerId);
}

// Opening Reels from Home: on iOS, pausing, muting or parking the playing element (then seeking
// it) leaves it without picture or sound until the clip loops, so keep it running until claimed.
export function holdSharedVideoForHandoff(src: string): void {
  const video = feedPool.video;
  if (!requiresMediaGestureElement() || !video || video.paused || video.dataset.poolSrc !== src) return;
  endHandoff(feedPool);
  feedPool.handoffTimer = setTimeout(() => {
    feedPool.handoffTimer = undefined;
    if (!feedPool.owner && feedPool.video) parkVideo(feedPool, feedPool.video);
  }, 4000);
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

// Start the first Story synchronously during the opening gesture.
export function prepareStoryVideoOnGesture(url?: string | null, muted = false): void {
  if (typeof window === "undefined") return;
  unlockWebAudioContext();
  const expectedSrc = url?.trim() || "";
  if (!expectedSrc) {
    primeStoryVideoOnGesture();
    return;
  }
  const routeAudio = !muted && canRouteVideoAudio(expectedSrc);

  promoteStandby(storyPool, expectedSrc);
  const video = videoForSource(storyPool, expectedSrc, routeAudio);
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
    applyVideoCrossOrigin(video, expectedSrc, routeAudio);
    delete video.dataset.poolIdle;
    delete video.dataset.userPaused;

    const srcChanged =
      video.dataset.poolSrc !== expectedSrc ||
      Boolean(video.error) ||
      (!video.getAttribute("src") && !video.currentSrc);
    if (srcChanged) {
      video.pause();
      video.dataset.poolSrc = expectedSrc;
      video.src = expectedSrc;
      video.load();
    } else if (video.ended || video.currentTime > 0.35) {
      try {
        video.currentTime = 0;
      } catch {
        // Ignore seek before ready
      }
    }

    if (routeAudio) prepareVideoAudio(video);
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

export function warmStoryVideoUrl(url?: string | null, routeEmbeddedAudio = false): void {
  warmPoolVideo(storyPool, url, routeEmbeddedAudio);
}

export function isStoryVideoStandby(media: HTMLMediaElement): boolean {
  return media === storyPool.standby;
}

export function claimStoryVideo(
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  expectedSrc?: string,
  routeAudio = false,
): HTMLVideoElement | null {
  return claimPoolVideo(storyPool, ownerId, host, onReleased, expectedSrc, routeAudio);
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

  // The Reel context already provides the gesture unlock; don't prime a second one.
  if (videoAudioContext?.state === "suspended") void videoAudioContext.resume().catch(() => {});
  else if (!videoAudioContext) unlockWebAudioContext();
  const pool = storyPool.owner ? storyPool : feedPool;
  primePoolVideo(pool);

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
