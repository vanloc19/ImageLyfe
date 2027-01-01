"use client";

import { useEffect, useRef, useState } from "react";
import { Music, Volume2, VolumeX } from "lucide-react";
import {
  getGlobalMutedState,
  setGlobalMutedState,
  subscribeGlobalMute,
} from "@/components/common/videoPlayerCoordinator";
import { claimMusic, subscribeMusicBlocked, unlockMusic } from "@/components/post/musicPlayer";
import { isActiveCallMediaLocked } from "@/utils/callMediaLock";
import type { Post } from "@/types/Home";

/** Music line of a photo post: plays while its post sits in the middle of the screen. */
export default function PostMusic({
  music,
  paused = false,
  alwaysInView = false,
}: {
  music: NonNullable<Post["music"]>;
  paused?: boolean;
  /** Post detail view: the header is never mid-screen, so play without scroll tracking. */
  alwaysInView?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(alwaysInView);
  const [muted, setMuted] = useState(() => getGlobalMutedState());
  const [blocked, setBlocked] = useState(false);

  useEffect(() => subscribeGlobalMute(setMuted), []);

  useEffect(() => {
    const target = rootRef.current?.closest("[data-post-card]") ?? rootRef.current;
    if (!target || alwaysInView) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: "-40% 0px -40% 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [alwaysInView]);

  useEffect(() => subscribeMusicBlocked(setBlocked), []);

  // The detail view outranks the feed card behind it and continues the same track.
  useEffect(() => {
    if (!inView || paused || muted || isActiveCallMediaLocked()) return;
    return claimMusic(music.url, alwaysInView ? 1 : 0);
  }, [music.url, inView, paused, muted, alwaysInView]);

  const silent = muted || blocked;
  const toggle = () => {
    if (silent) unlockMusic(music.url);
    setGlobalMutedState(!silent);
    setMuted(!silent);
  };

  return (
    <div ref={rootRef} className="flex min-w-0 items-center gap-1">
      <Music size={12} className="shrink-0" aria-hidden />
      <span className="min-w-0 truncate text-xs">
        {music.author} · {music.nameMusic}
      </span>
      <button
        type="button"
        data-music-toggle
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
        aria-label={silent ? "Bật nhạc" : "Tắt nhạc"}
        className="-my-2 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center"
      >
        {silent ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
    </div>
  );
}
