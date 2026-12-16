"use client";

import React from "react";
import { claimStoryVideo, releaseStoryVideo } from "@/utils/iosVideoPool";

export interface StoryPooledVideoHostProps {
  storyId: string;
  src: string;
  poster?: string;
  muted: boolean;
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
    video.muted = mutedRef.current;
    if (poster) {
      video.poster = poster;
    } else {
      video.removeAttribute("poster");
    }
    if (src.startsWith("http")) {
      video.crossOrigin = "anonymous";
    } else {
      video.removeAttribute("crossorigin");
    }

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

    const srcChanged = video.dataset.poolSrc !== src || Boolean(video.error);
    if (srcChanged) {
      video.pause();
      video.dataset.poolSrc = src;
      video.src = src;
      video.load();
    } else {
      if (video.ended || video.currentTime > 0.25) {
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
