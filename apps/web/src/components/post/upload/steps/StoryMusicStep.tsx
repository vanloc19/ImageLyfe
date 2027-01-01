"use client";

import Image from "next/image";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Move,
  Music,
  Pause,
  Play,
  Search,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useUser } from "@/hooks/useUser";
import type { StoryMusicTrack } from "@/types/Story";
import styles from "./StoryMusicStep.module.scss";

export interface StorySlideConfig {
  caption: string;
  captionPos: { x: number; y: number };
  videoDuration: number;
  selectedMusic: StoryMusicTrack | null;
  audioStart: number;
  imageAudioDuration: number;
  muteOriginalAudio: boolean;
  showMusicCard: boolean;
}

export interface StoryMusicStepProps {
  mediaType: "image" | "video" | null;
  mediaPreview: string | null;
  mediaPreviews?: string[];
  mediaTypes?: ("image" | "video")[];
  croppedMediaPreview?: string | null;
  currentIndex?: number;
  onSelectIndex?: (index: number) => void;
  username: string | null;
  slideConfig: StorySlideConfig;
  onUpdateSlideConfig: (patch: Partial<StorySlideConfig>) => void;
  onApplyMusicToAllSlides?: (config: StorySlideConfig) => void;
  musicList: StoryMusicTrack[];
  loadingMusic: boolean;
  aspect: number;
  stageSize?: { width: number; height: number } | null;
}

function formatSec(sec?: number | null) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

function buildWaveformBars(seedText: string, count = 42): number[] {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash = (Math.imul(hash ^ (i * 37 + 11), 1664525) + 1013904223) >>> 0;
    const base = ((hash % 1000) / 1000) * 0.65 + 0.25;
    const phrase = 0.8 + 0.2 * Math.sin(i * 0.55);
    bars.push(Math.round(Math.min(0.96, Math.max(0.22, base * phrase)) * 100));
  }
  return bars;
}

export default function StoryMusicStep({
  mediaType,
  mediaPreview,
  mediaPreviews = [],
  croppedMediaPreview,
  currentIndex = 0,
  onSelectIndex,
  username,
  slideConfig,
  onUpdateSlideConfig,
  onApplyMusicToAllSlides,
  musicList,
  loadingMusic,
  aspect,
  stageSize,
}: StoryMusicStepProps) {
  const { user } = useUser();
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const stageCardRef = useRef<HTMLDivElement | null>(null);
  const waveformTrackRef = useRef<HTMLDivElement | null>(null);

  const [musicQuery, setMusicQuery] = useState("");
  const [previewPlayingTrackId, setPreviewPlayingTrackId] = useState<string | null>(
    null
  );
  const [clipProgress, setClipProgress] = useState(0);
  const [isDraggingWave, setIsDraggingWave] = useState(false);
  const [isDraggingCaption, setIsDraggingCaption] = useState(false);
  const [appliedAllFeedback, setAppliedAllFeedback] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const {
    caption,
    captionPos,
    videoDuration,
    selectedMusic,
    audioStart,
    imageAudioDuration,
    muteOriginalAudio,
    showMusicCard,
  } = slideConfig;

  const finalPreview = croppedMediaPreview || mediaPreview || "";
  const displayUsername = username || user?.username || "Người dùng";
  const hasMultiple = mediaPreviews.length > 1;

  const trackTotalDuration = useMemo(() => {
    const d = Number(selectedMusic?.duration);
    return Number.isFinite(d) && d > 0 ? d : 30;
  }, [selectedMusic]);

  const effectiveClipDuration = useMemo(() => {
    if (!selectedMusic) return 0;
    const remaining = Math.max(3, trackTotalDuration - audioStart);
    if (mediaType === "video" && videoDuration > 0) {
      return Math.round(Math.min(videoDuration, remaining, 60) * 10) / 10;
    }
    return Math.round(Math.min(imageAudioDuration, remaining, 30) * 10) / 10;
  }, [
    selectedMusic,
    trackTotalDuration,
    audioStart,
    mediaType,
    videoDuration,
    imageAudioDuration,
  ]);

  const maxStartOffset = useMemo(() => {
    if (!selectedMusic) return 0;
    const minWindow =
      mediaType === "video" && videoDuration > 0
        ? Math.min(videoDuration, trackTotalDuration)
        : Math.min(imageAudioDuration, trackTotalDuration);
    return Math.max(0, Math.floor(trackTotalDuration - Math.max(3, minWindow)));
  }, [
    selectedMusic,
    trackTotalDuration,
    mediaType,
    videoDuration,
    imageAudioDuration,
  ]);

  useEffect(() => {
    if (audioStart > maxStartOffset) {
      onUpdateSlideConfig({ audioStart: maxStartOffset });
    }
  }, [audioStart, maxStartOffset, onUpdateSlideConfig]);

  // Stop audio when unmounting step
  useEffect(() => {
    const audioEl = previewAudioRef.current;
    return () => {
      if (audioEl) {
        audioEl.pause();
        audioEl.src = "";
      }
    };
  }, []);

  // Sync video mute state with music choice
  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.muted = Boolean(selectedMusic && muteOriginalAudio);
    }
  }, [selectedMusic, muteOriginalAudio, currentIndex]);

  // 60fps loop playhead inside clip window
  useEffect(() => {
    if (!selectedMusic || !previewPlayingTrackId) return;
    let rafId = 0;
    const tick = () => {
      const audio = previewAudioRef.current;
      if (audio && !audio.paused) {
        const dur = Math.max(3, effectiveClipDuration);
        const clipEnd = audioStart + dur;
        if (audio.currentTime >= clipEnd || audio.currentTime < audioStart - 0.3) {
          audio.currentTime = audioStart;
          if (previewVideoRef.current && mediaType === "video") {
            previewVideoRef.current.currentTime = 0;
          }
          setClipProgress(0);
        } else {
          setClipProgress(
            Math.max(0, Math.min(1, (audio.currentTime - audioStart) / dur))
          );
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    selectedMusic,
    previewPlayingTrackId,
    audioStart,
    effectiveClipDuration,
    mediaType,
  ]);

  const startClipPreview = useCallback(
    (track: StoryMusicTrack, startSec: number) => {
      const audio = previewAudioRef.current;
      if (!audio) return;
      if (audio.src !== track.media) {
        audio.src = track.media;
      }
      audio.currentTime = Math.max(0, startSec);
      audio.muted = false;
      setClipProgress(0);
      audio
        .play()
        .then(() => {
          setPreviewPlayingTrackId(track._id);
          if (previewVideoRef.current && mediaType === "video") {
            previewVideoRef.current.currentTime = 0;
            previewVideoRef.current.play().catch(() => {});
          }
        })
        .catch(() => {});
    },
    [mediaType]
  );

  const toggleTrackPreview = (track: StoryMusicTrack, startSec: number) => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewPlayingTrackId === track._id && !audio.paused) {
      audio.pause();
      setPreviewPlayingTrackId(null);
      return;
    }
    startClipPreview(track, startSec);
  };

  const handleChooseTrack = (track: StoryMusicTrack) => {
    setAppliedAllFeedback(false);
    if (selectedMusic?._id === track._id) {
      onUpdateSlideConfig({ selectedMusic: null, audioStart: 0 });
      setClipProgress(0);
      if (previewAudioRef.current) previewAudioRef.current.pause();
      setPreviewPlayingTrackId(null);
      return;
    }
    const nextStart = Math.max(0, Number(track.start) || 0);
    onUpdateSlideConfig({
      selectedMusic: track,
      audioStart: nextStart,
      muteOriginalAudio: true,
      showMusicCard: true,
    });
    startClipPreview(track, nextStart);
  };

  const handleSelectClipDuration = (sec: number) => {
    setAppliedAllFeedback(false);
    onUpdateSlideConfig({ imageAudioDuration: sec });
    if (!selectedMusic) return;
    const nextMaxStart = Math.max(
      0,
      Math.floor(trackTotalDuration - Math.min(sec, trackTotalDuration))
    );
    const clampedStart = Math.min(audioStart, nextMaxStart);
    onUpdateSlideConfig({ imageAudioDuration: sec, audioStart: clampedStart });
    startClipPreview(selectedMusic, clampedStart);
  };

  const updateStartFromWaveformClientX = useCallback(
    (clientX: number) => {
      const trackEl = waveformTrackRef.current;
      if (!trackEl || !selectedMusic) return;
      const rect = trackEl.getBoundingClientRect();
      const windowFrac = Math.min(
        1,
        effectiveClipDuration / Math.max(1, trackTotalDuration)
      );
      const relCenter = (clientX - rect.left) / Math.max(1, rect.width);
      const startFrac = Math.max(
        0,
        Math.min(1 - windowFrac, relCenter - windowFrac / 2)
      );
      const nextStart = Math.min(
        maxStartOffset,
        Math.max(0, Math.round(startFrac * trackTotalDuration))
      );
      onUpdateSlideConfig({ audioStart: nextStart });
      if (previewAudioRef.current) {
        previewAudioRef.current.currentTime = nextStart;
        setClipProgress(0);
        if (previewAudioRef.current.paused) {
          previewAudioRef.current.play().catch(() => {});
          setPreviewPlayingTrackId(selectedMusic._id);
        }
      }
    },
    [
      selectedMusic,
      effectiveClipDuration,
      trackTotalDuration,
      maxStartOffset,
      onUpdateSlideConfig,
    ]
  );

  // Draggable caption overlay on stage
  const handleCaptionPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingCaption(true);
  };

  const handleCaptionPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCaption) return;
    e.stopPropagation();
    const stageEl = stageCardRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    const nx = Math.min(
      0.86,
      Math.max(0.14, (e.clientX - rect.left) / Math.max(1, rect.width))
    );
    const ny = Math.min(
      0.86,
      Math.max(0.14, (e.clientY - rect.top) / Math.max(1, rect.height))
    );
    onUpdateSlideConfig({
      captionPos: {
        x: Math.round(nx * 1000) / 1000,
        y: Math.round(ny * 1000) / 1000,
      },
    });
  };

  const handleCaptionPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCaption) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDraggingCaption(false);
  };

  const filteredMusic = useMemo(() => {
    const q = musicQuery.trim().toLowerCase();
    if (!q) return musicList;
    return musicList.filter(
      (m) =>
        m.nameMusic?.toLowerCase().includes(q) ||
        m.author?.toLowerCase().includes(q)
    );
  }, [musicList, musicQuery]);

  const waveformBars = useMemo(
    () => buildWaveformBars(selectedMusic?._id || "default", 42),
    [selectedMusic?._id]
  );

  const windowWidthPct = selectedMusic
    ? Math.min(
        100,
        Math.max(
          12,
          (effectiveClipDuration / Math.max(1, trackTotalDuration)) * 100
        )
      )
    : 0;
  const windowLeftPct = selectedMusic
    ? Math.min(
        100 - windowWidthPct,
        (audioStart / Math.max(1, trackTotalDuration)) * 100
      )
    : 0;
  const isSelectedPlaying =
    Boolean(selectedMusic) && previewPlayingTrackId === selectedMusic?._id;

  return (
    <div className={styles.storyContent}>
      <audio ref={previewAudioRef} preload="auto" playsInline className="hidden" />

      {/* Left Preview Stage */}
      <div
        className={styles.previewStage}
        style={
          !isMobile && stageSize
            ? {
                flex: `0 0 ${stageSize.width}px`,
                width: `${stageSize.width}px`,
              }
            : undefined
        }
      >
        <div
          ref={stageCardRef}
          className={styles.storyCardFrame}
          style={
            !isMobile && stageSize
              ? {
                  width: `${stageSize.width}px`,
                  height: `${stageSize.height}px`,
                }
              : { "--story-aspect": aspect } as React.CSSProperties
          }
        >
          {mediaType === "image" && finalPreview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={finalPreview}
              alt="Xem trước tin"
              className={styles.storyMedia}
              draggable={false}
            />
          )}

          {mediaType === "video" && mediaPreview && (
            <video
              ref={previewVideoRef}
              src={mediaPreview}
              className={styles.storyMedia}
              autoPlay
              loop
              playsInline
              muted={Boolean(selectedMusic && muteOriginalAudio)}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  onUpdateSlideConfig({ videoDuration: dur });
                }
              }}
            />
          )}

          {caption.trim() && (
            <div
              className={styles.captionOverlay}
              style={{
                left: `${captionPos.x * 100}%`,
                top: `${captionPos.y * 100}%`,
              }}
              onPointerDown={handleCaptionPointerDown}
              onPointerMove={handleCaptionPointerMove}
              onPointerUp={handleCaptionPointerUp}
              onPointerCancel={handleCaptionPointerUp}
              title="Kéo để di chuyển vị trí chữ"
            >
              {caption}
            </div>
          )}

          {selectedMusic && showMusicCard && (
            <div
              className={styles.musicSticker}
              style={hasMultiple ? { bottom: 46 } : undefined}
            >
              {selectedMusic.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedMusic.image}
                  alt={selectedMusic.nameMusic}
                  className={styles.musicStickerThumb}
                />
              ) : (
                <Music size={16} />
              )}
              <div className={styles.musicStickerMeta}>
                <span className={styles.musicStickerTitle}>
                  {selectedMusic.nameMusic}
                </span>
                <span className={styles.musicStickerArtist}>
                  {selectedMusic.author}
                </span>
              </div>
            </div>
          )}
        </div>

        {hasMultiple && currentIndex > 0 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavPrev}`}
            aria-label="Tin trước"
            onClick={() => {
              if (previewAudioRef.current) previewAudioRef.current.pause();
              setPreviewPlayingTrackId(null);
              onSelectIndex?.(currentIndex - 1);
            }}
          >
            <ChevronLeft size={18} strokeWidth={2.4} />
          </button>
        )}

        {hasMultiple && currentIndex < mediaPreviews.length - 1 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavNext}`}
            aria-label="Tin tiếp theo"
            onClick={() => {
              if (previewAudioRef.current) previewAudioRef.current.pause();
              setPreviewPlayingTrackId(null);
              onSelectIndex?.(currentIndex + 1);
            }}
          >
            <ChevronRight size={18} strokeWidth={2.4} />
          </button>
        )}

        {hasMultiple && (
          <div className={styles.slideDots}>
            {mediaPreviews.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`${styles.slideDot} ${
                  idx === currentIndex ? styles.slideDotActive : ""
                }`}
                aria-label={`Chọn tin ${idx + 1}`}
                onClick={() => {
                  if (previewAudioRef.current) previewAudioRef.current.pause();
                  setPreviewPlayingTrackId(null);
                  onSelectIndex?.(idx);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Right Story Panel (Caption + Music) */}
      <div className={styles.storyPanel}>
        <div className={styles.userRow}>
          <div className={styles.userInfo}>
            <div className={styles.avatarWrap}>
              {user?.profilePicture ? (
                <Image
                  src={user.profilePicture}
                  alt={user.fullName || displayUsername}
                  width={28}
                  height={28}
                  unoptimized={
                    user.profilePicture.startsWith("data:") ||
                    user.profilePicture.startsWith("blob:")
                  }
                  className={styles.avatarImg}
                />
              ) : (
                <span className={styles.avatarFallback}>
                  {displayUsername.charAt(0).toUpperCase()}
                </span>
              )}
            </div>
            <span className={styles.username}>{displayUsername}</span>
          </div>
          {hasMultiple && (
            <span className={styles.slideBadge}>
              Tin {currentIndex + 1}/{mediaPreviews.length}
            </span>
          )}
        </div>

        <div className={styles.captionBox}>
          <textarea
            value={caption}
            onChange={(e) => onUpdateSlideConfig({ caption: e.target.value })}
            placeholder="Thêm chú thích (kéo thả trực tiếp trên tin)..."
            className={styles.captionTextarea}
            rows={1}
            maxLength={220}
          />
          <div className={styles.captionHint}>
            <span className="inline-flex items-center gap-1">
              <Move size={11} /> Kéo chữ trên ảnh để đặt vị trí
            </span>
            <span>{caption.length}/220</span>
          </div>
        </div>

        <div className={styles.musicSection}>
          <div className={styles.musicHeader}>
            <span className="inline-flex items-center gap-1.5">
              <Music size={14} /> Âm nhạc ({musicList.length})
            </span>
            {hasMultiple && selectedMusic && onApplyMusicToAllSlides && (
              <button
                type="button"
                className={`${styles.pillBtn} ${
                  appliedAllFeedback ? styles.pillBtnActive : ""
                }`}
                onClick={() => {
                  onApplyMusicToAllSlides(slideConfig);
                  setAppliedAllFeedback(true);
                }}
              >
                {appliedAllFeedback ? (
                  <>
                    <Check size={11} /> Đã áp dụng cả {mediaPreviews.length} tin
                  </>
                ) : (
                  `Dùng cho cả ${mediaPreviews.length} tin`
                )}
              </button>
            )}
          </div>

          <div className={styles.searchWrap}>
            <div className={styles.searchInputShell}>
              <Search size={14} color="#8e8e8e" />
              <input
                type="text"
                value={musicQuery}
                onChange={(e) => setMusicQuery(e.target.value)}
                placeholder="Tìm kiếm âm thanh..."
                aria-label="Tìm kiếm âm thanh"
              />
              {musicQuery && (
                <button
                  type="button"
                  onClick={() => setMusicQuery("")}
                  aria-label="Xóa tìm kiếm"
                  className="text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)]"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {selectedMusic && (
            <div className={styles.selectedCard}>
              <div className={styles.selectedTopRow}>
                {selectedMusic.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selectedMusic.image}
                    alt={selectedMusic.nameMusic}
                    className={styles.selectedThumb}
                  />
                ) : (
                  <div className={styles.trackThumbWrap}>
                    <Music size={16} color="currentColor" />
                  </div>
                )}
                <div className={styles.selectedMeta}>
                  <div className={styles.selectedTitle}>
                    {selectedMusic.nameMusic}
                  </div>
                  <div className={styles.selectedSub}>
                    {selectedMusic.author} • {formatSec(audioStart)}–
                    {formatSec(audioStart + effectiveClipDuration)} (
                    {Math.round(effectiveClipDuration)}s)
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.iconActionBtn}
                  onClick={() => toggleTrackPreview(selectedMusic, audioStart)}
                  aria-label={isSelectedPlaying ? "Tạm dừng nhạc" : "Nghe thử"}
                >
                  {isSelectedPlaying ? <Pause size={13} /> : <Play size={13} />}
                </button>
                <button
                  type="button"
                  className={styles.iconActionBtn}
                  onClick={() => {
                    onUpdateSlideConfig({ selectedMusic: null, audioStart: 0 });
                    if (previewAudioRef.current) previewAudioRef.current.pause();
                    setPreviewPlayingTrackId(null);
                  }}
                  aria-label="Gỡ nhạc"
                >
                  <X size={13} />
                </button>
              </div>

              <div
                ref={waveformTrackRef}
                className={styles.waveformTrack}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setIsDraggingWave(true);
                  updateStartFromWaveformClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (!isDraggingWave) return;
                  updateStartFromWaveformClientX(e.clientX);
                }}
                onPointerUp={(e) => {
                  if (!isDraggingWave) return;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  setIsDraggingWave(false);
                }}
              >
                {waveformBars.map((h, i) => {
                  const pct = (i / waveformBars.length) * 100;
                  const inside =
                    pct >= windowLeftPct && pct <= windowLeftPct + windowWidthPct;
                  return (
                    <span
                      key={i}
                      className={`${styles.waveBar} ${
                        inside ? styles.waveBarActive : ""
                      }`}
                      style={{ height: `${h}%` }}
                    />
                  );
                })}
                <div
                  className={styles.waveWindow}
                  style={{
                    left: `${windowLeftPct}%`,
                    width: `${windowWidthPct}%`,
                  }}
                />
                {isSelectedPlaying && (
                  <div
                    className={styles.wavePlayhead}
                    style={{
                      left: `${windowLeftPct + clipProgress * windowWidthPct}%`,
                    }}
                  />
                )}
              </div>

              <div className={styles.controlsRow}>
                {mediaType === "image" &&
                  [10, 15, 20].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      className={`${styles.pillBtn} ${
                        imageAudioDuration === sec ? styles.pillBtnActive : ""
                      }`}
                      onClick={() => handleSelectClipDuration(sec)}
                    >
                      {sec}s
                    </button>
                  ))}

                {mediaType === "video" && (
                  <button
                    type="button"
                    className={`${styles.pillBtn} ${
                      muteOriginalAudio ? styles.pillBtnActive : ""
                    }`}
                    onClick={() =>
                      onUpdateSlideConfig({
                        muteOriginalAudio: !muteOriginalAudio,
                      })
                    }
                  >
                    {muteOriginalAudio ? (
                      <>
                        <VolumeX size={12} /> Tắt âm gốc
                      </>
                    ) : (
                      <>
                        <Volume2 size={12} /> Bật âm gốc
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  className={`${styles.pillBtn} ${
                    showMusicCard ? styles.pillBtnActive : ""
                  }`}
                  onClick={() =>
                    onUpdateSlideConfig({ showMusicCard: !showMusicCard })
                  }
                >
                  {showMusicCard ? (
                    <>
                      <Eye size={12} /> Thẻ nhạc
                    </>
                  ) : (
                    <>
                      <EyeOff size={12} /> Ẩn thẻ
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          <div className={styles.trackList}>
            {loadingMusic ? (
              <div className="flex items-center justify-center py-6 text-neutral-400 text-ig-meta gap-2">
                <Loader2 size={15} className="animate-spin" />
                Đang tải kho nhạc...
              </div>
            ) : filteredMusic.length === 0 ? (
              <p className="text-center py-6 text-neutral-400 text-ig-meta">
                Không tìm thấy bài hát phù hợp.
              </p>
            ) : (
              // The library has ~1,800 tracks; render the first matches and let search narrow it.
              filteredMusic.slice(0, 60).map((track) => {
                const isSelected = selectedMusic?._id === track._id;
                const isPlaying = previewPlayingTrackId === track._id;
                return (
                  <div
                    key={track._id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleChooseTrack(track)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleChooseTrack(track);
                      }
                    }}
                    className={`${styles.trackItem} ${
                      isSelected ? styles.trackItemSelected : ""
                    }`}
                  >
                    <div className={styles.trackThumbWrap}>
                      {track.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={track.image}
                          alt={track.nameMusic}
                          className={styles.trackThumb}
                        />
                      ) : (
                        <Music size={16} color="#a3a3a3" />
                      )}
                    </div>
                    <div className={styles.trackMeta}>
                      <div className={styles.trackName}>{track.nameMusic}</div>
                      <div className={styles.trackArtist}>
                        {track.author} • {formatSec(track.duration)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      aria-label={isPlaying ? "Tạm dừng" : "Nghe thử"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleTrackPreview(
                          track,
                          isSelected
                            ? audioStart
                            : Math.max(0, Number(track.start) || 0)
                        );
                      }}
                    >
                      {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                    </button>
                    {isSelected && <Check size={15} color="var(--ig-primary-text)" />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
