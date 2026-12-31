import { useEffect, type RefObject } from "react";

/**
 * Marks `ref` with data-landscape when its video/poster is not portrait.
 * Native capture listeners: pooled videos are not created by React.
 */
export function useLandscapeMedia(ref: RefObject<HTMLElement | null>, src: string, poster?: string) {
  useEffect(() => {
    const box = ref.current;
    // An empty src means a carousel: each slide picks its own fit.
    if (!box || !src) return;
    delete box.dataset.landscape;
    if (poster) box.style.setProperty("--media-poster", `url("${poster}")`);
    const check = (node: EventTarget | null) => {
      const [w, h] =
        node instanceof HTMLVideoElement
          ? [node.videoWidth, node.videoHeight]
          : node instanceof HTMLImageElement
            ? [node.naturalWidth, node.naturalHeight]
            : [0, 0];
      if (w > 100 && h > 100) box.dataset.landscape = String(w >= h);
    };
    const onMedia = (e: Event) => check(e.target);
    const events = ["load", "loadedmetadata", "loadeddata", "playing"];
    events.forEach((name) => box.addEventListener(name, onMedia, true));
    box.querySelectorAll("img, video").forEach(check);
    return () => events.forEach((name) => box.removeEventListener(name, onMedia, true));
  }, [ref, src, poster]);
}
