// Persistent 2-slot ping-pong <video> pools for iOS Safari / WebKit unmuted autoplay continuity
// and 0ms next-slide handoff across Reels, Home feed, and Stories.
//
// Why this matters on iOS WebKit/CoreMedia:
// 1. CoreMedia does NOT share HTTP cache with fetch() Range prefetches — only a real <video> element
//    can pre-buffer and pre-decode the next slide's H.264 stream.
// 2. Setting preload="auto" + load() alone on iOS often stops at HAVE_METADATA (readyState=1) until
//    play() is invoked. Performing a 1-frame muted pre-decode pulse (play -> pause at loadeddata/playing)
//    forces AVFoundation to spin up the hardware H.264 decoder and buffer 2-4s of the next slide so
//    swapping to slide N+1 starts in ~16ms with zero stutter.
// 3. Never deadlock standby warming on unlock state: always pre-buffer & pre-decode the standby slot
//    immediately, and unlock both slots during tap gestures whenever safe.

const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

const MOBILE_STANDBY_WARM_FALLBACK_MS = 260;

type PoolOwner = {
  id: string;
  onReleased: () => void;
};

interface TwoSlotPoolState {
  slots: [HTMLVideoElement | null, HTMLVideoElement | null];
  unlocked: [boolean, boolean];
  priming: [boolean, boolean];
  predecodeCleanups: [(() => void) | null, (() => void) | null];
  silentWavUnsupported: boolean;
  activeIdx: 0 | 1;
  owner: PoolOwner | null;
  pendingWarmUrl: string | null;
  warmDeferCleanup: (() => void) | null;
  parkingAttr: string;
  parkingHost: HTMLDivElement | null;
}

const feedPool: TwoSlotPoolState = {
  slots: [null, null],
  unlocked: [false, false],
  priming: [false, false],
  predecodeCleanups: [null, null],
  silentWavUnsupported: false,
  activeIdx: 0,
  owner: null,
  pendingWarmUrl: null,
  warmDeferCleanup: null,
  parkingAttr: "sharedVideoParking",
  parkingHost: null,
};

const storyPool: TwoSlotPoolState = {
  slots: [null, null],
  unlocked: [false, false],
  priming: [false, false],
  predecodeCleanups: [null, null],
  silentWavUnsupported: false,
  activeIdx: 0,
  owner: null,
  pendingWarmUrl: null,
  warmDeferCleanup: null,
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

// Desktop AmbientGlow reads video pixels via 2D Canvas (requiring CORS).
// Mobile/iOS disables AmbientGlow, so omitting crossOrigin lets AVFoundation/CoreMedia
// stream directly without WebKit CORS MediaResourceLoader overhead.
export function shouldUseVideoCrossOrigin(): boolean {
  return !isMobileVideoEnvironment();
}

export function applyVideoCrossOrigin(
  video: HTMLVideoElement,
  src?: string | null
): void {
  if (shouldUseVideoCrossOrigin() && src && src.startsWith("http")) {
    video.crossOrigin = "anonymous";
  } else {
    video.removeAttribute("crossorigin");
  }
}

function ensureParkingHost(pool: TwoSlotPoolState): HTMLDivElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (pool.parkingHost && document.body.contains(pool.parkingHost)) {
    return pool.parkingHost;
  }
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.dataset[pool.parkingAttr] = "true";
  // Keep parked videos inside the viewport with visibility:visible & opacity > 0 (2x2 behind page)
  // so iOS WebKit/CoreMedia actually honors preload="auto" and decodes the opening frame without
  // allocating full-screen Retina GPU backing layers.
  host.style.position = "fixed";
  host.style.left = "0";
  host.style.top = "0";
  host.style.width = "2px";
  host.style.height = "2px";
  host.style.opacity = "0.001";
  host.style.pointerEvents = "none";
  host.style.overflow = "hidden";
  host.style.zIndex = "-1";
  document.body.appendChild(host);
  pool.parkingHost = host;
  return host;
}

function createPooledVideo(pool: TwoSlotPoolState): HTMLVideoElement {
  const video = document.createElement("video");
  video.style.position = "absolute";
  video.style.inset = "0";
  video.style.width = "100%";
  video.style.height = "100%";
  video.style.objectFit = "cover";
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");
  video.setAttribute("controlslist", "nodownload");
  video.disablePictureInPicture = true;
  video.draggable = false;
  video.preload = "auto";
  video.muted = false;
  const host = ensureParkingHost(pool);
  if (host) host.appendChild(video);
  return video;
}

function ensurePoolSlot(pool: TwoSlotPoolState, idx: 0 | 1): HTMLVideoElement | null {
  if (typeof document === "undefined") return null;
  if (!pool.slots[idx]) {
    pool.slots[idx] = createPooledVideo(pool);
  }
  return pool.slots[idx];
}

function getStandbyIdx(activeIdx: 0 | 1): 0 | 1 {
  return activeIdx === 0 ? 1 : 0;
}

function clearSlotPredecode(pool: TwoSlotPoolState, idx: 0 | 1): void {
  const cleanup = pool.predecodeCleanups[idx];
  if (cleanup) {
    pool.predecodeCleanups[idx] = null;
    cleanup();
  }
}

function clearPendingWarmDefer(pool: TwoSlotPoolState): void {
  if (pool.warmDeferCleanup) {
    pool.warmDeferCleanup();
    pool.warmDeferCleanup = null;
  }
}

function hasActiveUnmutedPlayback(pool: TwoSlotPoolState): boolean {
  const active = pool.slots[pool.activeIdx];
  return Boolean(pool.owner && active && !active.paused && !active.muted);
}

function flushPendingWarm(pool: TwoSlotPoolState): void {
  if (!pool.pendingWarmUrl) return;
  const url = pool.pendingWarmUrl;
  warmPoolUrl(pool, url);
}

function primeSlotWithSilentWav(
  pool: TwoSlotPoolState,
  idx: 0 | 1,
  options: { allowWhileActivePlaying?: boolean } = {}
): void {
  if (pool.unlocked[idx] || pool.priming[idx] || pool.silentWavUnsupported) return;
  // Never disturb a slot that currently owns active playback
  if (pool.owner && pool.activeIdx === idx) return;
  // Avoid stealing iOS AVAudioSession from an actively playing unmuted video in this pool
  if (!options.allowWhileActivePlaying && isIOSWebKit() && hasActiveUnmutedPlayback(pool)) {
    return;
  }

  const video = ensurePoolSlot(pool, idx);
  if (!video) return;

  // Do not interrupt a standby slot that is already preloading/pre-decoded with a real upcoming URL
  if (video.dataset.poolSrc && video.dataset.poolIdle !== "1") {
    return;
  }

  pool.priming[idx] = true;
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
        pool.priming[idx] = false;
        pool.unlocked[idx] = true;
        if (!(pool.owner && pool.activeIdx === idx) && video.dataset.poolIdle === "1") {
          video.pause();
          try {
            video.currentTime = 0;
          } catch {
            // Ignore seek before ready
          }
        }
        flushPendingWarm(pool);
      }).catch((err: unknown) => {
        pool.priming[idx] = false;
        const errName =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: string }).name)
            : "";
        if (errName === "NotSupportedError") {
          pool.silentWavUnsupported = true;
          flushPendingWarm(pool);
        }
      });
    } else {
      pool.priming[idx] = false;
    }
  } catch {
    pool.priming[idx] = false;
  }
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
      }, 500);
    }
  } catch {
    // Ignore restricted AudioContext
  }
}

/**
 * Trigger a silent 1-frame pre-decode pulse on a parked iOS standby <video> so AVFoundation
 * initializes the hardware H.264 decoder and buffers the opening frames BEFORE the user swipes.
 * Never seeks back to 0 afterward (seeking flushes the iOS decode pipeline and adds 150-250ms).
 */
function kickStandbyPredecode(
  pool: TwoSlotPoolState,
  standbyIdx: 0 | 1,
  video: HTMLVideoElement,
  expectedSrc: string
): void {
  clearSlotPredecode(pool, standbyIdx);
  if (!isIOSWebKit()) return;

  let done = false;
  let pulseStarted = false;

  const isStillStandby = () =>
    !done &&
    pool.activeIdx !== standbyIdx &&
    !video.dataset.poolOwner &&
    video.dataset.poolSrc === expectedSrc &&
    video.dataset.poolIdle !== "1";

  const stopAndFinish = () => {
    if (done) return;
    done = true;
    cleanup();
    if (pool.activeIdx !== standbyIdx && !video.dataset.poolOwner) {
      try {
        video.pause();
        video.muted = true;
      } catch {
        // Ignore standby pause errors
      }
    }
  };

  const triggerPulse = () => {
    if (!isStillStandby() || pulseStarted) return;
    if (video.readyState >= 3 && video.videoWidth > 0) {
      stopAndFinish();
      return;
    }
    pulseStarted = true;
    try {
      video.muted = true;
      const p = video.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (!isStillStandby()) return;
          // Pause immediately on first decoded frame (keeping decode pipeline warm without seeking)
          if (video.readyState >= 2 && video.videoWidth > 0) {
            stopAndFinish();
          }
        }).catch(() => {
          stopAndFinish();
        });
      }
    } catch {
      stopAndFinish();
    }
  };

  const onFrameDecoded = () => {
    if (!isStillStandby()) {
      done = true;
      cleanup();
      return;
    }
    if (video.readyState >= 2 && video.videoWidth > 0) {
      stopAndFinish();
    }
  };

  const safetyTimer = window.setTimeout(stopAndFinish, 1400);

  const cleanup = () => {
    window.clearTimeout(safetyTimer);
    video.removeEventListener("loadedmetadata", triggerPulse);
    video.removeEventListener("loadeddata", onFrameDecoded);
    video.removeEventListener("playing", onFrameDecoded);
    video.removeEventListener("canplay", onFrameDecoded);
    video.removeEventListener("error", stopAndFinish);
    if (pool.predecodeCleanups[standbyIdx] === cleanup) {
      pool.predecodeCleanups[standbyIdx] = null;
    }
  };

  pool.predecodeCleanups[standbyIdx] = cleanup;
  video.addEventListener("loadedmetadata", triggerPulse);
  video.addEventListener("loadeddata", onFrameDecoded);
  video.addEventListener("playing", onFrameDecoded);
  video.addEventListener("canplay", onFrameDecoded);
  video.addEventListener("error", stopAndFinish);

  if (video.readyState >= 1) {
    triggerPulse();
  }
}

function executeStandbyWarm(pool: TwoSlotPoolState, expectedSrc: string): void {
  const activeVideo = pool.slots[pool.activeIdx];
  if (activeVideo && activeVideo.dataset.poolSrc === expectedSrc) {
    if (pool.pendingWarmUrl === expectedSrc) pool.pendingWarmUrl = null;
    return;
  }

  const standbyIdx = getStandbyIdx(pool.activeIdx);
  const standbyVideo = ensurePoolSlot(pool, standbyIdx);
  if (!standbyVideo) return;
  if (
    standbyVideo.dataset.poolSrc === expectedSrc &&
    standbyVideo.dataset.poolIdle !== "1"
  ) {
    if (pool.pendingWarmUrl === expectedSrc) pool.pendingWarmUrl = null;
    if (standbyVideo.readyState < 2) {
      kickStandbyPredecode(pool, standbyIdx, standbyVideo, expectedSrc);
    }
    return;
  }

  clearSlotPredecode(pool, standbyIdx);
  const parking = ensureParkingHost(pool);
  if (parking && standbyVideo.parentElement !== parking) {
    parking.appendChild(standbyVideo);
  }

  try {
    standbyVideo.pause();
    standbyVideo.muted = true;
    standbyVideo.playsInline = true;
    standbyVideo.setAttribute("playsinline", "true");
    standbyVideo.setAttribute("webkit-playsinline", "true");
    standbyVideo.preload = "auto";
    applyVideoCrossOrigin(standbyVideo, expectedSrc);
    delete standbyVideo.dataset.poolIdle;
    delete standbyVideo.dataset.userPaused;
    standbyVideo.dataset.poolSrc = expectedSrc;
    standbyVideo.src = expectedSrc;
    standbyVideo.load();
    if (pool.pendingWarmUrl === expectedSrc) pool.pendingWarmUrl = null;
    kickStandbyPredecode(pool, standbyIdx, standbyVideo, expectedSrc);
  } catch {
    // Ignore preload errors
  }
}

function warmPoolUrl(pool: TwoSlotPoolState, url?: string | null): void {
  if (typeof window === "undefined" || !url) return;
  const expectedSrc = url.trim();
  if (!expectedSrc) return;

  // Already active or already warmed in standby
  const activeVideo = pool.slots[pool.activeIdx];
  if (activeVideo && activeVideo.dataset.poolSrc === expectedSrc) {
    clearPendingWarmDefer(pool);
    if (pool.pendingWarmUrl === expectedSrc) pool.pendingWarmUrl = null;
    return;
  }

  const standbyIdx = getStandbyIdx(pool.activeIdx);
  const existingStandby = pool.slots[standbyIdx];
  if (
    existingStandby &&
    existingStandby.dataset.poolSrc === expectedSrc &&
    existingStandby.dataset.poolIdle !== "1"
  ) {
    clearPendingWarmDefer(pool);
    if (pool.pendingWarmUrl === expectedSrc) pool.pendingWarmUrl = null;
    return;
  }

  clearPendingWarmDefer(pool);
  pool.pendingWarmUrl = expectedSrc;

  // On mobile/iOS, protect the active slide's opening frame bandwidth briefly until readyState >= 2
  // (or at most 260ms), then IMMEDIATELY pre-buffer & pre-decode the next slide in standby.
  const shouldWaitForActiveBuffer =
    isMobileVideoEnvironment() &&
    Boolean(pool.owner) &&
    Boolean(activeVideo) &&
    Boolean(activeVideo?.dataset.poolSrc) &&
    activeVideo?.dataset.poolIdle !== "1" &&
    (activeVideo?.readyState ?? 0) < 2;

  if (shouldWaitForActiveBuffer && activeVideo) {
    let settled = false;
    const trigger = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (pool.pendingWarmUrl === expectedSrc) {
        executeStandbyWarm(pool, expectedSrc);
      }
    };
    const timer = window.setTimeout(trigger, MOBILE_STANDBY_WARM_FALLBACK_MS);
    const cleanup = () => {
      window.clearTimeout(timer);
      activeVideo.removeEventListener("canplay", trigger);
      activeVideo.removeEventListener("playing", trigger);
      activeVideo.removeEventListener("loadeddata", trigger);
      if (pool.warmDeferCleanup === cleanup) {
        pool.warmDeferCleanup = null;
      }
    };
    pool.warmDeferCleanup = cleanup;
    activeVideo.addEventListener("canplay", trigger, { once: true });
    activeVideo.addEventListener("playing", trigger, { once: true });
    activeVideo.addEventListener("loadeddata", trigger, { once: true });
    return;
  }

  executeStandbyWarm(pool, expectedSrc);
}

function claimPoolVideo(
  pool: TwoSlotPoolState,
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  expectedSrc?: string
): HTMLVideoElement | null {
  const normalizedSrc = expectedSrc?.trim() || "";

  if (pool.owner && pool.owner.id !== ownerId) {
    const prev = pool.owner;
    pool.owner = null;
    try {
      prev.onReleased();
    } catch {
      // Ignore cleanup errors from previous owner
    }
  }

  const standbyIdx = getStandbyIdx(pool.activeIdx);
  const standbyVideo = pool.slots[standbyIdx];
  const prevActive = pool.slots[pool.activeIdx];

  // Ping-pong swap: ALWAYS promote standby when it already holds the exact requested URL.
  // Never throw away a pre-buffered/pre-decoded standby video just to chase unlock state.
  if (
    normalizedSrc &&
    standbyVideo &&
    standbyVideo.dataset.poolSrc === normalizedSrc &&
    standbyVideo.dataset.poolIdle !== "1"
  ) {
    clearPendingWarmDefer(pool);
    clearSlotPredecode(pool, standbyIdx);
    if (prevActive) {
      try {
        prevActive.pause();
        prevActive.muted = true;
      } catch {
        // Ignore pause error
      }
      delete prevActive.dataset.poolOwner;
      const parking = ensureParkingHost(pool);
      if (parking && prevActive.parentElement !== parking) {
        parking.appendChild(prevActive);
      }
    }
    pool.activeIdx = standbyIdx;
  } else {
    clearSlotPredecode(pool, pool.activeIdx);
  }

  const video = ensurePoolSlot(pool, pool.activeIdx);
  if (!video) return null;

  pool.owner = { id: ownerId, onReleased };
  video.dataset.poolOwner = ownerId;
  delete video.dataset.poolIdle;
  delete video.dataset.userPaused;

  const otherSlot = pool.slots[getStandbyIdx(pool.activeIdx)];
  if (otherSlot) {
    delete otherSlot.dataset.poolOwner;
    if (!otherSlot.paused || !otherSlot.muted) {
      try {
        otherSlot.pause();
        otherSlot.muted = true;
      } catch {
        // Ignore standby pause errors
      }
    }
  }

  if (video.parentElement !== host) {
    host.appendChild(video);
  }
  return video;
}

function releasePoolVideo(pool: TwoSlotPoolState, ownerId: string): void {
  if (!pool.owner || pool.owner.id !== ownerId) return;
  pool.owner = null;
  clearPendingWarmDefer(pool);
  const activeVideo = pool.slots[pool.activeIdx];
  if (activeVideo) {
    delete activeVideo.dataset.poolOwner;
    delete activeVideo.dataset.userPaused;
    try {
      activeVideo.pause();
      activeVideo.muted = true;
    } catch {
      // Ignore pause errors
    }

    const parking = ensureParkingHost(pool);
    if (parking && activeVideo.parentElement !== parking) {
      parking.appendChild(activeVideo);
    }
  }

  const standbyVideo = pool.slots[getStandbyIdx(pool.activeIdx)];
  if (standbyVideo && (!standbyVideo.paused || !standbyVideo.muted)) {
    delete standbyVideo.dataset.poolOwner;
    try {
      standbyVideo.pause();
      standbyVideo.muted = true;
    } catch {
      // Ignore pause errors
    }
  }
}

function pauseAllPoolVideos(pool: TwoSlotPoolState): void {
  const prevOwner = pool.owner;
  pool.owner = null;
  clearPendingWarmDefer(pool);
  clearSlotPredecode(pool, 0);
  clearSlotPredecode(pool, 1);
  const parking = ensureParkingHost(pool);

  for (const slot of pool.slots) {
    if (!slot) continue;
    delete slot.dataset.poolOwner;
    delete slot.dataset.userPaused;
    try {
      slot.pause();
      slot.muted = true;
    } catch {
      // Ignore pause errors
    }
    if (parking && slot.parentElement !== parking) {
      parking.appendChild(slot);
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
  return ensurePoolSlot(feedPool, feedPool.activeIdx);
}

export function isSharedVideoUnlocked(): boolean {
  return feedPool.unlocked[feedPool.activeIdx];
}

export function markSharedVideoUnlocked(): void {
  feedPool.unlocked[feedPool.activeIdx] = true;
  flushPendingWarm(feedPool);
}

export function warmSharedVideoUrl(url?: string | null): void {
  warmPoolUrl(feedPool, url);
}

export function claimSharedVideo(
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  expectedSrc?: string
): HTMLVideoElement | null {
  return claimPoolVideo(feedPool, ownerId, host, onReleased, expectedSrc);
}

export function releaseSharedVideo(ownerId: string): void {
  releasePoolVideo(feedPool, ownerId);
}

// --- Dedicated Persistent Story Video Pool API ---

export function isStoryVideoUnlocked(): boolean {
  return storyPool.unlocked[storyPool.activeIdx];
}

export function primeStoryVideoOnGesture(): void {
  if (typeof window === "undefined") return;
  unlockWebAudioContext();
  primeSlotWithSilentWav(storyPool, 0);
  primeSlotWithSilentWav(storyPool, 1);
}

// Synchronously load & start a prefetched Story's video inside the user's tap gesture
// before React finishes committing StoryModal, while keeping the standby slot ready for slide N+1.
export function prepareStoryVideoOnGesture(
  url?: string | null,
  muted = false
): void {
  if (typeof window === "undefined") return;
  unlockWebAudioContext();
  const expectedSrc = url?.trim() || "";
  if (!expectedSrc) {
    primeStoryVideoOnGesture();
    return;
  }

  const standbyIdx = getStandbyIdx(storyPool.activeIdx);
  const existingStandby = storyPool.slots[standbyIdx];
  if (
    existingStandby &&
    existingStandby.dataset.poolSrc === expectedSrc &&
    existingStandby.dataset.poolIdle !== "1"
  ) {
    clearSlotPredecode(storyPool, standbyIdx);
    const prevActive = storyPool.slots[storyPool.activeIdx];
    if (prevActive) {
      try {
        prevActive.pause();
        prevActive.muted = true;
      } catch {
        // Ignore pause errors
      }
      delete prevActive.dataset.poolOwner;
      const parking = ensureParkingHost(storyPool);
      if (parking && prevActive.parentElement !== parking) {
        parking.appendChild(prevActive);
      }
    }
    storyPool.activeIdx = standbyIdx;
  }

  const targetIdx = storyPool.activeIdx;
  const otherIdx = getStandbyIdx(targetIdx);

  // Prime standby slot first (if empty) so the real Story video below wins iOS AudioSession focus
  primeSlotWithSilentWav(storyPool, otherIdx, { allowWhileActivePlaying: true });

  const video = ensurePoolSlot(storyPool, targetIdx);
  if (!video) return;

  try {
    video.playsInline = true;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.preload = "auto";
    video.loop = false;
    video.muted = muted;
    video.volume = 1;
    applyVideoCrossOrigin(video, expectedSrc);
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

    const p = video.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        if (!video.muted) {
          storyPool.unlocked[targetIdx] = true;
          flushPendingWarm(storyPool);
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
  storyPool.unlocked[storyPool.activeIdx] = true;
  flushPendingWarm(storyPool);
}

export function warmStoryVideoUrl(url?: string | null): void {
  warmPoolUrl(storyPool, url);
}

export function claimStoryVideo(
  ownerId: string,
  host: HTMLElement,
  onReleased: () => void,
  expectedSrc?: string
): HTMLVideoElement | null {
  return claimPoolVideo(storyPool, ownerId, host, onReleased, expectedSrc);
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
  // Scope priming so active Story playback is never interrupted by hidden feed slots and vice versa.
  const storyActive = Boolean(storyPool.owner);
  if (storyActive) {
    primeSlotWithSilentWav(storyPool, 0);
    primeSlotWithSilentWav(storyPool, 1);
  } else {
    primeSlotWithSilentWav(feedPool, 0);
    primeSlotWithSilentWav(feedPool, 1);
  }

  gestureListeners.forEach((cb) => cb());
}

export function initGlobalMediaAudioUnlock(): void {
  if (listenersInstalled || typeof window === "undefined") return;
  listenersInstalled = true;

  const onGesture = () => {
    primeSharedVideoOnGesture();
  };

  window.addEventListener("touchend", onGesture, { capture: true, passive: true });
  window.addEventListener("pointerdown", onGesture, { capture: true, passive: true });
  window.addEventListener("click", onGesture, { capture: true, passive: true });
  window.addEventListener("keydown", onGesture, { capture: true, passive: true });
}

export function subscribeMediaGestureUnlock(cb: () => void): () => void {
  initGlobalMediaAudioUnlock();
  gestureListeners.add(cb);
  return () => {
    gestureListeners.delete(cb);
  };
}
