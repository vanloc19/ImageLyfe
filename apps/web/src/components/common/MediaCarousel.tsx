"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { Post, PostMediaItem } from "@/types/Home";
import VideoPlayer from "./VideoPlayer";
import { requiresMediaGestureElement } from "@/utils/iosVideoPool";
import {
  isVideoModalLocked,
  subscribeModalLock,
  subscribeModalSync,
} from "./videoPlayerCoordinator";
import IgSlideArrow from "./IgSlideArrow";
import styles from "./MediaCarousel.module.scss";

export function getPostMediaItems(
  post: Pick<Post, "fileUrl" | "type" | "media">,
): PostMediaItem[] {
  if (Array.isArray(post.media) && post.media.length > 0) {
    return post.media.filter((item) => Boolean(item?.url));
  }
  if (post.fileUrl) {
    return [{ url: post.fileUrl, type: post.type || "image" }];
  }
  return [];
}

interface MediaCarouselProps {
  postId?: string;
  items: PostMediaItem[];
  mediaRatios: Record<number, number>;
  isMobile: boolean;
  alt?: string;
  objectFit?: "cover" | "contain";
  rounded?: boolean;
  dotsPlacement?: "overlay" | "below";
  showCounter?: boolean;
  autoPlayVideo?: boolean;
  autoAdvance?: boolean;
  forcePaused?: boolean;
  showProgressBar?: boolean;
  onVideoClick?: (
    item: PostMediaItem,
    index: number,
    currentTime: number,
    originRect?: { top: number; left: number; width: number; height: number },
  ) => void;
  initialIndex?: number;
  initialVideoTime?: number;
  initialPosterUrl?: string;
  isModalPlayer?: boolean;
  showFullscreen?: boolean;
  videoRef?: React.Ref<HTMLVideoElement>;
  onImageLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  onVideoLoadedMetadata?: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
  onActiveMediaDimensions?: (dims: { width: number; height: number }) => void;
  onMediaDimensions?: (
    index: number,
    dims: { width: number; height: number },
  ) => void;
  onActiveIndexChange?: (index: number, item: PostMediaItem) => void;
  onActiveVideoElement?: (el: HTMLVideoElement | null) => void;
  hasPrevBoundary?: boolean;
  hasNextBoundary?: boolean;
  onPrevBoundary?: () => void;
  onNextBoundary?: () => void;
}

const DOT_SLOT_PX = 10;

function getImageLyfeDotLayout(active: number, total: number) {
  if (total <= 4) {
    return {
      scales: Array.from({ length: total }, () => 1),
      viewportWidth: total * DOT_SLOT_PX,
      translateX: 0,
    };
  }

  // ImageLyfe3-dot full-size core window [coreStart .. coreStart + 2]
  // Dots immediately outside shrink to 0.67 (medium), next outer to 0.42 (tiny), rest 0.
  const coreStart = Math.max(0, Math.min(total - 3, active - 1));
  const coreEnd = coreStart + 2;

  const scales: number[] = [];
  let firstVisible = total - 1;
  let lastVisible = 0;

  for (let i = 0; i < total; i++) {
    let scale = 0;
    if (i >= coreStart && i <= coreEnd) {
      scale = 1;
    } else if (i === coreStart - 1 || i === coreEnd + 1) {
      scale = 0.67;
    } else if (i === coreStart - 2 || i === coreEnd + 2) {
      scale = 0.42;
    }
    scales.push(scale);
    if (scale > 0) {
      if (i < firstVisible) firstVisible = i;
      if (i > lastVisible) lastVisible = i;
    }
  }

  const visibleSlots = Math.min(total, 7);
  const viewportWidth = visibleSlots * DOT_SLOT_PX;
  const visibleCenter = (firstVisible + lastVisible) / 2;
  const translateX =
    viewportWidth / 2 - (visibleCenter * DOT_SLOT_PX + DOT_SLOT_PX / 2);

  return { scales, viewportWidth, translateX };
}

export default function MediaCarousel({
  postId,
  items,
  mediaRatios,
  isMobile,
  alt = "Post",
  objectFit = "cover",
  rounded = false,
  dotsPlacement = "overlay",
  showCounter = false,
  autoPlayVideo = false,
  autoAdvance = false,
  forcePaused = false,
  showProgressBar = true,
  onVideoClick,
  initialIndex = 0,
  initialVideoTime = 0,
  initialPosterUrl,
  isModalPlayer = false,
  showFullscreen = false,
  videoRef,
  onImageLoad,
  onVideoLoadedMetadata,
  onActiveMediaDimensions,
  onMediaDimensions,
  onActiveIndexChange,
  onActiveVideoElement,
  hasPrevBoundary = false,
  hasNextBoundary = false,
  onPrevBoundary,
  onNextBoundary,
}: MediaCarouselProps) {
  const clampedInitialIndex = Math.max(
    0,
    Math.min(
      Math.max(0, items.length - 1),
      Math.floor(Number.isFinite(initialIndex) ? initialIndex : 0),
    ),
  );
  const [index, setIndex] = useState(clampedInitialIndex);
  const [initialVideoTargetIndex, setInitialVideoTargetIndex] =
    useState(clampedInitialIndex);
  const [initialVideoTimeConsumed, setInitialVideoTimeConsumed] =
    useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [instantTransition, setInstantTransition] = useState(false);
  const [modalLocked, setModalLocked] = useState(false);
  const imageAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const viewportRef = useRef<HTMLDivElement>(null);
  const pointerStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lockedAxis: "x" | "y" | null;
  } | null>(null);
  const dimsByIndexRef = useRef<
    Record<number, { width: number; height: number }>
  >({});
  const videoElsByIndexRef = useRef<Record<number, HTMLVideoElement | null>>(
    {},
  );

  const safeIndex = Math.min(index, Math.max(0, items.length - 1));
  const hasMultiple = items.length > 1;
  const canPrev = safeIndex > 0 || (hasPrevBoundary && Boolean(onPrevBoundary));
  const canNext =
    safeIndex < items.length - 1 ||
    (hasNextBoundary && Boolean(onNextBoundary));
  const canDrag = hasMultiple || canPrev || canNext;
  const activeItem = items[safeIndex];
  const firstItemUrl = items[0]?.url || "";
  const prevFirstItemUrlRef = useRef(firstItemUrl);

  const onActiveIndexChangeRef = useRef(onActiveIndexChange);
  onActiveIndexChangeRef.current = onActiveIndexChange;
  const onActiveVideoElementRef = useRef(onActiveVideoElement);
  onActiveVideoElementRef.current = onActiveVideoElement;
  const onActiveMediaDimensionsRef = useRef(onActiveMediaDimensions);
  onActiveMediaDimensionsRef.current = onActiveMediaDimensions;
  const onMediaDimensionsRef = useRef(onMediaDimensions);
  onMediaDimensionsRef.current = onMediaDimensions;

  // Reset slide index & dimension cache smoothly when the carousel receives a different post
  useEffect(() => {
    if (prevFirstItemUrlRef.current === firstItemUrl) return;
    prevFirstItemUrlRef.current = firstItemUrl;
    setIndex(clampedInitialIndex);
    setInitialVideoTargetIndex(clampedInitialIndex);
    setInitialVideoTimeConsumed(false);
    setDragOffsetPx(0);
    dimsByIndexRef.current = {};
    videoElsByIndexRef.current = {};
  }, [firstItemUrl, clampedInitialIndex]);

  useEffect(() => {
    if (!initialVideoTimeConsumed && safeIndex !== initialVideoTargetIndex) {
      setInitialVideoTimeConsumed(true);
    }
  }, [safeIndex, initialVideoTargetIndex, initialVideoTimeConsumed]);

  const activeItemUrl = activeItem?.url;
  const activeItemType = activeItem?.type;

  useEffect(() => {
    if (!activeItemUrl || !activeItemType) return;
    onActiveIndexChangeRef.current?.(safeIndex, {
      url: activeItemUrl,
      type: activeItemType,
    });
    onActiveVideoElementRef.current?.(
      activeItemType === "video"
        ? videoElsByIndexRef.current[safeIndex] || null
        : null,
    );
  }, [safeIndex, activeItemUrl, activeItemType]);

  useEffect(() => {
    if (!activeItemUrl || !activeItemType) return;
    const cached = dimsByIndexRef.current[safeIndex];
    if (cached && cached.width > 0 && cached.height > 0) {
      onActiveMediaDimensionsRef.current?.(cached);
      return;
    }
    if (activeItemType !== "video" && typeof window !== "undefined") {
      let cancelled = false;
      const probe = new window.Image();
      probe.onload = () => {
        if (cancelled || probe.naturalWidth <= 0 || probe.naturalHeight <= 0) {
          return;
        }
        const dims = { width: probe.naturalWidth, height: probe.naturalHeight };
        dimsByIndexRef.current[safeIndex] = dims;
        onActiveMediaDimensionsRef.current?.(dims);
      };
      probe.src = activeItemUrl;
      return () => {
        cancelled = true;
      };
    }
  }, [safeIndex, activeItemUrl, activeItemType]);

  useEffect(() => {
    setModalLocked(isVideoModalLocked());
    return subscribeModalLock((locked) => {
      setModalLocked(locked);
    });
  }, []);

  // Sync feed carousel instantly behind the exiting PostModal so slide & frame match seamlessly
  useEffect(() => {
    if (isModalPlayer || !postId) return;
    return subscribeModalSync((state) => {
      if (state.postId !== postId) return;
      const targetIdx =
        typeof state.slideIndex === "number"
          ? Math.max(0, Math.min(items.length - 1, Math.floor(state.slideIndex)))
          : safeIndex;
      if (targetIdx !== safeIndex) {
        setInstantTransition(true);
        setIndex(targetIdx);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setInstantTransition(false);
          });
        });
      }
      const targetVideo = videoElsByIndexRef.current[targetIdx];
      if (targetVideo && Number.isFinite(state.currentTime) && state.currentTime >= 0) {
        delete targetVideo.dataset.userPaused;
        const applySeek = () => {
          try {
            targetVideo.currentTime = state.currentTime;
          } catch {
            // ignore seek failure if metadata unavailable
          }
        };
        if (targetVideo.readyState >= 1) {
          applySeek();
        } else {
          targetVideo.addEventListener("loadedmetadata", applySeek, { once: true });
        }
      }
    });
  }, [isModalPlayer, postId, items.length, safeIndex]);

  // Reset slide video to 0 cleanly when entering a slide via navigation or auto-advance
  const resetSlideVideo = useCallback((targetIdx: number) => {
    const video = videoElsByIndexRef.current[targetIdx];
    if (video) {
      delete video.dataset.userPaused;
      try {
        video.currentTime = 0;
      } catch {
        // Ignore if metadata not loaded yet
      }
    }
  }, []);

  const navigateToSlide = useCallback(
    (nextIdx: number) => {
      if (items.length === 0) return;
      const normalized =
        ((nextIdx % items.length) + items.length) % items.length;
      resetSlideVideo(normalized);
      setIndex(normalized);
    },
    [items.length, resetSlideVideo],
  );

  // Auto-advance image slides in mixed feed carousels so continuous playback never stalls on a photo
  useEffect(() => {
    if (imageAdvanceTimerRef.current) {
      clearTimeout(imageAdvanceTimerRef.current);
      imageAdvanceTimerRef.current = null;
    }
    if (
      !autoAdvance ||
      !hasMultiple ||
      !autoPlayVideo ||
      modalLocked ||
      activeItemType !== "image"
    ) {
      return;
    }
    imageAdvanceTimerRef.current = setTimeout(() => {
      navigateToSlide(safeIndex + 1);
    }, 3500);
    return () => {
      if (imageAdvanceTimerRef.current) {
        clearTimeout(imageAdvanceTimerRef.current);
        imageAdvanceTimerRef.current = null;
      }
    };
  }, [
    autoAdvance,
    hasMultiple,
    autoPlayVideo,
    modalLocked,
    activeItemType,
    safeIndex,
    navigateToSlide,
  ]);

  if (items.length === 0) return null;

  const recordDimensions = (idx: number, width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    dimsByIndexRef.current[idx] = { width, height };
    onMediaDimensionsRef.current?.(idx, { width, height });
    if (idx === safeIndex) {
      onActiveMediaDimensionsRef.current?.({ width, height });
    }
  };

  const goPrev = (e?: React.SyntheticEvent) => {
    e?.stopPropagation();
    if (safeIndex > 0) {
      navigateToSlide(safeIndex - 1);
    } else if (hasPrevBoundary && onPrevBoundary) {
      onPrevBoundary();
    }
  };

  const goNext = (e?: React.SyntheticEvent) => {
    e?.stopPropagation();
    if (safeIndex < items.length - 1) {
      navigateToSlide(safeIndex + 1);
    } else if (hasNextBoundary && onNextBoundary) {
      onNextBoundary();
    }
  };

  const stopNavEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  // Mouse & touch pointer drag-to-slide with hard edge stops
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canDrag) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Do not hijack clicks on interactive controls (arrows, dots, video scrub/mute)
    if ((e.target as HTMLElement).closest("button, input, a")) return;

    pointerStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lockedAxis: null,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;

    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (!st.lockedAxis) {
      if (Math.hypot(dx, dy) < 6) return;
      if (Math.abs(dx) >= Math.abs(dy)) {
        st.lockedAxis = "x";
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture not available
        }
        setIsDragging(true);
      } else {
        st.lockedAxis = "y";
        return;
      }
    }

    if (st.lockedAxis !== "x") return;

    // Hard stop at real ends (no prev/next post fallback) so no blank track shows
    let nextOffset = dx;
    if (
      (safeIndex === 0 && dx > 0 && !(hasPrevBoundary && onPrevBoundary)) ||
      (safeIndex === items.length - 1 &&
        dx < 0 &&
        !(hasNextBoundary && onNextBoundary))
    ) {
      nextOffset = 0;
    }
    setDragOffsetPx(nextOffset);
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;

    if (st.lockedAxis === "x" && e.type === "pointerup") {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
      const dx = e.clientX - st.startX;
      const viewportW = viewportRef.current?.clientWidth || 400;
      const threshold = Math.min(84, viewportW * 0.14);

      if (dx < -threshold) {
        if (safeIndex < items.length - 1) {
          navigateToSlide(safeIndex + 1);
        } else if (hasNextBoundary && onNextBoundary) {
          onNextBoundary();
        }
      } else if (dx > threshold) {
        if (safeIndex > 0) {
          navigateToSlide(safeIndex - 1);
        } else if (hasPrevBoundary && onPrevBoundary) {
          onPrevBoundary();
        }
      }
    }

    pointerStateRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);
  };

  const renderDots = (placement: "overlay" | "below") => {
    const { scales, viewportWidth, translateX } = getImageLyfeDotLayout(
      safeIndex,
      items.length,
    );

    return (
      <div
        className={`${styles.dots} ${
          placement === "below" ? styles.dotsBelow : styles.dotsOverlay
        }`}
        role="tablist"
        aria-label={`Ảnh ${safeIndex + 1} trên ${items.length}`}
      >
        <div
          className={styles.dotsViewport}
          style={{ width: `${viewportWidth}px` }}
        >
          <div
            className={styles.dotsTrack}
            style={{ transform: `translate3d(${translateX}px, 0, 0)` }}
          >
            {items.map((_, idx) => {
              const scale = scales[idx] ?? 0;
              const isActive = idx === safeIndex;
              return (
                <div key={idx} className={styles.dotSlot}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={scale === 0 ? -1 : 0}
                    className={`${styles.dot} ${
                      placement === "below"
                        ? isActive
                          ? styles.dotBelowActive
                          : styles.dotBelowIdle
                        : isActive
                          ? styles.dotOverlayActive
                          : ""
                    }`}
                    style={{
                      transform: `scale(${scale})`,
                      opacity: scale === 0 ? 0 : 1,
                      pointerEvents: scale === 0 ? "none" : "auto",
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateToSlide(idx);
                    }}
                    aria-label={`Ảnh ${idx + 1} trên ${items.length}`}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={styles.carouselRoot} data-media-carousel="true">
      <div
        ref={viewportRef}
        className={`${styles.viewport} ${rounded ? styles.viewportRounded : ""} ${
          canDrag ? styles.viewportDraggable : ""
        } ${isDragging ? styles.viewportDragging : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
      >
        <div
          key={firstItemUrl}
          className={`${styles.track} ${isDragging || instantTransition ? styles.trackDragging : ""}`}
          style={{
            transform: `translate3d(calc(-${safeIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
          }}
        >
          {items.map((item, idx) => {
            const nextIdx = (safeIndex + 1) % items.length;
            const prevIdx = (safeIndex - 1 + items.length) % items.length;
            const nextNextIdx = (safeIndex + 2) % items.length;
            const shouldAutoPreload =
              (autoPlayVideo || isModalPlayer) &&
              (idx === safeIndex || idx === nextIdx || idx === prevIdx);
            const shouldMetaPreload =
              !shouldAutoPreload &&
              (autoPlayVideo || isModalPlayer) &&
              idx === nextNextIdx;
            const slidePreload: "auto" | "metadata" | "none" = shouldAutoPreload
              ? "auto"
              : shouldMetaPreload
                ? "metadata"
                : "none";
            const shouldLoop = !(autoAdvance && hasMultiple);
            const ratio = mediaRatios[idx];
            const slideFit = isMobile && ratio < 1 ? "cover" : objectFit;
            // Fit the entire player (including controls), not the viewport holding the arrows.
            const playerStyle = slideFit === "contain" && ratio > 0
              ? {
                  width: `min(100%, ${ratio * 100}cqh)`,
                  height: `min(100%, ${100 / ratio}cqw)`,
                }
              : undefined;

            return (
            <div key={`${item.url}-${idx}`} className={styles.slide}>
              {item.type === "video" ? (
                <VideoPlayer
                  ref={idx === safeIndex ? videoRef : undefined}
                  postId={postId}
                  slideIndex={idx}
                  src={item.url}
                  posterUrl={
                    !initialVideoTimeConsumed &&
                    idx === initialVideoTargetIndex &&
                    initialPosterUrl
                      ? initialPosterUrl
                      : item.posterUrl || undefined
                  }
                  initialTime={
                    !initialVideoTimeConsumed && idx === initialVideoTargetIndex
                      ? initialVideoTime
                      : 0
                  }
                  autoPlay={autoPlayVideo && idx === safeIndex}
                  routeEmbeddedAudio={isMobile}
                  // Only the autoplaying slide takes the pool (VideoPlayer gates it on autoPlay).
                  useSharedPool={isMobile && requiresMediaGestureElement()}
                  forcePaused={forcePaused}
                  preload={slidePreload}
                  loop={shouldLoop}
                  onEnded={() => {
                    if (
                      autoAdvance &&
                      hasMultiple &&
                      autoPlayVideo &&
                      !isVideoModalLocked() &&
                      idx === safeIndex
                    ) {
                      navigateToSlide(safeIndex + 1);
                    }
                  }}
                  playsInline
                  objectFit={slideFit}
                  containerStyle={playerStyle}
                  showProgressBar={showProgressBar}
                  showFullscreen={showFullscreen}
                  isModalPlayer={isModalPlayer}
                  onClick={
                    onVideoClick
                      ? (e) => {
                          e.stopPropagation();
                          const el = videoElsByIndexRef.current[idx];
                          const time =
                            el && Number.isFinite(el.currentTime)
                              ? el.currentTime
                              : 0;
                          const rect = e.currentTarget.getBoundingClientRect();
                          if (el && !el.paused) el.pause();
                          onVideoClick(item, idx, time, {
                            top: rect.top,
                            left: rect.left,
                            width: rect.width,
                            height: rect.height,
                          });
                        }
                      : undefined
                  }
                  onVideoElement={(el) => {
                    videoElsByIndexRef.current[idx] = el;
                    if (idx === safeIndex) {
                      onActiveVideoElement?.(el);
                    }
                  }}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    recordDimensions(idx, v.videoWidth, v.videoHeight);
                    if (idx === 0) onVideoLoadedMetadata?.(e);
                  }}
                />
              ) : (
                <Image
                  ref={(img) => {
                    if (
                      img &&
                      img.complete &&
                      img.naturalWidth > 0 &&
                      img.naturalHeight > 0 &&
                      !dimsByIndexRef.current[idx]
                    ) {
                      recordDimensions(idx, img.naturalWidth, img.naturalHeight);
                    }
                  }}
                  src={item.url}
                  alt={
                    hasMultiple ? `${alt} (${idx + 1}/${items.length})` : alt
                  }
                  fill
                  sizes="(max-width: 768px) 100vw, 820px"
                  loading="eager"
                  unoptimized={
                    item.url.startsWith("data:") ||
                    item.url.startsWith("blob:")
                  }
                  draggable={false}
                  className={styles.slideImage}
                  style={{ objectFit: slideFit }}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    recordDimensions(
                      idx,
                      img.naturalWidth,
                      img.naturalHeight,
                    );
                    if (idx === 0) onImageLoad?.(e);
                  }}
                />
              )}
            </div>
            );
          })}
        </div>

        {canPrev && (
          <span
            className={`${styles.navHitWrap} ${styles.navPrev}`}
            onPointerDown={stopNavEvent}
            onTouchStart={stopNavEvent}
            onMouseDown={stopNavEvent}
            onClick={goPrev}
          >
            <IgSlideArrow
              direction="prev"
              className={styles.navBtn}
              onClick={goPrev}
              ariaLabel={safeIndex > 0 ? "Ảnh trước" : "Bài viết trước"}
            />
          </span>
        )}

        {canNext && (
          <span
            className={`${styles.navHitWrap} ${styles.navNext}`}
            onPointerDown={stopNavEvent}
            onTouchStart={stopNavEvent}
            onMouseDown={stopNavEvent}
            onClick={goNext}
          >
            <IgSlideArrow
              direction="next"
              className={styles.navBtn}
              onClick={goNext}
              ariaLabel={
                safeIndex < items.length - 1
                  ? "Ảnh tiếp theo"
                  : "Bài viết tiếp theo"
              }
            />
          </span>
        )}

        {hasMultiple && showCounter && (
          <span className={styles.counter} aria-hidden="true">
            {safeIndex + 1}/{items.length}
          </span>
        )}

        {hasMultiple && dotsPlacement === "overlay" && renderDots("overlay")}
      </div>

      {hasMultiple && dotsPlacement === "below" && renderDots("below")}
    </div>
  );
}
