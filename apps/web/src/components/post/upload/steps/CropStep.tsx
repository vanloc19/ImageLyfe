import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  X,
  ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UploadPostProps } from "@/components/post/upload/UploadPostFlow";
import styles from "./CropStep.module.scss";

type AspectKey = "original" | "1:1" | "4:5" | "16:9" | "9:16";

function AspectIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
    </svg>
  );
}

function RatioShapeIcon({ kind }: { kind: AspectKey }) {
  if (kind === "original")
    return <ImageIcon size={18} strokeWidth={1.8} aria-hidden="true" />;
  if (kind === "1:1") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <rect x="4" y="4" width="16" height="16" rx="3" />
      </svg>
    );
  }
  if (kind === "4:5") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <rect x="6" y="3" width="12" height="18" rx="3" />
      </svg>
    );
  }
  if (kind === "9:16") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      </svg>
    );
  }
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="3" y="6" width="18" height="12" rx="3" />
    </svg>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rubberBand(value: number, limit: number): number {
  if (value > limit) {
    return limit + (value - limit) * 0.36;
  }
  if (value < -limit) {
    return -limit - (-limit - value) * 0.36;
  }
  return value;
}

export default function CropStep({
  mediaType,
  mediaPreview,
  mediaPreviews = [],
  mediaTypes = [],
  currentIndex = 0,
  onSelectIndex,
  onAddMoreFiles,
  onRemoveMedia,
  onReorderMedia,
  maxItems = 10,
  crop,
  videoEdit,
  includeVerticalRatio = false,
}: Pick<
  UploadPostProps,
  | "mediaType"
  | "mediaPreview"
  | "mediaPreviews"
  | "mediaTypes"
  | "currentIndex"
  | "onSelectIndex"
  | "onAddMoreFiles"
  | "onRemoveMedia"
  | "onReorderMedia"
  | "maxItems"
  | "crop"
  | "videoEdit"
  | "croppedAreaPixels"
> & { includeVerticalRatio?: boolean }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);
  const galleryTrackRef = useRef<HTMLDivElement>(null);
  const thumbRefs = useRef<(HTMLDivElement | null)[]>([]);
  const suppressThumbClickRef = useRef(false);

  const [videoMetaLoaded, setVideoMetaLoaded] = useState(false);
  const [videoMetaDuration, setVideoMetaDuration] = useState(0);
  const [videoCodecUnsupported, setVideoCodecUnsupported] = useState(false);

  const [galleryCanScrollLeft, setGalleryCanScrollLeft] = useState(false);
  const [galleryCanScrollRight, setGalleryCanScrollRight] = useState(false);
  const [draggingThumbIndex, setDraggingThumbIndex] = useState<number | null>(
    null,
  );
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [dragThumbDeltaX, setDragThumbDeltaX] = useState(0);

  const [stageSize, setStageSize] = useState({ width: 580, height: 580 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [openTool, setOpenTool] = useState<"ratio" | "zoom" | "gallery" | null>(
    null,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isZooming, setIsZooming] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(
    null,
  );

  const pointerStartRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  // Measure parent stage live so 1:1 crop frame fills 100% of parent container
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Hydrate naturalSize immediately if the image is already cached/decoded on mount
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    }
  }, [mediaPreview]);

  const isMediaReady = naturalSize.width > 0 && naturalSize.height > 0;
  const videoMuted = Boolean(videoEdit?.config.muteOriginalAudio);
  const videoDuration =
    videoEdit?.config.duration && videoEdit.config.duration > 0
      ? videoEdit.config.duration
      : videoMetaDuration;

  const naturalAspect = isMediaReady
    ? naturalSize.width / naturalSize.height
    : mediaType === "video"
      ? 9 / 16
      : 1;

  const activeAspectKey: AspectKey = crop?.aspectKey || "1:1";
  const targetAspect = useMemo(() => {
    if (activeAspectKey === "original") return naturalAspect;
    if (activeAspectKey === "9:16") return 9 / 16;
    if (activeAspectKey === "4:5") return 4 / 5;
    if (activeAspectKey === "16:9") return 16 / 9;
    return 1;
  }, [activeAspectKey, naturalAspect]);

  // Crop viewport fills the maximum inscribed rectangle inside parent stage (100% full on 1:1!)
  const { frameW, frameH } = useMemo(() => {
    const { width: sw, height: sh } = stageSize;
    if (sw <= 0 || sh <= 0) return { frameW: 580, frameH: 580 };
    if (sw / sh > targetAspect) {
      return { frameW: sh * targetAspect, frameH: sh };
    }
    return { frameW: sw, frameH: sw / targetAspect };
  }, [stageSize, targetAspect]);

  const zoom = crop?.zoom ?? 1;

  // Media (image OR video) covers 100% of the active crop viewport edge-to-edge at zoom=1
  const { baseScale, renderW, renderH, maxX, maxY } = useMemo(() => {
    if (naturalSize.width <= 0 || naturalSize.height <= 0) {
      return {
        baseScale: 1,
        renderW: frameW,
        renderH: frameH,
        maxX: 0,
        maxY: 0,
      };
    }
    const bs = Math.max(
      frameW / naturalSize.width,
      frameH / naturalSize.height,
    );
    const rw = naturalSize.width * bs * zoom;
    const rh = naturalSize.height * bs * zoom;
    return {
      baseScale: bs,
      renderW: rw,
      renderH: rh,
      maxX: Math.max(0, (rw - frameW) / 2),
      maxY: Math.max(0, (rh - frameH) / 2),
    };
  }, [naturalSize, frameW, frameH, zoom]);

  const rawCropX = crop?.crop.x ?? 0;
  const rawCropY = crop?.crop.y ?? 0;
  const clampedCropX = isMediaReady ? clamp(rawCropX, -maxX, maxX) : rawCropX;
  const clampedCropY = isMediaReady ? clamp(rawCropY, -maxY, maxY) : rawCropY;

  const displayX = dragOffset ? dragOffset.x : clampedCropX;
  const displayY = dragOffset ? dragOffset.y : clampedCropY;

  // Sync pixel-accurate crop rectangle whenever geometry / pan / zoom / aspect settles (both image & video)
  const lastPixelKeyRef = useRef("");
  const setCroppedAreaPixels = crop?.setCroppedAreaPixels;
  useEffect(() => {
    if (
      !setCroppedAreaPixels ||
      (mediaType !== "image" && mediaType !== "video") ||
      naturalSize.width <= 0 ||
      naturalSize.height <= 0 ||
      baseScale <= 0
    ) {
      return;
    }
    const totalScale = baseScale * zoom;
    const imgLeft = (frameW - renderW) / 2 + clampedCropX;
    const imgTop = (frameH - renderH) / 2 + clampedCropY;

    const x = clamp(
      Math.round(-imgLeft / totalScale),
      0,
      naturalSize.width - 1,
    );
    const y = clamp(
      Math.round(-imgTop / totalScale),
      0,
      naturalSize.height - 1,
    );
    const width = clamp(
      Math.round(frameW / totalScale),
      1,
      naturalSize.width - x,
    );
    const height = clamp(
      Math.round(frameH / totalScale),
      1,
      naturalSize.height - y,
    );

    const key = `${x},${y},${width},${height}`;
    if (key !== lastPixelKeyRef.current) {
      lastPixelKeyRef.current = key;
      setCroppedAreaPixels({ x, y, width, height });
    }
  }, [
    setCroppedAreaPixels,
    mediaType,
    naturalSize,
    baseScale,
    zoom,
    frameW,
    frameH,
    renderW,
    renderH,
    clampedCropX,
    clampedCropY,
  ]);

  // Keep persisted pan clamped when aspect ratio or zoom decreases (only after media dimensions load)
  const setCropFn = crop?.setCrop;
  useEffect(() => {
    if (!setCropFn || isDragging || !isMediaReady) return;
    if (
      Math.abs(rawCropX - clampedCropX) > 0.5 ||
      Math.abs(rawCropY - clampedCropY) > 0.5
    ) {
      setCropFn({ x: clampedCropX, y: clampedCropY });
    }
  }, [
    setCropFn,
    isDragging,
    isMediaReady,
    rawCropX,
    rawCropY,
    clampedCropX,
    clampedCropY,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      (mediaType !== "image" && mediaType !== "video") ||
      !crop ||
      e.button !== 0
    )
      return;
    if (openTool) setOpenTool(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      originX: clampedCropX,
      originY: clampedCropY,
    };
    setIsDragging(true);
    setDragOffset({ x: clampedCropX, y: clampedCropY });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    const nextX = rubberBand(start.originX + dx, maxX);
    const nextY = rubberBand(start.originY + dy, maxY);
    setDragOffset({ x: nextX, y: nextY });
  };

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const start = pointerStartRef.current;
      if (!start || start.pointerId !== e.pointerId) return;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
      const dx = e.clientX - start.clientX;
      const dy = e.clientY - start.clientY;
      // Clean click (< 4px move) on video toggles play/pause without interfering with drag-to-crop
      if (mediaType === "video" && Math.hypot(dx, dy) < 4) {
        const v = videoRef.current;
        if (v) {
          if (v.paused) v.play().catch(() => {});
          else v.pause();
        }
      }
      const snappedX = clamp(start.originX + dx, -maxX, maxX);
      const snappedY = clamp(start.originY + dy, -maxY, maxY);
      pointerStartRef.current = null;
      setIsDragging(false);
      setDragOffset(null);
      crop?.setCrop({ x: snappedX, y: snappedY });
    },
    [crop, maxX, maxY, mediaType],
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if ((mediaType !== "image" && mediaType !== "video") || !crop) return;
    e.preventDefault();
    const nextZoom = clamp(Number((zoom - e.deltaY * 0.0018).toFixed(3)), 1, 3);
    crop.setZoom(nextZoom);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((mediaType !== "image" && mediaType !== "video") || !crop) return;
    const step = 12;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      crop.setCrop({
        x: clamp(clampedCropX - step, -maxX, maxX),
        y: clampedCropY,
      });
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      crop.setCrop({
        x: clamp(clampedCropX + step, -maxX, maxX),
        y: clampedCropY,
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      crop.setCrop({
        x: clampedCropX,
        y: clamp(clampedCropY - step, -maxY, maxY),
      });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      crop.setCrop({
        x: clampedCropX,
        y: clamp(clampedCropY + step, -maxY, maxY),
      });
    }
  };

  const ratioOptions: { key: AspectKey; label: string; value: number }[] =
    mediaType === "video"
      ? [
          { key: "original", label: "Gốc", value: naturalAspect },
          { key: "1:1", label: "1:1", value: 1 },
          { key: "9:16", label: "9:16", value: 9 / 16 },
          { key: "16:9", label: "16:9", value: 16 / 9 },
        ]
      : [
          ...(includeVerticalRatio
            ? [{ key: "9:16" as const, label: "9:16", value: 9 / 16 }]
            : []),
          { key: "original", label: "Gốc", value: naturalAspect },
          { key: "1:1", label: "1:1", value: 1 },
          { key: "4:5", label: "4:5", value: 4 / 5 },
          { key: "16:9", label: "16:9", value: 16 / 9 },
        ];

  const isInteracting = isDragging || isZooming;
  const isModified = Boolean(
    crop &&
    (zoom > 1.01 || Math.abs(clampedCropX) > 1 || Math.abs(clampedCropY) > 1),
  );

  const zoomPercent = ((zoom - 1) / 2) * 100;
  const hasMultiple = mediaPreviews.length > 1;
  const canAddMore = mediaPreviews.length < maxItems;

  const updateGalleryScrollState = useCallback(() => {
    const el = galleryTrackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setGalleryCanScrollLeft(el.scrollLeft > 4);
    setGalleryCanScrollRight(el.scrollLeft < maxScroll - 4);
  }, []);

  useEffect(() => {
    if (openTool !== "gallery") return;
    const id = window.requestAnimationFrame(updateGalleryScrollState);
    const el = galleryTrackRef.current;
    if (!el) return () => window.cancelAnimationFrame(id);
    const ro = new ResizeObserver(updateGalleryScrollState);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(id);
      ro.disconnect();
    };
  }, [openTool, mediaPreviews.length, updateGalleryScrollState]);

  const scrollGalleryBy = (delta: number) => {
    const el = galleryTrackRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  const handleThumbPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    fromIndex: number,
  ) => {
    if (e.button !== 0 || !hasMultiple || !onReorderMedia) return;
    // Ignore pointer down on remove button
    if ((e.target as HTMLElement).closest("button[data-remove-thumb='true']")) {
      return;
    }

    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let latestTarget = fromIndex;

    const handleMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        setDraggingThumbIndex(fromIndex);
        setDropTargetIndex(fromIndex);
      }

      setDragThumbDeltaX(dx);

      // Gentle edge auto-scroll inside gallery track while dragging
      const track = galleryTrackRef.current;
      if (track) {
        const trackRect = track.getBoundingClientRect();
        if (ev.clientX < trackRect.left + 32) {
          track.scrollLeft -= 8;
        } else if (ev.clientX > trackRect.right - 32) {
          track.scrollLeft += 8;
        }
      }

      // Compute nearest thumbnail index by horizontal center
      let nearestIdx = fromIndex;
      let minDist = Infinity;
      for (let i = 0; i < mediaPreviews.length; i += 1) {
        const node = thumbRefs.current[i];
        if (!node) continue;
        const rect = node.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const dist = Math.abs(ev.clientX - centerX);
        if (dist < minDist) {
          minDist = dist;
          nearestIdx = i;
        }
      }
      latestTarget = nearestIdx;
      setDropTargetIndex(nearestIdx);
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);

      if (moved) {
        suppressThumbClickRef.current = true;
        window.setTimeout(() => {
          suppressThumbClickRef.current = false;
        }, 60);
        if (latestTarget !== fromIndex) {
          onReorderMedia(fromIndex, latestTarget);
        }
      }

      setDraggingThumbIndex(null);
      setDropTargetIndex(null);
      setDragThumbDeltaX(0);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  return (
    <div
      className={`${styles.cropContent} ${isInteracting ? styles.interacting : ""}`}
      onMouseDown={() => {
        if (openTool) setOpenTool(null);
      }}
    >
      <div ref={stageRef} className={styles.cropImageContainer}>
        {(mediaType === "image" || mediaType === "video") &&
          mediaPreview &&
          crop && (
            <div
              className={`${styles.cropViewport} ${
                isDragging ? styles.cropViewportDragging : ""
              }`}
              style={{
                width: `${frameW}px`,
                height: `${frameH}px`,
              }}
              tabIndex={0}
              role="application"
              aria-label={
                mediaType === "video"
                  ? "Kéo để căn chỉnh video trong khung cắt"
                  : "Kéo để căn chỉnh ảnh trong khung cắt"
              }
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              onWheel={handleWheel}
              onKeyDown={handleKeyDown}
            >
              {mediaType === "image" ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  ref={imgRef}
                  src={mediaPreview}
                  alt="Xem trước vùng cắt"
                  draggable={false}
                  className={`${styles.cropImg} ${
                    isDragging || !isMediaReady ? styles.cropImgDragging : ""
                  }`}
                  style={{
                    width: `${renderW}px`,
                    height: `${renderH}px`,
                    transform: `translate3d(${displayX}px, ${displayY}px, 0)`,
                  }}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setNaturalSize({
                        width: img.naturalWidth,
                        height: img.naturalHeight,
                      });
                    }
                  }}
                />
              ) : (
                <>
                  <video
                    ref={videoRef}
                    src={mediaPreview}
                    autoPlay
                    loop
                    muted={videoMuted}
                    playsInline
                    className={`${styles.cropImg} ${
                      isDragging || !isMediaReady ? styles.cropImgDragging : ""
                    }`}
                    style={{
                      width: `${renderW}px`,
                      height: `${renderH}px`,
                      transform: `translate3d(${displayX}px, ${displayY}px, 0)`,
                      objectFit: "cover",
                    }}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      const dur = Number.isFinite(v.duration) ? v.duration : 0;
                      setVideoMetaLoaded(true);
                      setVideoMetaDuration(dur);
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setVideoCodecUnsupported(false);
                        setNaturalSize({
                          width: v.videoWidth,
                          height: v.videoHeight,
                        });
                      } else {
                        setVideoCodecUnsupported(dur > 0);
                        setNaturalSize({ width: 576, height: 1024 });
                      }
                      if (videoEdit && dur > 0) {
                        const prev = videoEdit.config;
                        const patch: Partial<typeof prev> = {};
                        if (Math.abs(prev.duration - dur) > 0.2)
                          patch.duration = dur;
                        if (prev.trimEnd <= 0 || prev.trimEnd > dur + 0.1)
                          patch.trimEnd = dur;
                        if (v.videoWidth > 0 && prev.width !== v.videoWidth)
                          patch.width = v.videoWidth;
                        if (v.videoHeight > 0 && prev.height !== v.videoHeight)
                          patch.height = v.videoHeight;
                        if (Object.keys(patch).length > 0) {
                          videoEdit.onUpdate(patch);
                        }
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const v = e.currentTarget;
                      if (
                        videoEdit &&
                        videoEdit.config.trimEnd >
                          videoEdit.config.trimStart + 0.5
                      ) {
                        if (v.currentTime >= videoEdit.config.trimEnd) {
                          v.currentTime = videoEdit.config.trimStart;
                        }
                      }
                    }}
                  />
                  {videoMetaLoaded &&
                    videoCodecUnsupported &&
                    videoDuration > 0 && (
                      <div className={styles.videoCodecNotice}>
                        <strong>Video chuẩn HEVC (H.265)</strong>
                        <span>
                          Trình duyệt không giải mã được hình xem trước (âm
                          thanh vẫn phát). Hệ thống sẽ tự chuyển sang H.264 khi
                          đăng.
                        </span>
                      </div>
                    )}
                </>
              )}

              {/* Crisp ImageLyfe3x3 rule-of-thirds grid — shared 100% by both image and video */}
              <div
                className={`${styles.cropGrid} ${
                  isInteracting ? styles.cropGridVisible : ""
                }`}
                aria-hidden="true"
              >
                <span className={styles.gridV1} />
                <span className={styles.gridV2} />
                <span className={styles.gridH1} />
                <span className={styles.gridH2} />
              </div>
            </div>
          )}

        {/* Multi-media carousel prev/next arrows */}
        {hasMultiple && currentIndex > 0 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavPrev}`}
            aria-label="Ảnh trước"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => onSelectIndex?.(currentIndex - 1)}
          >
            <ChevronLeft size={18} strokeWidth={2.4} />
          </button>
        )}
        {hasMultiple && currentIndex < mediaPreviews.length - 1 && (
          <button
            type="button"
            className={`${styles.slideNavBtn} ${styles.slideNavNext}`}
            aria-label="Ảnh tiếp theo"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => onSelectIndex?.(currentIndex + 1)}
          >
            <ChevronRight size={18} strokeWidth={2.4} />
          </button>
        )}

        {/* Bottom pagination dots when multiple media */}
        {hasMultiple && (
          <div
            className={styles.slideDots}
            aria-label={`Ảnh ${currentIndex + 1} trên ${mediaPreviews.length}`}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {mediaPreviews.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`${styles.slideDot} ${
                  idx === currentIndex ? styles.slideDotActive : ""
                }`}
                aria-label={`Chuyển đến ảnh ${idx + 1}`}
                onClick={() => onSelectIndex?.(idx)}
              />
            ))}
          </div>
        )}

        {/* Official ImageLyfefloating corner controls over preview */}
        <div
          className={styles.floatingControls}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className={styles.leftControls}>
            {(mediaType === "image" || mediaType === "video") && crop && (
              <>
                <div className={styles.toolAnchor}>
                  {openTool === "ratio" && (
                    <div
                      id="crop-ratios"
                      className={styles.ratioPopover}
                      role="group"
                      aria-label="Tỷ lệ khung hình"
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setOpenTool(null);
                      }}
                    >
                      {ratioOptions.map((opt) => {
                        const active = activeAspectKey === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={active}
                            className={active ? styles.ratioActive : ""}
                            onClick={() => {
                              crop.setAspect(opt.value, opt.key);
                              crop.setCrop({ x: 0, y: 0 });
                              setOpenTool(null);
                            }}
                          >
                            <span>{opt.label}</span>
                            <RatioShapeIcon kind={opt.key} />
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <button
                    type="button"
                    className={`${styles.floatBtn} ${
                      openTool === "ratio" ? styles.floatBtnActive : ""
                    }`}
                    aria-label="Tỷ lệ khung hình"
                    aria-expanded={openTool === "ratio"}
                    aria-controls="crop-ratios"
                    onClick={() =>
                      setOpenTool((prev) => (prev === "ratio" ? null : "ratio"))
                    }
                  >
                    <AspectIcon />
                  </button>
                </div>

                {mediaType === "image" && (
                  <div className={styles.toolAnchor}>
                    {openTool === "zoom" && (
                      <div
                        id="crop-zoom"
                        className={styles.zoomPopover}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") setOpenTool(null);
                        }}
                      >
                        <input
                          type="range"
                          aria-label="Thu phóng"
                          min={1}
                          max={3}
                          step={0.01}
                          value={zoom}
                          aria-valuetext={`${Math.round(zoom * 100)}%`}
                          style={
                            {
                              "--fill-pct": `${zoomPercent}%`,
                            } as React.CSSProperties
                          }
                          onChange={(event) =>
                            crop.setZoom(Number(event.target.value))
                          }
                          onPointerDown={() => setIsZooming(true)}
                          onPointerUp={() => setIsZooming(false)}
                          onBlur={() => setIsZooming(false)}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      className={`${styles.floatBtn} ${
                        openTool === "zoom" ? styles.floatBtnActive : ""
                      }`}
                      aria-label="Thu phóng"
                      aria-expanded={openTool === "zoom"}
                      aria-controls="crop-zoom"
                      onClick={() =>
                        setOpenTool((prev) => (prev === "zoom" ? null : "zoom"))
                      }
                    >
                      <ZoomIn size={17} strokeWidth={2.1} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <div className={styles.rightControls}>
            {isModified && crop && (
              <button
                type="button"
                className={styles.floatBtn}
                aria-label="Đặt lại vị trí và thu phóng"
                title="Đặt lại vị trí và thu phóng"
                onClick={() => {
                  crop.setCrop({ x: 0, y: 0 });
                  crop.setZoom(1);
                }}
              >
                <RotateCcw size={16} strokeWidth={2.1} />
              </button>
            )}

            <div className={styles.toolAnchor}>
              {openTool === "gallery" && (
                <div
                  id="crop-gallery-tray"
                  className={styles.galleryPopover}
                  style={{
                    maxWidth: `${Math.max(240, stageSize.width - 28)}px`,
                  }}
                  role="region"
                  aria-label="Quản lý danh sách ảnh"
                >
                  <div
                    className={`${styles.galleryTrackShell} ${
                      galleryCanScrollLeft ? styles.galleryFadeLeft : ""
                    } ${galleryCanScrollRight ? styles.galleryFadeRight : ""}`}
                  >
                    <div
                      ref={galleryTrackRef}
                      className={styles.galleryTrack}
                      onScroll={updateGalleryScrollState}
                    >
                      {mediaPreviews.map((src, idx) => {
                        const isActive = idx === currentIndex;
                        const isDraggingThis = draggingThumbIndex === idx;
                        const isDropTarget =
                          draggingThumbIndex !== null &&
                          dropTargetIndex === idx &&
                          draggingThumbIndex !== idx;
                        return (
                          <div
                            key={`${idx}-${src.slice(0, 32)}`}
                            ref={(el) => {
                              thumbRefs.current[idx] = el;
                            }}
                            data-thumb-index={idx}
                            onPointerDown={(e) =>
                              handleThumbPointerDown(e, idx)
                            }
                            className={`${styles.galleryThumbWrap} ${
                              isActive ? styles.galleryThumbActive : ""
                            } ${
                              isDraggingThis ? styles.galleryThumbDragging : ""
                            } ${
                              isDropTarget ? styles.galleryThumbDropTarget : ""
                            }`}
                            style={
                              isDraggingThis
                                ? {
                                    transform: `translate3d(${dragThumbDeltaX}px, 0, 0) scale(1.06)`,
                                  }
                                : undefined
                            }
                            title={
                              hasMultiple
                                ? "Nhấn để chọn hoặc kéo thả để đổi vị trí"
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              className={styles.galleryThumbBtn}
                              onClick={() => {
                                if (suppressThumbClickRef.current) return;
                                onSelectIndex?.(idx);
                              }}
                              aria-label={`Chọn ảnh ${idx + 1}`}
                              aria-pressed={isActive}
                            >
                              {mediaTypes[idx] === "video" ? (
                                <video
                                  src={src}
                                  muted
                                  playsInline
                                  preload="metadata"
                                />
                              ) : (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={src}
                                  alt={`Ảnh ${idx + 1}`}
                                  draggable={false}
                                />
                              )}
                            </button>
                            {hasMultiple && isActive && (
                              <button
                                type="button"
                                data-remove-thumb="true"
                                className={styles.galleryRemoveBtn}
                                aria-label={`Xóa ảnh ${idx + 1}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveMedia?.(idx);
                                }}
                              >
                                <X size={12} strokeWidth={2.6} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {galleryCanScrollLeft && (
                      <button
                        type="button"
                        className={`${styles.galleryScrollBtn} ${styles.galleryScrollPrev}`}
                        aria-label="Cuộn khay ảnh sang trái"
                        onClick={() => scrollGalleryBy(-140)}
                      >
                        <ChevronLeft size={16} strokeWidth={2.6} />
                      </button>
                    )}

                    {galleryCanScrollRight && (
                      <button
                        type="button"
                        className={`${styles.galleryScrollBtn} ${styles.galleryScrollNext}`}
                        aria-label="Cuộn khay ảnh sang phải"
                        onClick={() => scrollGalleryBy(140)}
                      >
                        <ChevronRight size={16} strokeWidth={2.6} />
                      </button>
                    )}
                  </div>

                  {canAddMore && (
                    <button
                      type="button"
                      className={styles.galleryAddTile}
                      aria-label="Thêm ảnh hoặc video"
                      onClick={() => addMoreInputRef.current?.click()}
                    >
                      <Plus size={26} strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )}

              <input
                ref={addMoreInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                aria-label="Chọn thêm ảnh hoặc video"
                onChange={(e) => {
                  onAddMoreFiles?.(e.target.files);
                  e.target.value = "";
                }}
              />

              <button
                type="button"
                className={`${styles.floatBtn} ${
                  openTool === "gallery" ? styles.floatBtnActive : ""
                }`}
                aria-label="Thêm hoặc quản lý nhiều ảnh"
                aria-expanded={openTool === "gallery"}
                aria-controls="crop-gallery-tray"
                onClick={() =>
                  setOpenTool((prev) => (prev === "gallery" ? null : "gallery"))
                }
              >
                <Layers size={16} strokeWidth={2.1} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
