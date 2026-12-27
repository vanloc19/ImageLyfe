"use client";

import React, { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import styles from "./AboutPage.module.scss";

interface AboutLoopVideoProps {
  src: string;
  poster?: string;
  alt: string;
  className?: string;
}

export default function AboutLoopVideo({
  src,
  poster,
  alt,
  className,
}: AboutLoopVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      setPaused(true);
      video.pause();
      return;
    }
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        setPaused(true);
      });
    }
  }, [src]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
      setPaused(false);
    } else {
      video.pause();
      setPaused(true);
    }
  };

  if (failed && poster) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={poster}
        alt={alt}
        className={className || styles.mediaImg}
        loading="eager"
        decoding="sync"
      />
    );
  }

  return (
    <div className={styles.videoWrap}>
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        aria-label={alt}
        className={className || styles.mediaImg}
        autoPlay
        loop
        muted
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
      />
      <button
        type="button"
        onClick={togglePlay}
        className={styles.videoToggleBtn}
        aria-label={paused ? "Phát video" : "Tạm dừng video"}
      >
        {paused ? (
          <Play size={14} fill="currentColor" strokeWidth={1.8} />
        ) : (
          <Pause size={14} fill="currentColor" strokeWidth={1.8} />
        )}
      </button>
    </div>
  );
}
