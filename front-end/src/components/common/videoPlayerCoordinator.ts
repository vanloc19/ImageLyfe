import { initGlobalMediaAudioUnlock } from "@/utils/iosVideoPool";
import { initGlobalCallMediaGuard } from "@/utils/callMediaLock";

// Global mute & volume preference: default UNMUTED so videos play with sound whenever browser policy allows
let globalMuted = false;
let globalVolume = 1;
const muteListeners = new Set<(muted: boolean) => void>();
const volumeListeners = new Set<(vol: number) => void>();

if (typeof window !== "undefined") {
  initGlobalMediaAudioUnlock();
  initGlobalCallMediaGuard();
}

// Exclusive video playback & modal audio coordinator (guarantees only 1 video plays at a time)
let activePlayingVideo: HTMLVideoElement | null = null;
let modalLockCount = 0;
let activeModalPlayback: { src: string; currentTime: number } | null = null;
let lastModalVideoState: { src: string; currentTime: number } | null = null;
const modalLockListeners = new Set<(locked: boolean) => void>();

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

export function isVideoModalLocked(): boolean {
  return modalLockCount > 0;
}

export function acquireVideoModalLock(): void {
  modalLockCount += 1;
  if (activePlayingVideo && !activePlayingVideo.dataset.modalPlayer) {
    activePlayingVideo.pause();
  }
  modalLockListeners.forEach((cb) => cb(modalLockCount > 0));
}

export function releaseVideoModalLock(syncState?: {
  src: string;
  currentTime: number;
}): void {
  if (syncState) {
    lastModalVideoState = syncState;
  } else if (activeModalPlayback) {
    lastModalVideoState = activeModalPlayback;
  }
  activeModalPlayback = null;
  modalLockCount = Math.max(0, modalLockCount - 1);
  modalLockListeners.forEach((cb) => cb(modalLockCount > 0));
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
  state: { src: string; currentTime: number } | null,
): void {
  activeModalPlayback = state;
}

export function consumeLastModalVideoState(): {
  src: string;
  currentTime: number;
} | null {
  const state = lastModalVideoState;
  lastModalVideoState = null;
  return state;
}

export function peekLastModalVideoState(): {
  src: string;
  currentTime: number;
} | null {
  return lastModalVideoState;
}

export function setGlobalMutedState(nextMuted: boolean): void {
  globalMuted = nextMuted;
  muteListeners.forEach((cb) => cb(nextMuted));
}

export function setGlobalVolumeState(nextVol: number): void {
  globalVolume = Math.max(0, Math.min(1, nextVol));
  volumeListeners.forEach((cb) => cb(globalVolume));
}
