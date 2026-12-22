"use client";

import React from "react";
import {
  applyVideoCrossOrigin,
  claimStoryVideo,
  isIOSWebKit,
  isStoryVideoUnlocked,
  markStoryVideoUnlocked,
  releaseStoryVideo,
} from "@/utils/iosVideoPool";
import { isActiveCallMediaLocked } from "@/utils/callMediaLock";

export interface StoryPooledVideoHostProps {
  storyId: string;
  src: string;
  poster?: string;
  muted: boolean;
  autoPlay?: boolean;
  fitClass: string;
  setVideoRef: React.Dispatch<React.SetStateAction<HTMLVideoElement | null>>;
  onLoadedMetadata: (video: HTMLVideoElement) => void;
  onEnded: () => void;
}

export function StoryPooledVideoHost({
  storyId,
  src,
  poster,
  muted,
  autoPlay = true,
  fitClass,
  setVideoRef,
  onLoadedMetadata,
  onEnded,
}: StoryPooledVideoHostProps) {
  const hostRef = React.useRef<HTMLDivElement | null>(null);
  const onLoadedMetadataRef = React.useRef(onLoadedMetadata);
  onLoadedMetadataRef.current = onLoadedMetadata;
  const onEndedRef = React.useRef(onEnded);
  onEndedRef.current = onEnded;
  const setVideoRefRef = React.useRef(setVideoRef);
  setVideoRefRef.current = setVideoRef;
  const fitClassRef = React.useRef(fitClass);
  fitClassRef.current = fitClass;
  const mutedRef = React.useRef(muted);
  mutedRef.current = muted;
  const autoPlayRef = React.useRef(autoPlay);
  autoPlayRef.current = autoPlay;
  const videoNodeRef = React.useRef<HTMLVideoElement | null>(null);

  React.useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !src) return;

    const ownerId = `story:${storyId}`;
    let disposed = false;

    const handleReleased = () => {
      if (disposed) return;
      disposed = true;
      const active = videoNodeRef.current;
      if (active) {
        try {
          active.pause();
          active.muted = true;
        } catch {
          // Ignore pause errors
        }
      }
      videoNodeRef.current = null;
      setVideoRefRef.current((prev) => (prev === video ? null : prev));
    };

    const video = claimStoryVideo(ownerId, host, handleReleased, src);
    if (!video) return;
    videoNodeRef.current = video;

    video.className = `relative z-[1] w-full h-full ${fitClassRef.current} select-none pointer-events-none`;
    video.style.visibility = "visible";
    video.controls = false;
    video.setAttribute(
      "controlsList",
      "nodownload noplaybackrate noremoteplayback",
    );
    video.disablePictureInPicture = true;
    video.setAttribute("disableRemotePlayback", "true");
    video.draggable = false;
    video.playsInline = true;
    video.setAttribute("playsinline", "true");
    video.setAttribute("webkit-playsinline", "true");
    video.preload = "auto";
    video.loop = false;
    // Skip iOS Safari's NotAllowedError rejection delay when this pool slot isn't gesture-unlocked yet
    const startMuted =
      mutedRef.current || (isIOSWebKit() && !isStoryVideoUnlocked());
    video.muted = startMuted;
    video.volume = 1;
    // StoryViewer renders a dedicated <img> poster directly beneath this host,
    // so omit video.poster to prevent iOS Safari from double-decoding poster frames on swap.
    video.removeAttribute("poster");
    void poster;
    applyVideoCrossOrigin(video, src);

    const handleMeta = () => {
      if (disposed) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        onLoadedMetadataRef.current(video);
      }
    };
    const handleEnded = () => {
      if (disposed) return;
      onEndedRef.current();
    };

    video.addEventListener("loadedmetadata", handleMeta);
    video.addEventListener("ended", handleEnded);

    const srcChanged =
      video.dataset.poolSrc !== src ||
      Boolean(video.error) ||
      (!video.getAttribute("src") && !video.currentSrc);
    if (srcChanged) {
      video.pause();
      video.dataset.poolSrc = src;
      video.src = src;
      video.load();
    } else {
      if (video.ended || video.currentTime > 0.4) {
        try {
          video.currentTime = 0;
        } catch {
          // Ignore seek before ready
        }
      }
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        onLoadedMetadataRef.current(video);
      }
    }

    // Start playback immediately before paint instead of waiting for a second StoryModal render+effect cycle.
    // StoryModal's effect still attaches buffering/policy-mute fallback listeners cleanly.
    if (autoPlayRef.current && video.paused && !isActiveCallMediaLocked()) {
      const p = video.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          if (disposed || video.dataset.poolOwner !== ownerId) {
            try {
              video.pause();
              video.muted = true;
            } catch {
              // Ignore stale pause errors
            }
            return;
          }
          if (!video.muted) {
            markStoryVideoUnlocked();
          }
        }).catch(() => {
          // StoryModal effect handles NotAllowedError muted fallback & UI sync
        });
      }
    }

    setVideoRefRef.current(video);

    return () => {
      disposed = true;
      video.removeEventListener("loadedmetadata", handleMeta);
      video.removeEventListener("ended", handleEnded);
      try {
        video.pause();
        video.muted = true;
      } catch {
        // Ignore pause errors
      }
      videoNodeRef.current = null;
      releaseStoryVideo(ownerId);
      setVideoRefRef.current((prev) => (prev === video ? null : prev));
    };
  }, [storyId, src, poster]);

  React.useEffect(() => {
    const video = videoNodeRef.current;
    if (video) {
      video.className = `relative z-[1] w-full h-full ${fitClass} select-none pointer-events-none`;
    }
  }, [fitClass]);

  return (
    <div
      ref={hostRef}
      className="relative z-[1] w-full h-full select-none pointer-events-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    />
  );
}
