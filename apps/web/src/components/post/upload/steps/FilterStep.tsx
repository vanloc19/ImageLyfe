import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { REEL_LIMIT, reelTrim } from '@/upload/policy';
import {
  ADJUSTMENT_CONTROLS,
  ImageLyfe_FILTERS,
  buildFilterCss,
  buildPresetPreviewCss,
  getFadeOverlayColor,
  getTemperatureOverlayColor,
  getVignetteBackground,
} from "@/utils/imageFilters";
import styles from "./FilterStep.module.scss";
import type { UploadPostProps } from "@/components/post/upload/UploadPostFlow";

const FILTER_SAMPLE_IMAGE = "/Images/filter-balloon.png";
const FILMSTRIP_COUNT = 6;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sliderTrackBackground(
  value: number,
  min: number,
  max: number,
): string {
  if (max <= min) return "var(--ig-elevated-separator)";
  if (min < 0 && max > 0) {
    const pct = ((value - min) / (max - min)) * 100;
    const start = Math.min(50, pct);
    const end = Math.max(50, pct);
    return `linear-gradient(to right, var(--ig-elevated-separator) 0%, var(--ig-elevated-separator) ${start}%, var(--ig-primary-text) ${start}%, var(--ig-primary-text) ${end}%, var(--ig-elevated-separator) ${end}%, var(--ig-elevated-separator) 100%)`;
  }
  const pct = ((value - min) / (max - min)) * 100;
  return `linear-gradient(to right, var(--ig-primary-text) 0%, var(--ig-primary-text) ${pct}%, var(--ig-elevated-separator) ${pct}%, var(--ig-elevated-separator) 100%)`;
}

export default function FilterStep({
  mediaType,
  mediaPreview,
  mediaPreviews = [],
  currentIndex = 0,
  onSelectIndex,
  edit,
  videoEdit,
  croppedAreaPixels,
  croppedMediaPreview,
}: Pick<
  UploadPostProps,
  | "mediaType"
  | "mediaPreview"
  | "mediaPreviews"
  | "currentIndex"
  | "onSelectIndex"
  | "edit"
  | "videoEdit"
  | "croppedAreaPixels"
  | "croppedMediaPreview"
>) {
  const [activeTab, setActiveTab] = useState<"filter" | "adjust">("filter");
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const coverStripRef = useRef<HTMLDivElement>(null);
  const trimStripRef = useRef<HTMLDivElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);

  const [stageDims, setStageDims] = useState({ width: 510, height: 510 });
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [playheadTime, setPlayheadTime] = useState(0);
  const [videoMetaLoaded, setVideoMetaLoaded] = useState(false);
  const [detectedDuration, setDetectedDuration] = useState(0);
  const [detectedDims, setDetectedDims] = useState({ width: 0, height: 0 });
  const [filmstripFrames, setFilmstripFrames] = useState<string[]>([]);
  const [isShowingCustomCover, setIsShowingCustomCover] = useState(false);

  const previewSrc = croppedMediaPreview || mediaPreview || "";
  const isVideo = mediaType === "video";

  const videoDuration =
    videoEdit?.config.duration && videoEdit.config.duration > 0
      ? videoEdit.config.duration
      : detectedDuration;
  const trimStart = videoEdit ? videoEdit.config.trimStart : 0;
  const trimEnd =
    videoEdit && videoEdit.config.trimEnd > 0
      ? Math.min(
          videoEdit.config.trimEnd,
          videoDuration || videoEdit.config.trimEnd,
        )
      : videoDuration;
  const muteOriginalAudio = Boolean(videoEdit?.config.muteOriginalAudio);
  const coverTime = videoEdit?.config.coverTime ?? 0;
  const customCoverUrl = videoEdit?.config.customCoverUrl || null;
  const videoW = videoEdit?.config.width || detectedDims.width;
  const videoH = videoEdit?.config.height || detectedDims.height;

  // Measure left preview container so video renders in the exact Step-1 cropped aspect ratio
  useEffect(() => {
    const el = stageBoxRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageDims({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const videoAspect = useMemo(() => {
    const key = videoEdit?.aspectKey || "original";
    if (key === "1:1") return 1;
    if (key === "9:16") return 9 / 16;
    if (key === "16:9") return 16 / 9;
    if (key === "4:5") return 4 / 5;
    if (videoW > 0 && videoH > 0) return videoW / videoH;
    return videoEdit?.aspect && videoEdit.aspect > 0
      ? videoEdit.aspect
      : 9 / 16;
  }, [videoEdit?.aspectKey, videoEdit?.aspect, videoW, videoH]);

  const { videoBoxW, videoBoxH } = useMemo(() => {
    const { width: sw, height: sh } = stageDims;
    if (sw <= 0 || sh <= 0) return { videoBoxW: 510, videoBoxH: 510 };
    if (sw / sh > videoAspect) {
      return { videoBoxW: sh * videoAspect, videoBoxH: sh };
    }
    return { videoBoxW: sw, videoBoxH: sw / videoAspect };
  }, [stageDims, videoAspect]);

  // Exact pixel-accurate crop positioning from Step 1 (pan + aspect)
  const videoCroppedStyle = useMemo<React.CSSProperties>(() => {
    if (
      !croppedAreaPixels ||
      croppedAreaPixels.width <= 0 ||
      croppedAreaPixels.height <= 0 ||
      videoW <= 0 ||
      videoH <= 0
    ) {
      return { width: "100%", height: "100%", objectFit: "cover" };
    }
    const scale = Math.max(
      videoBoxW / croppedAreaPixels.width,
      videoBoxH / croppedAreaPixels.height,
    );
    return {
      position: "absolute",
      left: `${-croppedAreaPixels.x * scale}px`,
      top: `${-croppedAreaPixels.y * scale}px`,
      width: `${videoW * scale}px`,
      height: `${videoH * scale}px`,
      maxWidth: "none",
      maxHeight: "none",
      objectFit: "fill",
    };
  }, [croppedAreaPixels, videoW, videoH, videoBoxW, videoBoxH]);

  // Extract 6 crisp evenly-spaced frames from the video (using exact Step-1 crop region!)
  useEffect(() => {
    if (!isVideo || !mediaPreview || videoDuration <= 0) {
      setFilmstripFrames([]);
      return;
    }

    let cancelled = false;
    const probe = document.createElement("video");
    probe.muted = true;
    probe.playsInline = true;
    probe.preload = "auto";
    probe.src = mediaPreview;

    const extractFrames = async () => {
      if (cancelled || !probe.videoWidth || !probe.videoHeight) return;
      const sx =
        croppedAreaPixels && croppedAreaPixels.width > 0
          ? clamp(croppedAreaPixels.x, 0, probe.videoWidth - 1)
          : 0;
      const sy =
        croppedAreaPixels && croppedAreaPixels.height > 0
          ? clamp(croppedAreaPixels.y, 0, probe.videoHeight - 1)
          : 0;
      const sw =
        croppedAreaPixels && croppedAreaPixels.width > 0
          ? clamp(croppedAreaPixels.width, 1, probe.videoWidth - sx)
          : probe.videoWidth;
      const sh =
        croppedAreaPixels && croppedAreaPixels.height > 0
          ? clamp(croppedAreaPixels.height, 1, probe.videoHeight - sy)
          : probe.videoHeight;

      const canvas = document.createElement("canvas");
      const thumbH = 128;
      const thumbW = Math.max(48, Math.round((sw / sh) * thumbH));
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dur = probe.duration || videoDuration;
      const results: string[] = [];

      for (let i = 0; i < FILMSTRIP_COUNT; i++) {
        if (cancelled) return;
        const ratio =
          FILMSTRIP_COUNT > 1 ? (i / (FILMSTRIP_COUNT - 1)) * 0.94 + 0.02 : 0.1;
        const target = Math.max(0.05, Math.min(dur - 0.05, dur * ratio));
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            probe.removeEventListener("seeked", onSeeked);
            resolve();
          };
          probe.addEventListener("seeked", onSeeked, { once: true });
          try {
            probe.currentTime = target;
          } catch {
            probe.removeEventListener("seeked", onSeeked);
            resolve();
          }
          window.setTimeout(resolve, 450);
        });
        if (cancelled) return;
        try {
          ctx.drawImage(probe, sx, sy, sw, sh, 0, 0, thumbW, thumbH);
          results.push(canvas.toDataURL("image/jpeg", 0.72));
        } catch {
          // Ignore canvas read failure
        }
      }

      if (!cancelled && results.length > 0) {
        setFilmstripFrames(results);
      }
    };

    probe.addEventListener(
      "loadeddata",
      () => {
        void extractFrames();
      },
      { once: true },
    );

    return () => {
      cancelled = true;
      probe.removeAttribute("src");
      probe.load();
    };
  }, [isVideo, mediaPreview, videoDuration, croppedAreaPixels]);

  // Scrubbing handler for Cover filmstrip selector
  const updateCoverFromClientX = useCallback(
    (clientX: number) => {
      const strip = coverStripRef.current;
      if (!strip || !videoEdit || videoDuration <= 0) return;
      const rect = strip.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = clamp((clientX - rect.left) / rect.width, 0, 1);
      const nextTime = Number((pct * videoDuration).toFixed(2));
      setIsShowingCustomCover(false);
      videoEdit.onUpdate({ coverTime: nextTime, customCoverUrl: null });
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = nextTime;
      }
    },
    [videoEdit, videoDuration],
  );

  const handleCoverStripPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 0 || videoDuration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateCoverFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => updateCoverFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // Dragging handler for Trim left/right handles
  const startTrimDrag = (
    side: "start" | "end",
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 0 || !videoEdit || videoDuration <= 0) return;
    e.stopPropagation();
    const strip = trimStripRef.current;
    if (!strip) return;
    const minGap = Math.min(1, videoDuration * 0.2);

    const applyClientX = (clientX: number) => {
      const rect = strip.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = clamp((clientX - rect.left) / rect.width, 0, 1);
      const sec = Number((pct * videoDuration).toFixed(2));
      if (side === "start") {
        const nextStart = clamp(sec, 0, Math.max(0, trimEnd - minGap));
        videoEdit.onUpdate(reelTrim(nextStart, trimEnd, 'start'));
        if (videoRef.current) {
          videoRef.current.currentTime = nextStart;
        }
      } else {
        const nextEnd = clamp(
          sec,
          Math.min(videoDuration, trimStart + minGap),
          videoDuration,
        );
        videoEdit.onUpdate(reelTrim(trimStart, nextEnd, 'end'));
        if (videoRef.current) {
          videoRef.current.currentTime = Math.max(trimStart, nextEnd - 0.3);
        }
      }
    };

    applyClientX(e.clientX);
    const onMove = (ev: PointerEvent) => applyClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleSelectCustomCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !videoEdit) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (dataUrl) {
        videoEdit.onUpdate({ customCoverUrl: dataUrl });
        setIsShowingCustomCover(true);
        videoRef.current?.pause();
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const liveCssFilter = useMemo(() => {
    if (!edit) return "none";
    return buildFilterCss(edit.filterId, edit.filterStrength, edit.adjustments);
  }, [edit]);

  if (!edit) return null;

  const fadeColor = getFadeOverlayColor(edit.adjustments.fade);
  const tempColor = getTemperatureOverlayColor(edit.adjustments.temperature);
  const vignetteBg = getVignetteBackground(edit.adjustments.vignette);

  const renderFiltersContent = () => (
    <div className={styles.filterTabContent}>
      <div className={styles.panelScroll}>
        <div className={styles.filterGrid}>
          {ImageLyfe_FILTERS.map((preset) => {
            const selected = edit.filterId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`${styles.filterItem} ${
                  selected ? styles.selected : ""
                }`}
                aria-pressed={selected}
                onClick={() => edit.setFilterId(preset.id)}
              >
                <span className={styles.filterPreview}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={FILTER_SAMPLE_IMAGE}
                    alt={preset.label}
                    className={styles.filterPreviewImage}
                    style={{ filter: buildPresetPreviewCss(preset) }}
                  />
                </span>
                <span className={styles.filterName}>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {edit.filterId !== "original" && (
        <div className={styles.strengthBox}>
          <div className={styles.sliderHead}>
            <span>Cường độ</span>
            {edit.filterStrength !== 100 && (
              <button
                type="button"
                className={styles.resetLink}
                onClick={() => edit.setFilterStrength(100)}
              >
                Đặt lại
              </button>
            )}
          </div>
          <div className={styles.sliderRow}>
            <input
              type="range"
              aria-label="Cường độ bộ lọc"
              min={0}
              max={100}
              step={1}
              value={edit.filterStrength}
              style={{
                background: sliderTrackBackground(edit.filterStrength, 0, 100),
              }}
              onChange={(e) => edit.setFilterStrength(Number(e.target.value))}
            />
            <span className={styles.sliderValue}>{edit.filterStrength}</span>
          </div>
        </div>
      )}
    </div>
  );

  const renderAdjustmentsContent = () => (
    <div className={styles.adjustScroll}>
      {ADJUSTMENT_CONTROLS.map((ctrl) => {
        const value = edit.adjustments[ctrl.key];
        const changed = value !== 0;
        return (
          <div key={ctrl.key} className={styles.adjustItem}>
            <div className={styles.sliderHead}>
              <label htmlFor={`adj-${ctrl.key}`}>{ctrl.label}</label>
              <button
                type="button"
                className={`${styles.resetLink} ${
                  changed ? styles.resetLinkVisible : ""
                }`}
                tabIndex={changed ? 0 : -1}
                onClick={() => edit.setAdjustment(ctrl.key, 0)}
              >
                Đặt lại
              </button>
            </div>
            <div className={styles.sliderRow}>
              <input
                id={`adj-${ctrl.key}`}
                type="range"
                aria-label={ctrl.label}
                min={ctrl.min}
                max={ctrl.max}
                step={1}
                value={value}
                style={{
                  background: sliderTrackBackground(value, ctrl.min, ctrl.max),
                }}
                onChange={(e) =>
                  edit.setAdjustment(ctrl.key, Number(e.target.value))
                }
              />
              <span
                className={`${styles.sliderValue} ${
                  changed ? styles.sliderValueActive : ""
                }`}
              >
                {value}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );

  const coverPct =
    videoDuration > 0 ? clamp((coverTime / videoDuration) * 100, 0, 100) : 0;
  const trimStartPct =
    videoDuration > 0 ? clamp((trimStart / videoDuration) * 100, 0, 100) : 0;
  const trimEndPct =
    videoDuration > 0
      ? clamp((trimEnd / videoDuration) * 100, trimStartPct, 100)
      : 100;
  const totalSecRounded = Math.max(1, Math.round(videoDuration || 0));
  const midSecRounded = Math.round(totalSecRounded / 2);
  const soundEnabled = !muteOriginalAudio;

  return (
    <div className={styles.filterContent}>
      <div
        ref={stageBoxRef}
        className={styles.filterImageContainer}
      >
        {mediaType === "image" && previewSrc && (
          <div className={styles.previewFrame}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewSrc}
              alt="Xem trước bài viết"
              className={styles.filterImage}
              style={{ filter: liveCssFilter }}
            />
            {fadeColor && (
              <span
                className={styles.effectOverlay}
                style={{ backgroundColor: fadeColor }}
                aria-hidden="true"
              />
            )}
            {tempColor && (
              <span
                className={styles.effectOverlay}
                style={{
                  backgroundColor: tempColor,
                  mixBlendMode: "soft-light",
                }}
                aria-hidden="true"
              />
            )}
            {vignetteBg && (
              <span
                className={styles.effectOverlay}
                style={{ background: vignetteBg }}
                aria-hidden="true"
              />
            )}
          </div>
        )}

        {mediaType === "video" && mediaPreview && (
          <div
            className={styles.videoCropPreviewBox}
            style={{
              width: `${videoBoxW}px`,
              height: `${videoBoxH}px`,
            }}
            onClick={() => {
              const v = videoRef.current;
              if (!v) return;
              setIsShowingCustomCover(false);
              if (v.paused) {
                v.play().catch(() => {});
              } else {
                v.pause();
              }
            }}
          >
            <video
              ref={videoRef}
              src={mediaPreview}
              loop
              muted={muteOriginalAudio}
              playsInline
              className={styles.filterVideo}
              style={videoCroppedStyle}
              onPlay={() => {
                setIsVideoPlaying(true);
                setIsShowingCustomCover(false);
              }}
              onPause={() => setIsVideoPlaying(false)}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                const dur = Number.isFinite(v.duration) ? v.duration : 0;
                setVideoMetaLoaded(true);
                setDetectedDuration(dur);
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setDetectedDims({
                    width: v.videoWidth,
                    height: v.videoHeight,
                  });
                }
                if (videoEdit && dur > 0) {
                  const prev = videoEdit.config;
                  const patch: Partial<typeof prev> = {};
                  if (Math.abs(prev.duration - dur) > 0.2) patch.duration = dur;
                  if (prev.trimEnd <= 0 || prev.trimEnd > dur + 0.1)
                    patch.trimEnd = dur;
                  if (v.videoWidth > 0 && prev.width !== v.videoWidth)
                    patch.width = v.videoWidth;
                  if (v.videoHeight > 0 && prev.height !== v.videoHeight)
                    patch.height = v.videoHeight;
                  if (Object.keys(patch).length > 0) videoEdit.onUpdate(patch);
                  if (prev.coverTime > 0 && prev.coverTime < dur) {
                    v.currentTime = prev.coverTime;
                    setPlayheadTime(prev.coverTime);
                  }
                }
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                setPlayheadTime(v.currentTime || 0);
                if (trimEnd > trimStart + 0.5) {
                  if (
                    v.currentTime >= trimEnd ||
                    v.currentTime < trimStart - 0.25
                  ) {
                    v.currentTime = trimStart;
                    setPlayheadTime(trimStart);
                  }
                }
              }}
            />

            {customCoverUrl && isShowingCustomCover && !isVideoPlaying && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={customCoverUrl}
                alt="Ảnh bìa đã chọn"
                className={styles.customCoverOverlay}
              />
            )}

            {videoMetaLoaded &&
              videoDuration > 0 &&
              videoW === 0 &&
              videoH === 0 &&
              !customCoverUrl && (
                <div className={styles.videoCodecNotice}>
                  <strong>Video chuẩn HEVC (H.265)</strong>
                  <span>
                    Trình duyệt này không giải mã được hình xem trước. Hệ thống
                    sẽ tự chuyển sang H.264 chuẩn khi bạn đăng.
                  </span>
                </div>
              )}

            {!isVideoPlaying && (
              <span className={styles.igPlayTriangle} aria-hidden="true">
                <svg width="56" height="56" viewBox="0 0 24 24" fill="#ffffff">
                  <path d="M6.5 4.2c0-1.1 1.2-1.8 2.2-1.2l11.6 7.8c.8.5.8 1.8 0 2.4L8.7 21c-1 .6-2.2-.1-2.2-1.2V4.2z" />
                </svg>
              </span>
            )}
          </div>
        )}

        {mediaPreviews.length > 1 && currentIndex > 0 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavPrev}`}
            aria-label="Ảnh trước"
            onClick={() => onSelectIndex?.(currentIndex - 1)}
          >
            <ChevronLeft size={18} strokeWidth={2.4} />
          </button>
        )}
        {mediaPreviews.length > 1 &&
          currentIndex < mediaPreviews.length - 1 && (
            <button
              type="button"
              className={`${styles.slideNavBtn} ${styles.slideNavNext}`}
              aria-label="Ảnh tiếp theo"
              onClick={() => onSelectIndex?.(currentIndex + 1)}
            >
              <ChevronRight size={18} strokeWidth={2.4} />
            </button>
          )}
        {mediaPreviews.length > 1 && (
          <div className={styles.slideDots}>
            {mediaPreviews.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`${styles.slideDot} ${
                  idx === currentIndex ? styles.slideDotActive : ""
                }`}
                aria-label={`Ảnh ${idx + 1}`}
                onClick={() => onSelectIndex?.(idx)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Right panel: Official ImageLyfeVideo Editor (Ảnh bìa / Thu ngắn / Bật âm thanh) OR Image Editor */}
      <aside
        className={styles.filterPanel}
        aria-label={isVideo ? "Chỉnh sửa video" : "Công cụ chỉnh sửa ảnh"}
      >
        {isVideo ? (
          <div className={styles.igVideoPanel}>
            {/* 1. Ảnh bìa */}
            <section className={styles.igVideoSection}>
              <div className={styles.igSectionHeader}>
                <h3>Ảnh bìa</h3>
                <button
                  type="button"
                  className={styles.igBlueAction}
                  onClick={() => coverFileInputRef.current?.click()}
                >
                  Chọn ảnh bìa
                </button>
                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleSelectCustomCover}
                />
              </div>

              <div
                ref={coverStripRef}
                className={styles.coverFilmstrip}
                role="slider"
                aria-label="Chọn khung hình ảnh bìa"
                aria-valuemin={0}
                aria-valuemax={Math.round(videoDuration)}
                aria-valuenow={Math.round(coverTime)}
                tabIndex={0}
                onPointerDown={handleCoverStripPointerDown}
              >
                <div className={styles.filmstripRow}>
                  {filmstripFrames.length > 0
                    ? filmstripFrames.map((frame, i) => (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={i}
                          src={frame}
                          alt=""
                          draggable={false}
                          className={styles.filmstripImg}
                        />
                      ))
                    : Array.from({ length: FILMSTRIP_COUNT }).map((_, i) => (
                        <span key={i} className={styles.filmstripPlaceholder} />
                      ))}
                </div>
                <div className={styles.filmstripDim} aria-hidden="true" />
                <div
                  className={styles.coverSelectorFrame}
                  style={{
                    left: `calc(${coverPct}% - ${coverPct * 0.24}%)`,
                  }}
                >
                  {customCoverUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={customCoverUrl}
                      alt="Ảnh bìa"
                      draggable={false}
                      className={styles.coverSelectorImg}
                    />
                  ) : filmstripFrames.length > 0 ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={
                        filmstripFrames[
                          Math.min(
                            filmstripFrames.length - 1,
                            Math.floor(
                              (coverPct / 100) * filmstripFrames.length,
                            ),
                          )
                        ]
                      }
                      alt=""
                      draggable={false}
                      className={styles.coverSelectorImg}
                    />
                  ) : null}
                </div>
              </div>
            </section>

            {/* 2. Thu ngắn */}
            <section className={styles.igVideoSection}>
              <div className={styles.igSectionHeader}>
                <h3>Thu ngắn</h3>
                {videoDuration > REEL_LIMIT && <span>Tối đa 3 phút</span>}
              </div>

              <div ref={trimStripRef} className={styles.trimFilmstrip}>
                <div className={styles.filmstripRow}>
                  {filmstripFrames.length > 0
                    ? filmstripFrames.map((frame, i) => (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          key={i}
                          src={frame}
                          alt=""
                          draggable={false}
                          className={styles.filmstripImg}
                        />
                      ))
                    : Array.from({ length: FILMSTRIP_COUNT }).map((_, i) => (
                        <span key={i} className={styles.filmstripPlaceholder} />
                      ))}
                </div>

                {/* Dimmed regions outside active trim range */}
                <div
                  className={styles.trimMaskLeft}
                  style={{ width: `${trimStartPct}%` }}
                  aria-hidden="true"
                />
                <div
                  className={styles.trimMaskRight}
                  style={{ width: `${Math.max(0, 100 - trimEndPct)}%` }}
                  aria-hidden="true"
                />

                {/* Live playhead indicator while playing inside trim range */}
                {isVideoPlaying && videoDuration > 0 && (
                  <div
                    className={styles.trimPlayhead}
                    style={{
                      left: `${clamp((playheadTime / videoDuration) * 100, trimStartPct, trimEndPct)}%`,
                    }}
                    aria-hidden="true"
                  />
                )}

                {/* Active trim frame + thick white left/right pill handles */}
                <div
                  className={styles.trimActiveWindow}
                  style={{
                    left: `${trimStartPct}%`,
                    width: `${trimEndPct - trimStartPct}%`,
                  }}
                >
                  <div
                    className={`${styles.trimHandle} ${styles.trimHandleLeft}`}
                    role="slider"
                    aria-label="Điểm bắt đầu"
                    aria-valuemin={0}
                    aria-valuemax={totalSecRounded}
                    aria-valuenow={Math.round(trimStart)}
                    tabIndex={0}
                    onPointerDown={(e) => startTrimDrag("start", e)}
                  >
                    <span className={styles.trimHandleBar} />
                  </div>
                  <div
                    className={`${styles.trimHandle} ${styles.trimHandleRight}`}
                    role="slider"
                    aria-label="Điểm kết thúc"
                    aria-valuemin={0}
                    aria-valuemax={totalSecRounded}
                    aria-valuenow={Math.round(trimEnd)}
                    tabIndex={0}
                    onPointerDown={(e) => startTrimDrag("end", e)}
                  >
                    <span className={styles.trimHandleBar} />
                  </div>
                </div>
              </div>

              {/* Official ImageLyfeseconds ruler: 0giây • • • 10giây • • • 20giây */}
              <div className={styles.trimRuler} aria-hidden="true">
                <div className={styles.trimRulerDots}>
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={
                        idx === 0 || idx === 4 || idx === 8
                          ? styles.rulerDotMajor
                          : styles.rulerDotMinor
                      }
                    />
                  ))}
                </div>
                <div className={styles.trimRulerLabels}>
                  <span>0giây</span>
                  <span>{midSecRounded}giây</span>
                  <span>{totalSecRounded}giây</span>
                </div>
              </div>
            </section>

            {/* 3. Bật âm thanh */}
            <section className={styles.igSoundRow}>
              <span>Bật âm thanh</span>
              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                aria-label="Bật âm thanh"
                className={`${styles.igWhiteToggle} ${
                  soundEnabled ? styles.igWhiteToggleOn : ""
                }`}
                onClick={() =>
                  videoEdit?.onUpdate({ muteOriginalAudio: !muteOriginalAudio })
                }
              >
                <span className={styles.igWhiteToggleThumb} />
              </button>
            </section>
          </div>
        ) : (
          <>
            <div className={styles.filterTabs} role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "filter"}
                className={`${styles.filterTab} ${
                  activeTab === "filter" ? styles.active : ""
                }`}
                onClick={() => setActiveTab("filter")}
              >
                Bộ lọc
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "adjust"}
                className={`${styles.filterTab} ${
                  activeTab === "adjust" ? styles.active : ""
                }`}
                onClick={() => setActiveTab("adjust")}
              >
                Điều chỉnh
              </button>
              <span
                className={styles.tabIndicator}
                style={{
                  transform:
                    activeTab === "adjust"
                      ? "translateX(100%)"
                      : "translateX(0%)",
                }}
                aria-hidden="true"
              />
            </div>

            <div key={activeTab} className={styles.panelBody}>
              {activeTab === "filter"
                ? renderFiltersContent()
                : renderAdjustmentsContent()}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
