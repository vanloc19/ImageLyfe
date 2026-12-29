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
import {
  getPlayableVideoUrl,
  invalidateVideoBlobUrl,
  pinPlayableVideoUrl,
} from "@/utils/mediaPrefetch";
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

    const playableSrc = getPlayableVideoUrl(src);
    const releaseBlobPin = pinPlayableVideoUrl(src);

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

    const routeAudio = routeEmbeddedAudio && canRouteVideoAudio(src) && canRouteVideoAudio(playableSrc);
    const video = claimStoryVideo(ownerId, host, handleReleased, src, routeAudio);
    if (!video) {
      releaseBlobPin();
      return;
    }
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
    applyVideoCrossOrigin(video, playableSrc, routeAudio);

    const markReadyIfDecoded = () => {
      if (disposed) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        setFrameReady(true);
      }
    };

    const handleMeta = () => {
      if (disposed) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        onLoadedMetadataRef.current(video);
      }
      markReadyIfDecoded();
    };
    const handleLoadedData = () => {
      markReadyIfDecoded();
    };
    const handlePlaying = () => {
      if (disposed) return;
      if (video.videoWidth > 0) setFrameReady(true);
    };
    const handleTimeUpdate = () => {
      if (disposed) return;
      if (video.currentTime > 0 && video.videoWidth > 0) {
        setFrameReady(true);
      }
    };
    const handleEnded = () => {
      if (disposed) return;
      onEndedRef.current();
    };
    const handleError = () => {
      if (disposed) return;
      if (video.src.startsWith("blob:")) {
        invalidateVideoBlobUrl(src);
        applyVideoCrossOrigin(video, src, routeAudio);
        video.src = src;
        video.load();
        if (autoPlayRef.current && !isActiveCallMediaLocked()) {
          if (routeAudio) prepareVideoAudio(video);
          void video.play().catch(() => {});
        }
      }
    };

    video.addEventListener("loadedmetadata", handleMeta);
    video.addEventListener("loadeddata", handleLoadedData);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("error", handleError);

    const srcChanged =
      video.dataset.poolSrc !== src ||
      Boolean(video.error) ||
      (!video.getAttribute("src") && !video.currentSrc);
    if (srcChanged) {
      video.pause();
      video.dataset.poolSrc = src;
      video.src = playableSrc;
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
      markReadyIfDecoded();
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
          if (video.videoWidth > 0) setFrameReady(true);
        }).catch(() => {
          // StoryModal effect handles explicit NotAllowedError muted fallback
        });
      }
    }

    setVideoRefRef.current(video);

    return () => {
      disposed = true;
      releaseBlobPin();
      video.removeEventListener("loadedmetadata", handleMeta);
      video.removeEventListener("loadeddata", handleLoadedData);
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("error", handleError);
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
