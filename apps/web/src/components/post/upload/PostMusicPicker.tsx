"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Music, Pause, Play, Search, X } from "lucide-react";
import { getStoryMusicList } from "@/services/StoryService";
import type { StoryMusicTrack } from "@/types/Story";
import styles from "./steps/CaptionStep.module.scss";

const MAX_ROWS = 50;
const fold = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

export default function PostMusicPicker({
  value,
  onChange,
}: {
  value: StoryMusicTrack | null;
  onChange: (track: StoryMusicTrack | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [tracks, setTracks] = useState<StoryMusicTrack[] | null>(null);
  const [query, setQuery] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!open || tracks) return;
    let cancelled = false;
    getStoryMusicList()
      .then((list) => !cancelled && setTracks(list))
      .catch(() => !cancelled && setTracks([]));
    return () => {
      cancelled = true;
    };
  }, [open, tracks]);

  const rows = useMemo(() => {
    const q = fold(query.trim());
    return (tracks ?? [])
      .filter((t) => !q || fold(`${t.nameMusic} ${t.author}`).includes(q))
      .slice(0, MAX_ROWS);
  }, [tracks, query]);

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
            {!tracks && <p className="py-3 text-sm">Đang tải nhạc...</p>}
            {tracks && !rows.length && <p className="py-3 text-sm">Không tìm thấy bài hát.</p>}
            {rows.map((track) => (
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
          </div>
        </div>
      )}
      <audio ref={audioRef} onEnded={() => setPreviewId(null)} />
    </>
  );
}
