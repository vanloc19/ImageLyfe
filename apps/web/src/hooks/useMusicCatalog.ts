import { useCallback, useEffect, useRef, useState } from "react";
import { getStoryMusicPage } from "@/services/StoryService";
import type { StoryMusicTrack } from "@/types/Story";

// Paged catalogue: attach `sentinelRef` to the last child of the scrolling list.
export function useMusicCatalog(enabled: boolean) {
  const [query, setQuery] = useState("");
  const [tracks, setTracks] = useState<StoryMusicTrack[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null);
  const page = useRef({ q: "", offset: 0, hasMore: false, busy: false, request: 0 });

  const load = useCallback(async (q: string, offset: number) => {
    const request = ++page.current.request;
    page.current.busy = true;
    setLoading(true);
    const data = await getStoryMusicPage(q, offset);
    if (request !== page.current.request) return;
    page.current.busy = false;
    setLoading(false);
    if (!data) {
      if (!offset) {
        page.current.hasMore = false;
        setTracks([]);
        setTotal(0);
      }
      return;
    }
    page.current = { ...page.current, q, offset: offset + data.music.length, hasMore: data.hasMore };
    setTotal(data.total);
    setTracks((prev) => {
      if (!offset) return data.music;
      const seen = new Set(prev.map((track) => track._id));
      return [...prev, ...data.music.filter((track) => !seen.has(track._id))];
    });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => void load(query.trim(), 0), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [enabled, query, load]);

  // Re-observes after each page so a list that is still short keeps filling.
  useEffect(() => {
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const { q, offset, hasMore, busy } = page.current;
        if (entry.isIntersecting && hasMore && !busy) void load(q, offset);
      },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel, tracks, load]);

  return { tracks, total, loading, query, setQuery, sentinelRef: setSentinel };
}
