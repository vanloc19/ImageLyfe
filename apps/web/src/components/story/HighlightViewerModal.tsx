"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Link2,
  MoreHorizontal,
  Pause,
  Play,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Highlight } from "@/services/HighlightService";
import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import {
  canRouteVideoAudio,
  isMobileVideoEnvironment,
  prepareVideoAudio,
  releaseVideoAudio,
  shouldUseVideoCrossOrigin,
  supportsVideoPreload,
} from "@/utils/iosVideoPool";
import AmbientGlow from "@/components/common/AmbientGlow";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import { sendMessage as sendMessageApi } from "@/services/MessengerService";
import { hasClientAuthSession } from "@/utils/authSession";
import { isActiveCallMediaLocked, subscribeActiveCallMediaLock } from "@/utils/callMediaLock";
import styles from "./HighlightViewerModal.module.scss";
import storyStyles from "./StoryModal.module.scss";

interface HighlightViewerModalProps {
  highlights: Highlight[];
  initialAlbumIndex: number;
  isOwner: boolean;
  ownerUsername?: string;
  ownerId?: string;
  onClose: () => void;
  onDeleteHighlight?: (highlightId: string) => Promise<void> | void;
}

const IMAGE_DURATION_MS = 5000;

function formatRelativeAge(iso?: string): string {
  if (!iso) return "2 tuần";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "2 tuần";
  const diffMs = Math.max(0, Date.now() - ts);
  const hours = Math.floor(diffMs / 3600000);
  if (hours < 24) return `${Math.max(1, hours)} giờ`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày`;
  const weeks = Math.floor(days / 7);
  return `${Math.max(1, weeks)} tuần`;
}

function getSlotClass(offset: number): string {
  if (offset === 0) return styles.albumCardCenter;
  if (offset === -1) return styles.albumCardLeft1;
  if (offset === 1) return styles.albumCardRight1;
  if (offset === -2) return styles.albumCardLeft2;
  if (offset === 2) return styles.albumCardRight2;
  return offset < 0 ? styles.albumCardOffLeft : styles.albumCardOffRight;
}

export default function HighlightViewerModal({
  highlights,
  initialAlbumIndex,
  isOwner,
  ownerUsername = "",
  ownerId = "",
  onClose,
  onDeleteHighlight,
}: HighlightViewerModalProps) {
  const router = useRouter();
  // Width/height per slide; anything wider than near-9:16 is shown whole with edge glows.
  const [slideRatios, setSlideRatios] = useState<Record<string, number>>({});
  const recordRatio = (src: string, width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    const ratio = width / height;
    setSlideRatios((prev) => (prev[src] === ratio ? prev : { ...prev, [src]: ratio }));
  };
  const [albumIdx, setAlbumIdx] = useState(
    Math.max(0, Math.min(highlights.length - 1, initialAlbumIndex)),
  );
  const [slideIdx, setSlideIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const sendingReplyRef = useRef(false);
  const [likedSlides, setLikedSlides] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);

  const activeVideo = useRef<HTMLVideoElement | null>(null);
  const bindVideo = useCallback((video: HTMLVideoElement | null) => {
    const previous = activeVideo.current;
    if (previous && previous !== video) {
      previous.pause();
      previous.muted = true;
      releaseVideoAudio(previous);
      if (previous.readyState >= 1) previous.currentTime = 0;
    }
    activeVideo.current = video;
    setVideoEl(video);
  }, []);

  // Smooth modal open/close animation states
  const [isMounted, setIsMounted] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  // Mobile interactive horizontal swipe state
  const [dragX, setDragX] = useState(0);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    locked: "x" | "y" | null;
  } | null>(null);

  const elapsedImageMsRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setIsMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const requestClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      onClose();
    }, 210);
  }, [isClosing, onClose]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const album = highlights[albumIdx];
  const items = album?.items || [];
  const item = items[slideIdx];
  const slideKey = `${album?._id || albumIdx}:${item?._id || slideIdx}`;
  const isLiked = Boolean(likedSlides[slideKey]);
  const callLocked = React.useSyncExternalStore(
    subscribeActiveCallMediaLock, isActiveCallMediaLocked, () => false,
  );
  const effectivePaused =
    paused || callLocked || isInputFocused || showMoreMenu || dragX !== 0;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2000);
  }, []);

  const ensureHighlightAuth = useCallback(() => {
    if (hasClientAuthSession()) return true;
    onClose();
    router.push("/accounts/login");
    return false;
  }, [onClose, router]);

  const selectAlbum = useCallback(
    (nextAlbumIdx: number) => {
      if (nextAlbumIdx < 0 || nextAlbumIdx >= highlights.length) return;
      setAlbumIdx(nextAlbumIdx);
      setSlideIdx(0);
      setProgress(0);
      elapsedImageMsRef.current = 0;
      lastTickRef.current = null;
      setShowMoreMenu(false);
      setPaused(false);
    },
    [highlights.length],
  );

  const goNext = useCallback(() => {
    setShowMoreMenu(false);
    if (slideIdx < items.length - 1) {
      setSlideIdx((s) => s + 1);
      setProgress(0);
      elapsedImageMsRef.current = 0;
      lastTickRef.current = null;
    } else if (albumIdx < highlights.length - 1) {
      setAlbumIdx((a) => a + 1);
      setSlideIdx(0);
      setProgress(0);
      elapsedImageMsRef.current = 0;
      lastTickRef.current = null;
    } else {
      requestClose();
    }
  }, [albumIdx, highlights.length, items.length, requestClose, slideIdx]);

  const goPrev = useCallback(() => {
    setShowMoreMenu(false);
    if (slideIdx > 0) {
      setSlideIdx((s) => s - 1);
      setProgress(0);
      elapsedImageMsRef.current = 0;
      lastTickRef.current = null;
    } else if (albumIdx > 0) {
      const prevAlbum = highlights[albumIdx - 1];
      setAlbumIdx(albumIdx - 1);
      setSlideIdx(Math.max(0, (prevAlbum?.items?.length || 1) - 1));
      setProgress(0);
      elapsedImageMsRef.current = 0;
      lastTickRef.current = null;
    }
  }, [albumIdx, highlights, slideIdx]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputFocused) {
        if (e.key === "Escape") {
          (document.activeElement as HTMLElement | null)?.blur();
        }
        return;
      }
      if (e.key === "Escape") requestClose();
      if (e.key === "ArrowRight") goNext();
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      }
      if (e.key.toLowerCase() === "m") setMuted((m) => !m);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrev, isInputFocused, requestClose]);

  // Reset image progress whenever active album/slide changes
  useEffect(() => {
    elapsedImageMsRef.current = 0;
    lastTickRef.current = null;
    setProgress(0);
    if (item?.mediaType !== "video") {
      setVideoEl(null);
    }
  }, [albumIdx, slideIdx, item?.media, item?.mediaType]);

  // Sync HTMLVideoElement play/pause with iOS webkit-playsinline + NotAllowedError muted fallback
  useEffect(() => {
    if (!videoEl || activeVideo.current !== videoEl || item?.mediaType !== "video") return;
    let cancelled = false;
    videoEl.playsInline = true;
    videoEl.setAttribute("playsinline", "true");
    videoEl.setAttribute("webkit-playsinline", "true");
    // Ref cleanup also mutes the element when React reattaches the same slide.
    videoEl.muted = muted;
    if (effectivePaused) {
      videoEl.pause();
    } else {
      prepareVideoAudio(videoEl);
      const p = videoEl.play();
      if (p && typeof p.catch === "function") {
        p.catch((err: unknown) => {
          const errName =
            err && typeof err === "object" && "name" in err
              ? String((err as { name?: string }).name)
              : "";
          if (cancelled || activeVideo.current !== videoEl || errName === "AbortError") return;
          if (!videoEl.muted) {
            videoEl.muted = true;
            setMuted(true);
            videoEl.play().catch(() => {});
          }
        });
      }
    }
    return () => { cancelled = true; };
  }, [effectivePaused, videoEl, item?.mediaType, muted]);

  // Smooth pausable progress timer for image slides
  useEffect(() => {
    if (!item || item.mediaType === "video") return;
    if (effectivePaused) {
      lastTickRef.current = null;
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      elapsedImageMsRef.current += delta;
      const ratio = Math.min(1, elapsedImageMsRef.current / IMAGE_DURATION_MS);
      setProgress(ratio);
      if (ratio >= 1) {
        goNext();
      } else {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [albumIdx, slideIdx, item, effectivePaused, goNext]);

  const compatibleVideoSrc = useMemo(
    () =>
      item?.mediaType === "video" ? getCompatibleVideoUrl(item.media) : "",
    [item?.media, item?.mediaType],
  );

  // Mobile touch-swipe between Highlight albums with live finger tracking
  const handleTouchStart = (e: React.TouchEvent) => {
    if (isInputFocused || e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      locked: null,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!start.locked) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        start.locked = "x";
      } else if (Math.abs(dy) > 12) {
        start.locked = "y";
      } else {
        return;
      }
    }
    if (start.locked === "x") {
      // Elastic resistance at the first/last album boundaries
      const atEdge =
        (dx > 0 && albumIdx === 0) ||
        (dx < 0 && albumIdx === highlights.length - 1);
      setDragX(atEdge ? dx * 0.28 : dx);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (e.type === "touchcancel" || !start || start.locked !== "x" || !e.changedTouches.length || e.touches.length) {
      setDragX(0);
      return;
    }
    // The final touchmove can be coalesced when the finger reverses direction.
    const dx = e.changedTouches[0].clientX - start.x;
    const threshold = 64;
    if (dx < -threshold && albumIdx < highlights.length - 1) {
      selectAlbum(albumIdx + 1);
    } else if (dx > threshold && albumIdx > 0) {
      selectAlbum(albumIdx - 1);
    }
    setDragX(0);
  };

  if (!album || !item) return null;

  // The foreground viewer owns its next slide even when background pools are suspended.
  const canWarmNext = supportsVideoPreload();
  const canGoPrev = slideIdx > 0 || albumIdx > 0;
  const canGoNext =
    slideIdx < items.length - 1 || albumIdx < highlights.length - 1;
  const activeAge = formatRelativeAge(item.createdAt || album.createdAt);

  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!ensureHighlightAuth()) return;
    const trimmed = replyText.trim();
    const receiver = ownerId || ownerUsername;
    if (!trimmed || !receiver || sendingReplyRef.current) return;
    sendingReplyRef.current = true;
    setSendingReply(true);
    setReplyText("");
    try {
      await sendMessageApi(receiver, trimmed, undefined, undefined, {
        mediaUrl: item.media,
        mediaType: item.mediaType === "video" ? "video" : "image",
        storyId: item._id,
        authorId: ownerId,
        authorUsername: ownerUsername,
        reaction: false,
      });
      showToast("Đã gửi tin nhắn trả lời");
    } catch {
      setReplyText((prev) => prev || trimmed);
      showToast("Không thể gửi tin nhắn lúc này");
    } finally {
      sendingReplyRef.current = false;
      setSendingReply(false);
    }
  };

  const handleCopyShareLink = async () => {
    setShowMoreMenu(false);
    if (typeof window === "undefined") return;
    const targetUrl = ownerUsername
      ? `${window.location.origin}/${encodeURIComponent(ownerUsername)}`
      : window.location.href;
    try {
      await navigator.clipboard.writeText(targetUrl);
      showToast("Đã sao chép liên kết");
    } catch {
      showToast("Không thể sao chép liên kết");
    }
  };

  const overlayClass = [
    styles.overlay,
    isMounted && !isClosing ? styles.overlayVisible : "",
    isClosing ? styles.overlayClosing : "",
  ]
    .filter(Boolean)
    .join(" ");

  const stageClass = [
    styles.carouselStage,
    isMounted && !isClosing ? styles.carouselStageVisible : "",
    isClosing ? styles.carouselStageClosing : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={overlayClass}
      role="dialog"
      aria-modal="true"
      aria-label={`Tin nổi bật ${album.title}`}
    >
      {/* Top-left Imagelyfe wordmark (desktop) */}
      <button
        type="button"
        className={styles.wordmarkBtn}
        onClick={requestClose}
        aria-label="Imagelyfe"
      >
        <ImagelyfeLogo
          variant="wordmark"
          fontSize="1.95rem"
          forceTheme="dark"
        />
      </button>

      {/* Top-right Close button (desktop) */}
      <button
        type="button"
        className={styles.closeDesktopBtn}
        onClick={requestClose}
        aria-label="Đóng tin nổi bật"
      >
        <X size={28} strokeWidth={2} />
      </button>

      {/* Persistent Physical 5-Card Morphing Stage */}
      <div
        className={stageClass}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClick={() => {
          if (showMoreMenu) setShowMoreMenu(false);
        }}
      >
        {/* Reused Ambient Glow fixed smoothly behind the active center card (desktop only) */}
        {!isMobileVideoEnvironment() && (
          <div className={styles.ambientHost} aria-hidden="true">
            {item.mediaType === "video" ? (
              <AmbientGlow
                src={compatibleVideoSrc}
                type="video"
                videoElement={videoEl}
                variant="story"
                active={!effectivePaused || Boolean(videoEl)}
              />
            ) : (
              <div className={styles.photoAmbientLayer}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={item.media}
                  src={item.media}
                  alt=""
                  className={styles.photoAmbientImg}
                  draggable={false}
                />
              </div>
            )}
          </div>
        )}

        {/* External Left & Right Navigation Arrows beside center card */}
        <div className={styles.navArrowHost}>
          {canGoPrev && (
            <button
              type="button"
              className={`${styles.navArrow} ${styles.navPrev}`}
              onClick={goPrev}
              aria-label="Tin trước"
            >
              <ChevronLeft size={18} strokeWidth={2.5} />
            </button>
          )}
          {canGoNext && (
            <button
              type="button"
              className={`${styles.navArrow} ${styles.navNext}`}
              onClick={goNext}
              aria-label="Tin tiếp theo"
            >
              <ChevronRight size={18} strokeWidth={2.5} />
            </button>
          )}
        </div>

        {/* Render all Highlights persistently so CSS transform morphs scale & position seamlessly */}
        {highlights.map((hl, idx) => {
          const offset = idx - albumIdx;
          // Only mount cards within ±3 of active index for crisp 60fps performance
          if (Math.abs(offset) > 3) return null;

          const isActive = offset === 0;
          const slotClass = getSlotClass(offset);
          const hlItems = hl.items || [];
          const warmFirst = offset === 1 && slideIdx === items.length - 1 &&
            hlItems[0]?.mediaType === "video" && canWarmNext;
          const hlCover = hl.coverUrl || hlItems[0]?.media || "";

          // Live finger-tracking override on mobile drag
          let dragStyle: React.CSSProperties | undefined;
          if (dragX !== 0) {
            if (isActive) {
              const shrink = Math.min(0.06, Math.abs(dragX) / 1400);
              dragStyle = {
                transform: `translate3d(${dragX}px, 0, 0) scale(${1 - shrink})`,
              };
            } else if (offset === 1) {
              dragStyle = {
                transform: `translate3d(calc(100vw + ${dragX}px), 0, 0) scale(${
                  0.95 + Math.min(0.05, Math.abs(dragX) / 1800)
                })`,
                opacity: 1,
              };
            } else if (offset === -1) {
              dragStyle = {
                transform: `translate3d(calc(-100vw + ${dragX}px), 0, 0) scale(${
                  0.95 + Math.min(0.05, Math.abs(dragX) / 1800)
                })`,
                opacity: 1,
              };
            }
          }

          return (
            <div
              key={hl._id}
              className={`${styles.albumCard} ${slotClass} ${
                dragX !== 0 ? styles.albumCardDragging : ""
              }`}
              style={dragStyle}
            >
              {/* Side Preview Overlay (fades out smoothly as card expands to center) */}
              <button
                type="button"
                className={`${styles.sidePreviewOverlay} ${
                  isActive ? styles.sidePreviewHidden : ""
                }`}
                tabIndex={isActive ? -1 : 0}
                aria-hidden={isActive}
                aria-label={`Chuyển sang tin nổi bật ${hl.title}`}
                onClick={() => {
                  if (!isActive) selectAlbum(idx);
                }}
              >
                {hlCover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={hlCover}
                    alt={hl.title}
                    className={styles.sideBg}
                    draggable={false}
                  />
                )}
                <div className={styles.sideScrim} />
                <div className={styles.sideContent}>
                  <div className={styles.sideAvatar}>
                    {hlCover ? (
                      <Image
                        src={hlCover}
                        alt={hl.title}
                        fill
                        sizes="56px"
                        unoptimized={
                          hlCover.startsWith("data:") ||
                          hlCover.startsWith("blob:")
                        }
                        className="object-cover"
                      />
                    ) : (
                      <span className="text-ig-heading font-bold text-white grid place-items-center w-full h-full">
                        {hl.title.charAt(0).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <span className={styles.sideTitle}>{hl.title}</span>
                  <span className={styles.sideAge}>
                    {formatRelativeAge(hlItems[0]?.createdAt || hl.createdAt)}
                  </span>
                </div>
              </button>

              {/* Active Media Sliding Track (smooth horizontal transition between slides) */}
              {(isActive || warmFirst) && (
                <div className={styles.mediaViewport} hidden={!isActive}>
                  <div
                    className={styles.slideTrack}
                    style={{
                      transform: `translate3d(${-slideIdx * 100}%, 0, 0)`,
                    }}
                  >
                    {hlItems.map((sl, sIdx) => {
                      const isCurrentSlide = isActive && sIdx === slideIdx;
                      const preloadVideo = sl.mediaType === "video" &&
                        (warmFirst ? sIdx === 0 : sIdx === slideIdx + 1 && canWarmNext);
                      const isNeighborSlide = isActive && Math.abs(sIdx - slideIdx) === 1;
                      const videoSrc = (isCurrentSlide || preloadVideo) && sl.mediaType === "video"
                        ? getCompatibleVideoUrl(sl.media) : "";
                      const routeAudio = canRouteVideoAudio(videoSrc);
                      const slideRatio = slideRatios[sl.media] || 0;
                      const isWide = slideRatio > 0.65;
                      const glowSrc = sl.mediaType === "video"
                        ? getVideoPosterUrl(sl.media, sl.posterUrl)
                        : sl.media;
                      return (
                        <div
                          key={sl._id || sIdx}
                          className={styles.slideItem}
                        >
                          {isWide && glowSrc && (isCurrentSlide || preloadVideo) && (
                            <div
                              aria-hidden="true"
                              className={storyStyles.innerAmbientStage}
                              style={{ aspectRatio: String(slideRatio), zIndex: 1 }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={glowSrc} alt="" draggable={false} className={storyStyles.innerAmbientTop} />
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={glowSrc} alt="" draggable={false} className={storyStyles.innerAmbientBottom} />
                            </div>
                          )}
                          {isCurrentSlide || preloadVideo ? (
                            sl.mediaType === "video" ? (
                              <video
                                key={sl.media}
                                ref={isCurrentSlide ? bindVideo : undefined}
                                crossOrigin={routeAudio || shouldUseVideoCrossOrigin(sl.media) ? "anonymous" : undefined}
                                src={videoSrc}
                                // Not `poster`: iOS ignores object-fit on it and draws it small first.
                                style={{ background: `url("${getVideoPosterUrl(sl.media, sl.posterUrl)}") center / ${isWide ? "contain" : "cover"} no-repeat`, objectFit: isWide ? "contain" : "cover" }}
                                onLoadedMetadata={(e) => recordRatio(sl.media, e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
                                autoPlay={!routeAudio && isCurrentSlide && !effectivePaused}
                                playsInline
                                preload="auto"
                                muted={!isCurrentSlide || muted}
                                className={styles.mediaEl}
                                onTimeUpdate={(e) => {
                                  const v = e.currentTarget;
                                  if (isCurrentSlide && v.duration > 0) {
                                    setProgress(
                                      Math.min(1, v.currentTime / v.duration),
                                    );
                                  }
                                }}
                                onEnded={isCurrentSlide ? goNext : undefined}
                              />
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={sl.media}
                                alt={sl.caption || hl.title}
                                style={isWide ? { objectFit: "contain" } : undefined}
                                onLoad={(e) => recordRatio(sl.media, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
                                className={styles.mediaEl}
                                draggable={false}
                              />
                            )
                          ) : isNeighborSlide ? (
                            // Render real poster/image for adjacent slides so slide transitions never flash black
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={
                                sl.mediaType === "video"
                                  ? getVideoPosterUrl(sl.media, sl.posterUrl) || hlCover
                                  : sl.media
                              }
                              alt=""
                              className={styles.mediaEl}
                              draggable={false}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {isActive && (
                <>
                  {/* Active HUD (fades in smoothly as card expands into center) */}
                  <div
                    className={`${styles.activeHud} ${styles.activeHudVisible}`}
                  >
                    <div className={styles.topScrim} />

                    {/* Segmented Progress Bars */}
                    <div className={styles.progressTrackRow}>
                      {hlItems.map((sl, sIdx) => {
                        const pct =
                          sIdx < slideIdx
                            ? 100
                            : sIdx > slideIdx
                              ? 0
                              : Math.round(progress * 100);
                        return (
                          <div
                            key={sl._id || sIdx}
                            className={styles.progressSegment}
                          >
                            <div
                              className={styles.progressFill}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Card Header */}
                    <div className={styles.cardHeader}>
                      <div className={styles.cardIdentity}>
                        <div className={styles.cardAvatar}>
                          {hlCover && (
                            <Image
                              src={hlCover}
                              alt={hl.title}
                              fill
                              sizes="32px"
                              unoptimized={
                                hlCover.startsWith("data:") ||
                                hlCover.startsWith("blob:")
                              }
                              className="object-cover"
                            />
                          )}
                        </div>
                        <div className={styles.cardMeta}>
                          <div className={styles.cardTitleRow}>
                            <span className={styles.cardTitle}>{hl.title}</span>
                            <span className={styles.cardAge}>{activeAge}</span>
                          </div>
                          {ownerUsername && (
                            <span className={styles.cardSubline}>
                              {ownerUsername}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className={styles.cardControls}>
                        <button
                          type="button"
                          className={styles.controlBtn}
                          aria-label={muted ? "Bật âm thanh" : "Tắt âm thanh"}
                          onClick={() => setMuted((m) => !m)}
                        >
                          {muted ? (
                            <VolumeX size={19} />
                          ) : (
                            <Volume2 size={19} />
                          )}
                        </button>

                        <button
                          type="button"
                          className={styles.controlBtn}
                          aria-label={paused ? "Tiếp tục" : "Tạm dừng"}
                          onClick={() => setPaused((p) => !p)}
                        >
                          {paused ? (
                            <Play size={18} fill="currentColor" />
                          ) : (
                            <Pause size={18} fill="currentColor" />
                          )}
                        </button>

                        <button
                          type="button"
                          className={styles.controlBtn}
                          aria-label="Tùy chọn khác"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowMoreMenu((v) => !v);
                          }}
                        >
                          <MoreHorizontal size={20} />
                        </button>

                        <button
                          type="button"
                          className={`${styles.controlBtn} ${styles.mobileCloseBtn}`}
                          aria-label="Đóng tin nổi bật"
                          onClick={requestClose}
                        >
                          <X size={21} />
                        </button>

                        {showMoreMenu && (
                          <div className={styles.moreMenu} role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreMenuItem}
                              onClick={handleCopyShareLink}
                            >
                              <Link2 size={16} />
                              <span>Sao chép liên kết</span>
                            </button>
                            {isOwner && !hl.isVirtual && onDeleteHighlight && (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={deleting}
                                className={`${styles.moreMenuItem} ${styles.moreMenuDanger}`}
                                onClick={async () => {
                                  if (deleting) return;
                                  setDeleting(true);
                                  try {
                                    await onDeleteHighlight(hl._id);
                                    requestClose();
                                  } finally {
                                    setDeleting(false);
                                  }
                                }}
                              >
                                <Trash2 size={16} />
                                <span>
                                  {deleting ? "Đang xóa..." : "Xóa tin nổi bật"}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Tap Zones (Prev / Next) */}
                    <button
                      type="button"
                      aria-label="Mục trước"
                      onClick={goPrev}
                      className={styles.tapZonePrev}
                    />
                    <button
                      type="button"
                      aria-label="Mục tiếp theo"
                      onClick={goNext}
                      className={styles.tapZoneNext}
                    />

                    {toast && <div className={styles.toastPill}>{toast}</div>}

                    {/* Bottom Caption + ImageLyfeReply / Like / Share bar */}
                    <div className={styles.bottomArea}>
                      {item.caption && (
                        <p className={styles.captionText}>{item.caption}</p>
                      )}

                      {!isOwner && (
                        <div className={styles.replyRow}>
                          <form
                            className={styles.replyForm}
                            onSubmit={handleSendReply}
                          >
                            <input
                              type="text"
                              value={replyText}
                              onChange={(e) => setReplyText(e.target.value)}
                              onFocus={() => {
                                if (!ensureHighlightAuth()) return;
                                setIsInputFocused(true);
                              }}
                              onBlur={() => setIsInputFocused(false)}
                              placeholder={`Trả lời ${ownerUsername || hl.title}...`}
                              aria-label={`Trả lời ${ownerUsername || hl.title}`}
                              className={styles.replyInput}
                              disabled={sendingReply}
                            />
                          </form>

                          <button
                            type="button"
                            className={styles.bottomActionBtn}
                            aria-label={
                              isLiked
                                ? "Bỏ thích tin nổi bật"
                                : "Thích tin nổi bật"
                            }
                            onClick={() => {
                              if (!ensureHighlightAuth()) return;
                              setLikedSlides((prev) => ({
                                ...prev,
                                [slideKey]: !prev[slideKey],
                              }));
                            }}
                          >
                            <Heart
                              size={24}
                              strokeWidth={1.9}
                              className={
                                isLiked ? styles.likedHeart : undefined
                              }
                            />
                          </button>

                          <button
                            type="button"
                            className={styles.bottomActionBtn}
                            aria-label={
                              replyText.trim()
                                ? "Gửi trả lời"
                                : "Chia sẻ tin nổi bật"
                            }
                            onClick={() => {
                              if (replyText.trim()) {
                                void handleSendReply();
                              } else {
                                void handleCopyShareLink();
                              }
                            }}
                          >
                            <Send size={22} strokeWidth={1.9} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
