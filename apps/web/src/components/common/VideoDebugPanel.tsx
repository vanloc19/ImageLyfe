"use client";

import { useEffect, useState } from "react";

type FrameVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
};

const EVENTS = ["play", "playing", "pause", "waiting", "stalled", "seeking", "seeked", "emptied", "error"];

function placeOf(video: HTMLVideoElement): string {
  if (video.closest("[data-reels-overlay]")) return "REELS";
  if (video.closest("[data-feed-video-parking]")) return "PARK";
  return "PAGE";
}

function posterOpacity(video: HTMLVideoElement): string {
  const boxes = [video.parentElement, video.parentElement?.parentElement];
  return boxes
    .flatMap((box) => Array.from(box?.querySelectorAll(":scope > img") ?? []))
    .map((img) => Number(getComputedStyle(img).opacity).toFixed(1))
    .join(",") || "-";
}

/** On-device video diagnostics for iPhone, opened with `?videodebug=1`. */
export default function VideoDebugPanel() {
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("videodebug") !== "1") return;

    const startedAt = Date.now();
    const ids = new WeakMap<HTMLVideoElement, number>();
    const frames = new WeakMap<HTMLVideoElement, number>();
    const lastFrames = new WeakMap<HTMLVideoElement, number>();
    const events: string[] = [];
    let nextId = 0;

    const idOf = (video: HTMLVideoElement) => {
      const known = ids.get(video);
      if (known !== undefined) return known;
      ids.set(video, ++nextId);
      const target = video as FrameVideo;
      const count = () => {
        frames.set(video, (frames.get(video) ?? 0) + 1);
        target.requestVideoFrameCallback?.(count);
      };
      target.requestVideoFrameCallback?.(count);
      return nextId;
    };

    const onEvent = (event: Event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement)) return;
      const at = ((Date.now() - startedAt) / 1000).toFixed(1);
      events.push(`${at} #${idOf(video)} ${event.type} ${placeOf(video)}`);
      if (events.length > 6) events.shift();
    };
    EVENTS.forEach((name) => document.addEventListener(name, onEvent, true));

    const timer = window.setInterval(() => {
      const rows = Array.from(document.querySelectorAll("video"))
        .filter((video) => video.currentSrc)
        .map((video) => {
          const id = idOf(video);
          const total = frames.get(video) ?? 0;
          const drawn = total - (lastFrames.get(video) ?? 0);
          lastFrames.set(video, total);
          return `#${id} ${placeOf(video)} ${video.paused ? "PAUSE" : "play"} t=${video.currentTime.toFixed(1)} +f=${drawn} rs=${video.readyState} ${video.muted ? "mute" : "SOUND"} poster=${posterOpacity(video)}`;
        });
      setLines([...rows, ...events]);
    }, 500);

    return () => {
      window.clearInterval(timer);
      EVENTS.forEach((name) => document.removeEventListener(name, onEvent, true));
    };
  }, []);

  if (lines.length === 0) return null;

  return (
    <pre
      aria-hidden="true"
      style={{
        position: "fixed",
        top: "calc(env(safe-area-inset-top, 0px) + 56px)",
        left: 4,
        right: 4,
        zIndex: 2147483647,
        margin: 0,
        padding: 6,
        font: "10px/1.35 monospace",
        whiteSpace: "pre-wrap",
        color: "#0f0",
        background: "rgba(0, 0, 0, 0.7)",
        pointerEvents: "none",
      }}
    >
      {lines.join("\n")}
    </pre>
  );
}
