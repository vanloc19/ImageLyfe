import { initGlobalMediaAudioUnlock } from "@/utils/iosVideoPool";
import { initGlobalCallMediaGuard } from "@/utils/callMediaLock";
import { suspendMediaPrefetch, pumpMediaPrefetch } from "@/utils/mediaPrefetch";

// Global mute & volume preference: default UNMUTED so videos play with sound whenever browser policy allows
let globalMuted = false;
let globalVolume = 1;
const muteListeners = new Set<(muted: boolean) => void>();
const volumeListeners = new Set<(vol: number) => void>();

if (typeof window !== "undefined") {
  initGlobalMediaAudioUnlock();
  initGlobalCallMediaGuard();
}

export interface ModalPlaybackState {
  postId?: string;
  slideIndex?: number;
  src: string;
  currentTime: number;
}

// Exclusive video playback & modal audio coordinator (guarantees only 1 video plays at a time)
let activePlayingVideo: HTMLVideoElement | null = null;
let modalLockCount = 0;
let modalPrefetchRelease: (() => void) | null = null;
let activeModalPlayback: ModalPlaybackState | null = null;
let lastModalVideoState: ModalPlaybackState | null = null;
const modalLockListeners = new Set<(locked: boolean) => void>();
const modalSyncListeners = new Set<(state: ModalPlaybackState) => void>();

export function getGlobalMutedState(): boolean {
  return globalMuted;
}

export function getGlobalVolumeState(): number {
  return globalVolume;
}

export function subscribeGlobalMute(listener: (muted: boolean) => void) {
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

export function subscribeGlobalVolume(listener: (vol: number) => void) {
  volumeListeners.add(listener);
  return () => {
    volumeListeners.delete(listener);
  };
}

export function subscribeModalLock(listener: (locked: boolean) => void) {
  modalLockListeners.add(listener);
  return () => {
    modalLockListeners.delete(listener);
  };
}

export function subscribeModalSync(
  listener: (state: ModalPlaybackState) => void,
) {
  modalSyncListeners.add(listener);
  return () => {
    modalSyncListeners.delete(listener);
  };
}

export function emitModalSync(state: ModalPlaybackState): void {
  lastModalVideoState = state;
  activeModalPlayback = state;
  modalSyncListeners.forEach((cb) => cb(state));
}

export function isVideoModalLocked(): boolean {
  return modalLockCount > 0;
}

export function acquireVideoModalLock(): void {
  const firstLock = modalLockCount === 0;
  modalLockCount += 1;
  if (firstLock) {
    modalPrefetchRelease = suspendMediaPrefetch();
    modalLockListeners.forEach((cb) => cb(true));
  }
  if (activePlayingVideo && !activePlayingVideo.srcObject && !activePlayingVideo.dataset.modalPlayer) {
    activePlayingVideo.pause();
    activePlayingVideo.muted = true;
  }
  if (typeof document !== "undefined") {
    document.querySelectorAll("video").forEach((video) => {
      if (video.srcObject || video.dataset.modalPlayer === "true" || video.closest('[role="dialog"],dialog[open]')) return;
      if (!video.paused) video.pause();
      video.muted = true;
    });
  }
}

export function releaseVideoModalLock(syncState?: ModalPlaybackState): void {
  if (syncState) {
    lastModalVideoState = syncState;
  } else if (activeModalPlayback) {
    lastModalVideoState = activeModalPlayback;
  }
  activeModalPlayback = null;
  const wasLocked = modalLockCount > 0;
  modalLockCount = Math.max(0, modalLockCount - 1);
  const isLocked = modalLockCount > 0;
  if (wasLocked && !isLocked) {
    modalPrefetchRelease?.();
    modalPrefetchRelease = null;
  }
  if (wasLocked && !isLocked) {
    if (typeof document !== "undefined") {
      document.querySelectorAll('video[data-modal-player="true"]').forEach((el) => {
        const video = el as HTMLVideoElement;
        if (!video.paused) video.pause();
        video.muted = true;
      });
    }
    modalLockListeners.forEach((cb) => cb(false));
    pumpMediaPrefetch();
  }
}

export function registerExclusiveVideoPlay(videoEl: HTMLVideoElement): void {
  if (
    activePlayingVideo &&
    activePlayingVideo !== videoEl &&
    !activePlayingVideo.paused
  ) {
    activePlayingVideo.pause();
  }
  activePlayingVideo = videoEl;
}

export function getActivePlayingVideo(): HTMLVideoElement | null {
  return activePlayingVideo;
}

export function clearActivePlayingVideo(videoEl: HTMLVideoElement): void {
  if (activePlayingVideo === videoEl) {
    activePlayingVideo = null;
  }
}

export function setActiveModalPlayback(
  state: ModalPlaybackState | null,
): void {
  activeModalPlayback = state;
}

export function consumeLastModalVideoState(): ModalPlaybackState | null {
  const state = lastModalVideoState;
  lastModalVideoState = null;
  return state;
}

export function peekLastModalVideoState(): ModalPlaybackState | null {
  return lastModalVideoState;
}

// Mobile video overlay -> Home feed: the time the feed player resumes from when it re-claims.
let feedResume: { postId: string; src: string; currentTime: number } | null = null;

export function setFeedResume(state: NonNullable<typeof feedResume>): void {
  feedResume = state;
}

export function takeFeedResume(postId: string | undefined, src: string): number | null {
  if (!feedResume || feedResume.postId !== postId || feedResume.src !== src) return null;
  const { currentTime } = feedResume;
  feedResume = null;
  return currentTime;
}

export function setGlobalMutedState(nextMuted: boolean): void {
  globalMuted = nextMuted;
  muteListeners.forEach((cb) => cb(nextMuted));
}

export function setGlobalVolumeState(nextVol: number): void {
  globalVolume = Math.max(0, Math.min(1, nextVol));
  volumeListeners.forEach((cb) => cb(globalVolume));
}
