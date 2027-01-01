"use client";

import { useRef, useState } from "react";
import { ChevronDown, Music, Pause, Play, Search, X } from "lucide-react";
import { useMusicCatalog } from "@/hooks/useMusicCatalog";
import type { StoryMusicTrack } from "@/types/Story";
import styles from "./steps/CaptionStep.module.scss";

export default function PostMusicPicker({
  value,
  onChange,
}: {
  value: StoryMusicTrack | null;
  onChange: (track: StoryMusicTrack | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const { tracks, loading, query, setQuery, sentinelRef } = useMusicCatalog(open);
  const audioRef = useRef<HTMLAudioElement>(null);

  const preview = (track: StoryMusicTrack) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (previewId === track._id) {
      audio.pause();
      setPreviewId(null);
      return;
    }
    audio.src = track.media;
    void audio.play().catch(() => setPreviewId(null));
    setPreviewId(track._id);
  };

  const stop = () => {
    audioRef.current?.pause();
    setPreviewId(null);
  };

  return (
    <>
      <button
        type="button"
        className={`${styles.captionOption} cursor-pointer`}
        aria-expanded={open}
        onClick={() => {
          stop();
          setOpen((prev) => !prev);
        }}
      >
        <span className="min-w-0 truncate">
          {value ? `${value.nameMusic} · ${value.author}` : "Thêm nhạc"}
        </span>
        {open ? <ChevronDown size={18} /> : <Music size={18} />}
      </button>
      {open && (
        <div className={styles.inlineOptionBox}>
          <label className="flex items-center gap-2">
            <Search size={16} aria-hidden />
            <input
              type="search"
              className={styles.inlineOptionInput}
              placeholder="Tìm bài hát, nghệ sĩ..."
              aria-label="Tìm nhạc"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {value && (
            <button
              type="button"
              className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm"
              onClick={() => onChange(null)}
            >
              <X size={16} /> Bỏ nhạc đã chọn
            </button>
          )}
          <div className="mt-2 max-h-60 overflow-y-auto overscroll-contain">
            {loading && !tracks.length && <p className="py-3 text-sm">Đang tải nhạc...</p>}
            {!loading && !tracks.length && <p className="py-3 text-sm">Không tìm thấy bài hát.</p>}
            {tracks.map((track) => (
              <div key={track._id} className="flex items-center gap-2">
                <button
                  type="button"
                  className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                  aria-pressed={value?._id === track._id}
                  onClick={() => {
                    stop();
                    onChange(track);
                    setOpen(false);
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={track.image} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded object-cover" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{track.nameMusic}</span>
                    <span className="block truncate text-xs opacity-60">{track.author}</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"
                  aria-label={previewId === track._id ? "Dừng nghe thử" : `Nghe thử ${track.nameMusic}`}
                  onClick={() => preview(track)}
                >
                  {previewId === track._id ? <Pause size={16} /> : <Play size={16} />}
                </button>
              </div>
            ))}
            {tracks.length > 0 && <div ref={sentinelRef} aria-hidden className="h-px" />}
          </div>
        </div>
      )}
      <audio ref={audioRef} onEnded={() => setPreviewId(null)} />
    </>
  );
}
