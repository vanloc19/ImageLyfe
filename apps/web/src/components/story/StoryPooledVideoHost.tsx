"use client";

import React from "react";
import {
  applyVideoCrossOrigin,
  canRouteVideoAudio,
  claimStoryVideo,
  markStoryVideoUnlocked,
  prepareVideoAudio,
  releaseStoryVideo,
} from "@/utils/iosVideoPool";
import { isActiveCallMediaLocked } from "@/utils/callMediaLock";

export interface StoryPooledVideoHostProps {
  storyId: string;
  src: string;
  poster?: string;
  muted: boolean;
  routeEmbeddedAudio: boolean;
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
  routeEmbeddedAudio,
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
  const [frameReady, setFrameReady] = React.useState(false);

  React.useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !src) return;

    const ownerId = `story:${storyId}`;
    let disposed = false;
    setFrameReady(false);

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

    const routeAudio = routeEmbeddedAudio && canRouteVideoAudio(src);
    const video = claimStoryVideo(ownerId, host, handleReleased, src, routeAudio);
    if (!video) return;
    videoNodeRef.current = video;

    const applyFitStyle = (fit: string) => {
      // createPooledVideo() sets inline objectFit: cover, which overrides Tailwind object-contain classes.
      video.style.objectFit = fit.includes("contain") ? "contain" : "cover";
    };
    applyFitStyle(fitClassRef.current);
    video.className = `relative z-[1] w-full h-full ${fitClassRef.current} select-none pointer-events-none`;
    video.style.visibility = "visible";
    video.controls = false;
    video.removeAttribute("controls");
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
    video.muted = mutedRef.current;
    video.volume = 1;
    // Poster overlay is rendered at z-[2] above the video until frame 0 decodes,
    // preventing black flash and hiding iOS Safari's unstarted video chrome completely.
    video.removeAttribute("poster");
    applyVideoCrossOrigin(video, src, routeAudio);

    // A standby may already be decoded, but not yet painted in this face.
    let frameRequested = false;
    const schedulePresentedFrame = () => {
      if (disposed || frameRequested || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      frameRequested = true;
      const presented = () => {
        if (disposed || video.dataset.poolOwner !== ownerId || video.dataset.poolSrc !== src) return;
        setFrameReady(true);
      };
      if (typeof video.requestVideoFrameCallback === "function") {
        video.requestVideoFrameCallback(presented);
      } else {
        requestAnimationFrame(() => requestAnimationFrame(presented));
      }
    };

    const handleMeta = () => {
      if (disposed) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        onLoadedMetadataRef.current(video);
      }
      schedulePresentedFrame();
    };
    const handleEnded = () => {
      if (disposed) return;
      onEndedRef.current();
    };

    video.addEventListener("loadedmetadata", handleMeta);
    video.addEventListener("loadeddata", schedulePresentedFrame);
    video.addEventListener("playing", schedulePresentedFrame);
    video.addEventListener("timeupdate", schedulePresentedFrame);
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
      // Only restart when re-entering a finished/far-advanced story; keep a gesture-prepared
      // first slide playing seamlessly instead of seeking it back to 0.
      if (video.ended || video.currentTime > 0.8) {
        try {
          video.currentTime = 0;
        } catch {
          // Ignore seek before ready
        }
      }
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        onLoadedMetadataRef.current(video);
      }
      schedulePresentedFrame();
    }

    // Start playback immediately before paint instead of waiting for a second render+effect cycle.
    if (autoPlayRef.current && video.paused && !isActiveCallMediaLocked()) {
      if (routeAudio) prepareVideoAudio(video);
      const p = video.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          // A newer layout effect can already be playing this same pooled element.
          if (disposed || video.dataset.poolOwner !== ownerId) return;
          if (!video.muted) {
            markStoryVideoUnlocked();
          }
          schedulePresentedFrame();
        }).catch(() => {
          // StoryModal effect handles explicit NotAllowedError muted fallback
        });
      }
    }

    setVideoRefRef.current(video);

    return () => {
      disposed = true;
      video.removeEventListener("loadedmetadata", handleMeta);
      video.removeEventListener("loadeddata", schedulePresentedFrame);
      video.removeEventListener("playing", schedulePresentedFrame);
      video.removeEventListener("timeupdate", schedulePresentedFrame);
      video.removeEventListener("ended", handleEnded);
      if (videoNodeRef.current !== video || video.dataset.poolOwner !== ownerId) return;
      videoNodeRef.current = null;
      releaseStoryVideo(ownerId);
      setVideoRefRef.current((prev) => (prev === video ? null : prev));
    };
  }, [storyId, src, routeEmbeddedAudio]);

  React.useEffect(() => {
    const video = videoNodeRef.current;
    if (video) {
      video.style.objectFit = fitClass.includes("contain")
        ? "contain"
        : "cover";
      video.className = `relative z-[1] w-full h-full ${fitClass} select-none pointer-events-none`;
    }
  }, [fitClass]);

  return (
    <div
      className="relative w-full h-full select-none pointer-events-none"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div
        ref={hostRef}
        className="relative z-[1] w-full h-full select-none pointer-events-none"
      />
      {poster && !frameReady && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={poster}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`absolute inset-0 z-[2] w-full h-full ${fitClass} select-none pointer-events-none`}
        />
      )}
    </div>
  );
}
