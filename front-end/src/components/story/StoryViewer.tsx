import React from "react";
import { useRouter } from "next/navigation";
import { Swiper, SwiperSlide } from "swiper/react";
import {
  ChevronLeft,
  ChevronRight,
  X,
  Volume2,
  VolumeX,
  Pause,
  Play,
  Music,
} from "lucide-react";
import Image from "next/image";
import ViewStory from "./ViewStory";
import InputStory from "./StoryInput";
import styles from "./StoryModal.module.scss";
import SwiperCore from "swiper";
import { useAdaptiveBackground } from "@/hooks/useAdaptiveBackground";
import { timeStory } from "@/hooks/useTimeStory";
import { useUser } from "@/hooks/useUser";
import {
  getSessionUserId,
  getSessionUsername,
  hasClientAuthSession,
} from "@/utils/authSession";
import IsProfile from "@/components/profile/ProfileOwnerOnly";
import { sendMessage as sendMessageApi } from "@/services/MessengerService";
import { socketService } from "@/libs/SocketClient";
import ViewStoryUi from "./ViewStoryUi";
import { USERNAME_ADMIN } from "@/utils/AppConfig";
import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { primeStoryVideoOnGesture } from "@/utils/iosVideoPool";
import AmbientGlow from "@/components/common/AmbientGlow";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import { StoryPooledVideoHost } from "./StoryPooledVideoHost";
import {
  type Author,
  type AuthorPreview,
  type Story,
  type StoryAuthorCarouselItem,
  type Viewer,
  getStoryMediaFit,
} from "./StoryTypes";

function getSlotClass(offset: number): string {
  if (offset === 0) return styles.storyCardCenter;
  if (offset === -1) return styles.storyCardLeft1;
  if (offset === 1) return styles.storyCardRight1;
  if (offset === -2) return styles.storyCardLeft2;
  if (offset === 2) return styles.storyCardRight2;
  return offset < 0 ? styles.storyCardOffLeft : styles.storyCardOffRight;
}

interface StoryUiProps {
  author: Author;
  stories: Story[];
  current: number;
  attachProgressBarFill: (el: HTMLDivElement | null) => void;
  isMuted: boolean;
  isPlaying: boolean;
  onViewersOpenChange?: (open: boolean) => void;
  isBuffering: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onClose: () => void;
  prevStory: () => void;
  nextStory: () => void;
  setIsMuted: React.Dispatch<React.SetStateAction<boolean>>;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  initialIndex: number;
  leadOffset?: number;
  hasPrevSentinel?: boolean;
  hasNextSentinel?: boolean;
  prevAuthorPreview?: AuthorPreview | null;
  nextAuthorPreview?: AuthorPreview | null;
  carouselAuthors?: StoryAuthorCarouselItem[];
  useDesktopCarousel?: boolean;
  onSelectAuthor?: (authorId: string) => void;
  swiperRef: React.MutableRefObject<SwiperCore | null>;
  handleSlideChange: (swiper: SwiperCore) => void;
  handleSlideChangeTransitionEnd?: (swiper: SwiperCore) => void;
  storyFitStyles: Record<string, "object-contain" | "object-cover">;
  setStoryFitStyles: React.Dispatch<
    React.SetStateAction<Record<string, "object-contain" | "object-cover">>
  >;
  activeVideoEl: HTMLVideoElement | null;
  setVideoRef: React.Dispatch<React.SetStateAction<HTMLVideoElement | null>>;
  uniqueViewerCount: number;
}

const StoryUi: React.FC<StoryUiProps> = ({
  author,
  stories,
  current,
  attachProgressBarFill,
  isMuted,
  isPlaying,
  onViewersOpenChange,
  hasPrev,
  hasNext,
  onClose,
  prevStory,
  nextStory,
  setIsMuted,
  setIsPlaying,
  initialIndex,
  leadOffset = 0,
  hasPrevSentinel = false,
  hasNextSentinel = false,
  prevAuthorPreview = null,
  nextAuthorPreview = null,
  carouselAuthors = [],
  useDesktopCarousel = false,
  onSelectAuthor,
  swiperRef,
  handleSlideChange,
  handleSlideChangeTransitionEnd,
  storyFitStyles,
  setStoryFitStyles,
  activeVideoEl,
  setVideoRef,
  uniqueViewerCount,
}) => {
  const router = useRouter();
  const story = stories[current];
  const { getSlideBackground } = useAdaptiveBackground(stories, current);
  const [message, setMessage] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const sendingRef = React.useRef(false);
  const heartSendingRef = React.useRef<Record<string, boolean>>({});
  const [likedStories, setLikedStories] = React.useState<Record<string, boolean>>({});
  const [feedbackToast, setFeedbackToast] = React.useState<string | null>(null);
  const [tapPlayFeedback, setTapPlayFeedback] = React.useState<
    "play" | "pause" | null
  >(null);
  const toastTimerRef = React.useRef<number | null>(null);
  const tapFeedbackTimerRef = React.useRef<number | null>(null);
  const [showViewers, setShowViewers] = React.useState(false);
  const [isMobile, setIsMobile] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false
  );
  const [isMounted, setIsMounted] = React.useState(false);
  const [viewportWidth, setViewportWidth] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1440
  );
  const [viewportHeight, setViewportHeight] = React.useState(() =>
    typeof window !== "undefined" ? window.innerHeight : 900
  );

  React.useEffect(() => {
    const raf = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  const [viewersByStory, setViewersByStory] = React.useState<
    Record<string, Viewer[]>
  >({});
  const [mediaDims, setMediaDims] = React.useState<
    Record<string, { w: number; h: number }>
  >({});
  const [sideCoverFits, setSideCoverFits] = React.useState<
    Record<string, "cover" | "contain">
  >({});
  const recordSideCoverFit = React.useCallback(
    (authorId: string, width: number, height: number) => {
      if (!width || !height) return;
      const fit: "cover" | "contain" = width / height > 0.85 ? "contain" : "cover";
      setSideCoverFits((prev) =>
        prev[authorId] === fit ? prev : { ...prev, [authorId]: fit }
      );
    },
    []
  );
  const mediaDimsRef = React.useRef<Record<string, { w: number; h: number }>>({});
  const authorIdRef = React.useRef<string>(author._id);
  authorIdRef.current = author._id;
  const swipeHandledAtRef = React.useRef<number>(0);
  const pointerDownRef = React.useRef<{
    x: number;
    y: number;
    time: number;
    slideAtStart: number;
    authorIdAtStart: string;
  } | null>(null);
  // Track index at touch start so edge-swiping past first/last slide jumps cleanly to prev/next author
  const touchStartSlideRef = React.useRef<number>(current + leadOffset);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const mediaWrapRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const checkMobile = () => {
      const nextMobile = window.innerWidth <= 768;
      setIsMobile(nextMobile);
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
      // Re-evaluate portrait full-height fit whenever viewport crosses responsive breakpoint
      const entries = Object.entries(mediaDimsRef.current);
      if (entries.length > 0) {
        setStoryFitStyles((prev) => {
          const updated = { ...prev };
          for (const [id, dim] of entries) {
            updated[id] = getStoryMediaFit(dim.w, dim.h, nextMobile);
          }
          return updated;
        });
      }
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, [setStoryFitStyles]);

  const { user } = useUser();
  const userId =
    user?.id ||
    user?._id ||
    (typeof window !== "undefined" ? getSessionUserId() : null);
  const currentUsername =
    user?.username ||
    (typeof window !== "undefined" ? getSessionUsername() : null);
  const receiverId = author._id;
  const isOwner = Boolean(
    (userId && author._id && userId === author._id) ||
      (currentUsername && author.username && currentUsername === author.username)
  );
  const canShowViewers = isOwner && showViewers;
  const viewers = React.useMemo(
    () => (isOwner && story?._id ? viewersByStory[story._id] || [] : []),
    [isOwner, story?._id, viewersByStory]
  );

  // Immediately close viewers sheet/panel and clear viewer state whenever switching to another user's story
  React.useEffect(() => {
    if (!isOwner) {
      setShowViewers(false);
      setViewersByStory({});
    }
  }, [isOwner, author._id]);

  React.useEffect(() => {
    onViewersOpenChange?.(canShowViewers);
    return () => {
      onViewersOpenChange?.(false);
    };
  }, [canShowViewers, onViewersOpenChange]);

  const showFeedback = React.useCallback((text: string) => {
    setFeedbackToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setFeedbackToast(null);
    }, 1800);
  }, []);

  React.useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (tapFeedbackTimerRef.current) {
        window.clearTimeout(tapFeedbackTimerRef.current);
      }
    };
  }, []);

  const ensureStoryAuth = React.useCallback(() => {
    if (userId || hasClientAuthSession()) return true;
    onClose();
    router.push("/accounts/login");
    return false;
  }, [userId, onClose, router]);

  const handleSendMessage = async () => {
    if (!ensureStoryAuth()) return;
    const trimmed = message.trim();
    if (!trimmed || !userId || !receiverId || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setMessage("");
    try {
      const storyMedia = story?.mediaUrl
        ? {
            mediaUrl: story.mediaUrl,
            mediaType: story.mediaType,
            storyId: story._id,
            authorId: author._id,
            authorUsername: author.username,
            reaction: false,
          }
        : undefined;
      await sendMessageApi(
        receiverId,
        trimmed,
        undefined,
        undefined,
        storyMedia
      );
      showFeedback("Đã gửi tin nhắn");
    } catch {
      setMessage((prev) => prev || trimmed);
      showFeedback("Không thể gửi tin nhắn lúc này");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  // Thả tim Story -> gửi tin nhắn chứa ❤️ kèm video/ảnh Story đó qua Messenger
  const handleHeartStory = async () => {
    if (!ensureStoryAuth()) return;
    if (!story?._id) return;
    const storyId = story._id;
    const nextLiked = !likedStories[storyId];
    setLikedStories((prev) => ({ ...prev, [storyId]: nextLiked }));
    if (!nextLiked || !userId || !receiverId || heartSendingRef.current[storyId]) {
      return;
    }

    heartSendingRef.current[storyId] = true;
    showFeedback("Đã gửi ❤️ vào tin nhắn");
    try {
      const storyMedia = story.mediaUrl
        ? {
            mediaUrl: story.mediaUrl,
            mediaType: story.mediaType,
            storyId,
            authorId: author._id,
            authorUsername: author.username,
            reaction: true,
          }
        : undefined;
      await sendMessageApi(
        receiverId,
        "❤️",
        undefined,
        undefined,
        storyMedia
      );
    } catch {
      // Keep optimistic heart UI even if offline
    } finally {
      heartSendingRef.current[storyId] = false;
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void handleSendMessage();
    }
  };

  React.useEffect(() => {
    if (!isOwner || !showViewers || !story?._id) return;
    const activeStoryId = story._id;
    const handleViewed = (data: { storyId: string; viewers: Viewer[] }) => {
      if (data && data.storyId === activeStoryId && Array.isArray(data.viewers)) {
        setViewersByStory((prev) => ({
          ...prev,
          [activeStoryId]: data.viewers,
        }));
      }
    };
    socketService.onStoryViewed(handleViewed);
    if (userId && typeof userId === "string") {
      socketService.emitStoryView({ storyId: activeStoryId, userId });
    }
    return () => {
      socketService.offStoryViewed(handleViewed);
    };
  }, [isOwner, showViewers, story?._id, userId]);

  // Clicking backdrop outside the Story card closes desktop side viewers panel if open, otherwise jumps to prev/next story
  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (canShowViewers) {
      setShowViewers(false);
      return;
    }
    const midX = window.innerWidth / 2;
    if (e.clientX < midX) {
      if (hasPrev) prevStory();
      else nextStory();
    } else {
      nextStory();
    }
  };

  // Prevent right-click / copy / drag everywhere except inside reply text input
  const blockMediaProtection = (e: React.SyntheticEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    e.preventDefault();
  };

  // Quick tap left/right OR horizontal swipe/drag on card (works identically on PC mouse & iOS/Android touch!)
  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, input, textarea, a")) return;
    pointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      slideAtStart: current + leadOffset,
      authorIdAtStart: author._id,
    };
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start) return;
    if ((e.target as HTMLElement).closest("button, input, textarea, a")) return;

    const signedDx = e.clientX - start.x;
    const absDx = Math.abs(signedDx);
    const absDy = Math.abs(e.clientY - start.y);
    const pressMs = Date.now() - start.time;

    // Plain tap/click on Story media toggles Play / Pause cleanly
    if (absDx < 10 && absDy < 10 && pressMs < 350) {
      const nextPlaying = !isPlaying;
      setIsPlaying(nextPlaying);
      setTapPlayFeedback(nextPlaying ? "play" : "pause");
      if (tapFeedbackTimerRef.current) {
        window.clearTimeout(tapFeedbackTimerRef.current);
      }
      tapFeedbackTimerRef.current = window.setTimeout(() => {
        setTapPlayFeedback(null);
      }, 560);
      return;
    }

    // Horizontal swipe/drag fallback when Swiper bounced back on a short swipe (<50% card width):
    // delegates directly to nextStory()/prevStory() so it matches the < / > arrow buttons 1:1.
    if (absDx >= 42 && absDx > absDy * 1.15) {
      window.setTimeout(() => {
        if (Date.now() - swipeHandledAtRef.current < 300) return;
        if (authorIdRef.current !== start.authorIdAtStart) return;
        const swiperIdx = swiperRef.current?.activeIndex;
        if (swiperIdx === undefined || swiperIdx === start.slideAtStart) {
          swipeHandledAtRef.current = Date.now();
          primeStoryVideoOnGesture();
          if (signedDx < -42) {
            nextStory();
          } else if (signedDx > 42 && hasPrev) {
            prevStory();
          }
        }
      }, 40);
    }
  };

  // Handle Swiper edge-swipe so swiping past last/first slide matches < / > arrow navigation cleanly
  // instead of rubber-banding back to the old slide!
  const handleSwiperTouchStart = (swiper: SwiperCore) => {
    touchStartSlideRef.current = swiper.activeIndex;
  };

  const handleSwiperTouchEnd = (swiper: SwiperCore) => {
    const diff = swiper.touches?.diff ?? 0;
    const startIdx = touchStartSlideRef.current;
    const swipeThreshold = 42;
    const lastRealSwiperIdx = leadOffset + stories.length - 1;

    if (
      !hasNextSentinel &&
      startIdx === lastRealSwiperIdx &&
      swiper.activeIndex === lastRealSwiperIdx &&
      diff < -swipeThreshold
    ) {
      swipeHandledAtRef.current = Date.now();
      primeStoryVideoOnGesture();
      nextStory();
      return;
    }

    if (
      !hasPrevSentinel &&
      startIdx === leadOffset &&
      swiper.activeIndex === leadOffset &&
      diff > swipeThreshold
    ) {
      if (hasPrev) {
        swipeHandledAtRef.current = Date.now();
        primeStoryVideoOnGesture();
        prevStory();
      }
    }
  };

  const isVideoStory = story?.mediaType === "video";
  const activeDims = story?._id ? mediaDims[story._id] : undefined;
  const activeRatio =
    activeDims && activeDims.h > 0 ? activeDims.w / activeDims.h : null;
  const isLandscapeOnDesktop = Boolean(
    !isMobile && activeRatio && activeRatio > 1.12
  );
  const wideDesktop = isLandscapeOnDesktop;
  const useDesktopSidePanel = !isMobile;

  const landscapeStageStyle = React.useMemo<React.CSSProperties | undefined>(() => {
    if (!wideDesktop || !activeRatio) return undefined;
    const clampedRatio = Math.max(1.2, Math.min(2.15, activeRatio));
    // Keep horizontal stories crisp inside a safe resolution-aware ceiling so low/mid-res videos never upscale & pixelate on large monitors
    const viewportCap =
      viewportWidth >= 2400
        ? canShowViewers
          ? Math.min(860, Math.max(520, viewportWidth - 780))
          : Math.min(
              980,
              Math.round(viewportWidth * 0.56),
              Math.max(520, viewportWidth - 260)
            )
        : viewportWidth >= 1920
        ? canShowViewers
          ? Math.min(720, Math.max(460, viewportWidth - 660))
          : Math.min(
              780,
              Math.round(viewportWidth * 0.56),
              Math.max(460, viewportWidth - 200)
            )
        : canShowViewers
        ? Math.min(620, Math.max(420, viewportWidth - 560))
        : Math.min(
            680,
            Math.round(viewportWidth * 0.56),
            Math.max(420, viewportWidth - 160)
          );
    const nativeSafeWidth = activeDims?.w
      ? Math.max(
          viewportWidth >= 2400 ? 640 : viewportWidth >= 1920 ? 520 : 440,
          Math.round(activeDims.w)
        )
      : viewportCap;
    const maxCardWidth = Math.min(viewportCap, nativeSafeWidth);
    const cardHeight =
      viewportWidth >= 2400
        ? Math.min(1380, Math.max(520, viewportHeight - 80))
        : viewportWidth >= 1920
        ? Math.min(1060, Math.max(460, viewportHeight - 56))
        : Math.min(860, Math.max(420, viewportHeight - 28));
    const availableMediaHeight = Math.max(240, cardHeight - 160);
    const nativeSafeHeight = activeDims?.h
      ? Math.max(260, Math.round(activeDims.h * 1.05))
      : availableMediaHeight;
    const safeMediaHeight = Math.min(availableMediaHeight, nativeSafeHeight);
    const idealWidth = Math.round(safeMediaHeight * clampedRatio);
    const minCardWidth = Math.min(420, maxCardWidth);
    const cardWidth = Math.max(minCardWidth, Math.min(idealWidth, maxCardWidth));
    return {
      width: `${cardWidth}px`,
      maxWidth: `${maxCardWidth}px`,
    };
  }, [wideDesktop, activeRatio, activeDims?.w, activeDims?.h, canShowViewers, viewportWidth, viewportHeight]);

  // Keep Swiper slide widths & translate offset strictly synchronized whenever the Story card resizes
  // (e.g. portrait -> landscape expansion or opening/closing desktop viewers panel) so adjacent slides never peek in.
  const syncSwiperLayout = React.useCallback(() => {
    const sw = swiperRef.current;
    if (!sw || sw.destroyed) return;
    sw.updateSize();
    sw.updateSlides();
    sw.updateProgress();
    sw.updateSlidesClasses();
    sw.slideTo(sw.activeIndex, 0, false);
  }, [swiperRef]);

  React.useEffect(() => {
    const el = mediaWrapRef.current;
    const stageEl = stageRef.current;
    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.propertyName === "width" || e.propertyName === "max-width") {
        syncSwiperLayout();
      }
    };
    stageEl?.addEventListener("transitionend", onTransitionEnd);

    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        syncSwiperLayout();
      });
      ro.observe(el);
    }

    return () => {
      stageEl?.removeEventListener("transitionend", onTransitionEnd);
      ro?.disconnect();
    };
  }, [syncSwiperLayout, wideDesktop]);

  React.useLayoutEffect(() => {
    syncSwiperLayout();
    const raf = window.requestAnimationFrame(syncSwiperLayout);
    return () => window.cancelAnimationFrame(raf);
  }, [syncSwiperLayout, wideDesktop, canShowViewers, landscapeStageStyle]);

  const viewerSheet = canShowViewers && (
    <ViewStoryUi
      sidePanel={useDesktopSidePanel}
      onClose={() => setShowViewers(false)}
      viewers={viewers}
      stories={stories}
      currentIndex={current}
      onSelectStory={(idx) => swiperRef.current?.slideTo(idx + leadOffset)}
    />
  );

  const effectiveCarousel = React.useMemo<StoryAuthorCarouselItem[]>(() => {
    const fallbackItem: StoryAuthorCarouselItem = {
      author,
      coverUrl:
        story?.mediaType === "video"
          ? getVideoPosterUrl(story.mediaUrl) || author.profilePicture || ""
          : story?.mediaUrl || author.profilePicture || "",
      mediaType: story?.mediaType || "image",
      createdAt: story?.createdAt,
      expiresAt: story?.expiresAt,
    };
    if (!carouselAuthors || carouselAuthors.length === 0) {
      return [fallbackItem];
    }
    const hasCurrent = carouselAuthors.some((c) => c.author._id === author._id);
    return hasCurrent ? carouselAuthors : [fallbackItem, ...carouselAuthors];
  }, [
    author,
    carouselAuthors,
    story?.createdAt,
    story?.expiresAt,
    story?.mediaType,
    story?.mediaUrl,
  ]);

  const activeAuthorIdx = Math.max(
    0,
    effectiveCarousel.findIndex((c) => c.author._id === author._id)
  );

  const stageCssVars = React.useMemo<React.CSSProperties | undefined>(() => {
    if (!landscapeStageStyle?.width) return undefined;
    return {
      "--active-w": String(landscapeStageStyle.width),
    } as React.CSSProperties;
  }, [landscapeStageStyle]);

  return (
    <div
      className={`fixed inset-0 z-[1150] flex items-center justify-center w-screen h-[100dvh] overflow-hidden ${
        styles.storyRoot
      } ${isMounted ? styles.storyRootVisible : ""} ${
        isOwner ? styles.container : styles.containerStory
      }`}
      onClick={handleBackdropClick}
      onContextMenu={blockMediaProtection}
      onCopy={blockMediaProtection}
      onDragStart={blockMediaProtection}
    >
      {/* Top-left Imagelyfe wordmark (desktop) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Imagelyfe"
        className={styles.wordmarkBtn}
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
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Đóng tin"
        className={styles.closeDesktopBtn}
      >
        <X size={28} strokeWidth={2} />
      </button>

      {/* Persistent Physical 5-Card Morphing Stage */}
      <div
        onClick={handleBackdropClick}
        style={stageCssVars}
        className={`${styles.carouselStage} ${
          isMounted ? styles.carouselStageVisible : ""
        } ${canShowViewers && useDesktopSidePanel ? styles.viewersOpen : ""}`}
      >
        {/* Ambient Glow fixed smoothly behind the active center card (desktop only — never mount on mobile/iOS) */}
        {!isMobile && (
          <div className={styles.ambientHost} aria-hidden="true">
            {isVideoStory ? (
              <AmbientGlow
                src={getCompatibleVideoUrl(story.mediaUrl)}
                type="video"
                videoElement={activeVideoEl}
                variant="story"
                active={isPlaying || Boolean(activeVideoEl)}
              />
            ) : story?.mediaUrl ? (
              <div className={styles.photoAmbientLayer}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={story.mediaUrl}
                  src={story.mediaUrl}
                  alt=""
                  className={styles.photoAmbientImg}
                  draggable={false}
                />
              </div>
            ) : null}
          </div>
        )}

        {/* External Left & Right Navigation Arrows beside active center card */}
        <div className={styles.navArrowHost}>
          {hasPrev && (
            <button
              type="button"
              className={`${styles.navArrow} ${styles.navPrev}`}
              onClick={(e) => {
                e.stopPropagation();
                prevStory();
              }}
              aria-label="Tin trước"
            >
              <ChevronLeft size={18} strokeWidth={2.5} />
            </button>
          )}
          {hasNext && (
            <button
              type="button"
              className={`${styles.navArrow} ${styles.navNext}`}
              onClick={(e) => {
                e.stopPropagation();
                nextStory();
              }}
              aria-label="Tin tiếp theo"
            >
              <ChevronRight size={18} strokeWidth={2.5} />
            </button>
          )}
        </div>

        {/* Render authors persistently inside ±3 window so CSS morphs scale & position seamlessly */}
        {effectiveCarousel.map((item, idx) => {
          const offset = idx - activeAuthorIdx;
          if (isMobile ? offset !== 0 : Math.abs(offset) > 3) return null;

          const isActive = offset === 0;
          const slotClass = getSlotClass(offset);
          const itemCover = item.coverUrl || item.author.profilePicture || "";
          const itemAge =
            item.author.username === USERNAME_ADMIN ||
            (item.expiresAt && new Date(item.expiresAt).getFullYear() >= 2090)
              ? "vĩnh viễn"
              : item.createdAt
              ? timeStory(item.createdAt)
              : "";

          return (
            <div
              key={item.author._id}
              data-story-card-offset={offset}
              className={`${styles.storyCardSlot} ${slotClass}`}
            >
              {/* Side Preview Overlay (fades out smoothly as card expands to center) */}
              {!isMobile && (
                <button
                  type="button"
                  className={`${styles.sidePreviewOverlay} ${
                    isActive ? styles.sidePreviewHidden : ""
                  }`}
                  tabIndex={isActive ? -1 : 0}
                  aria-hidden={isActive}
                  aria-label={`Chuyển sang tin của ${item.author.username}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isActive && (useDesktopCarousel || effectiveCarousel.length > 1)) {
                      onSelectAuthor?.(item.author._id);
                    }
                  }}
                >
                  {itemCover &&
                    (sideCoverFits[item.author._id] === "contain" ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={itemCover}
                          alt=""
                          aria-hidden="true"
                          className={styles.sideBgBlur}
                          draggable={false}
                        />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          ref={(img) => {
                            if (
                              img &&
                              img.complete &&
                              img.naturalWidth > 0 &&
                              !sideCoverFits[item.author._id]
                            ) {
                              recordSideCoverFit(
                                item.author._id,
                                img.naturalWidth,
                                img.naturalHeight
                              );
                            }
                          }}
                          src={itemCover}
                          alt={item.author.username}
                          data-side-thumb-fit="contain"
                          className={styles.sideBgContain}
                          draggable={false}
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            recordSideCoverFit(
                              item.author._id,
                              img.naturalWidth,
                              img.naturalHeight
                            );
                          }}
                        />
                      </>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        ref={(img) => {
                          if (
                            img &&
                            img.complete &&
                            img.naturalWidth > 0 &&
                            !sideCoverFits[item.author._id]
                          ) {
                            recordSideCoverFit(
                              item.author._id,
                              img.naturalWidth,
                              img.naturalHeight
                            );
                          }
                        }}
                        src={itemCover}
                        alt={item.author.username}
                        data-side-thumb-fit="cover"
                        className={styles.sideBg}
                        draggable={false}
                        onLoad={(e) => {
                          const img = e.currentTarget;
                          recordSideCoverFit(
                            item.author._id,
                            img.naturalWidth,
                            img.naturalHeight
                          );
                        }}
                      />
                    ))}
                  <div className={styles.sideScrim} />
                  <div className={styles.sideContent}>
                    <div
                      className={`${styles.sideAvatarRing} ${
                        !item.allViewed ? styles.sideAvatarUnseen : ""
                      }`}
                    >
                      <div className={styles.sideAvatar}>
                        {item.author.profilePicture ? (
                          <Image
                            src={item.author.profilePicture}
                            alt={item.author.username}
                            fill
                            sizes="64px"
                            unoptimized={
                              item.author.profilePicture.startsWith("data:") ||
                              item.author.profilePicture.startsWith("blob:")
                            }
                            className="object-cover"
                          />
                        ) : (
                          <span className="text-base font-bold text-white grid place-items-center w-full h-full">
                            {(item.author.username || "U")
                              .charAt(0)
                              .toUpperCase()}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className={styles.sideTitleRow}>
                      <span className={styles.sideTitle}>
                        {item.author.username}
                      </span>
                      {item.author.checkMark && (
                        <svg
                          aria-label="Đã xác minh"
                          fill="#0095F6"
                          height="13"
                          role="img"
                          viewBox="0 0 40 40"
                          width="13"
                          className="shrink-0"
                        >
                          <title>Đã xác minh</title>
                          <path
                            d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                            fillRule="evenodd"
                          />
                        </svg>
                      )}
                    </div>
                    {itemAge && (
                      <span className={styles.sideAge}>{itemAge}</span>
                    )}
                  </div>
                </button>
              )}

              {isActive && (
                <div
                  ref={stageRef}
                  className={`${styles.storyStage} ${
                    isLandscapeOnDesktop ? styles.storyStageLandscape : ""
                  } ${wideDesktop ? styles.wideStoryDesktop : ""}`}
                >
                  {/* Active Story Card Content */}
                  <div
                    onPointerDown={handleCardPointerDown}
                    onPointerUp={handleCardPointerUp}
                    onContextMenu={blockMediaProtection}
                    onDragStart={blockMediaProtection}
                    onCopy={blockMediaProtection}
                    className={styles.storyCard}
                  >
            {/* Progress bars & Header (separated above video on wide desktop, floating overlay on portrait & mobile) */}
            {wideDesktop ? (
              <div className={styles.wideTopBar}>
                <div className={styles.progressBar}>
                  {stories.map((s, idx) => (
                    <div
                      key={`${s._id}-${idx}`}
                      className="flex-1 h-[2.5px] bg-white/30 rounded-full relative overflow-hidden"
                    >
                      <div
                        ref={idx === current ? attachProgressBarFill : undefined}
                        className="h-full w-full bg-white rounded-full absolute left-0 top-0 origin-left will-change-transform"
                        style={
                          idx === current
                            ? { transition: "none" }
                            : {
                                transform: `scaleX(${idx < current ? 1 : 0})`,
                                transition: "none",
                              }
                        }
                      />
                    </div>
                  ))}
                </div>

                <div className={styles.header}>
                  <div className={styles.authorInfo}>
                    <Image
                      src={author.profilePicture || "/api/placeholder/40/40"}
                      alt={author.username}
                      width={34}
                      height={34}
                      draggable={false}
                      className="w-[34px] h-[34px] rounded-full object-cover border border-white/20 shrink-0 pointer-events-none"
                    />
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-white font-semibold text-sm truncate flex items-center gap-1">
                          {author.username}
                          {author.checkMark && (
                            <svg
                              aria-label="Đã xác minh"
                              fill="#0095F6"
                              height="12"
                              role="img"
                              viewBox="0 0 40 40"
                              width="12"
                              className="shrink-0"
                            >
                              <title>Đã xác minh</title>
                              <path
                                d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                                fillRule="evenodd"
                              />
                            </svg>
                          )}
                        </span>
                        <span className="text-xs text-white/70 shrink-0">
                          {author.username === USERNAME_ADMIN ||
                          (story?.expiresAt &&
                            new Date(story.expiresAt).getFullYear() >= 2090)
                            ? "vĩnh viễn"
                            : story?.createdAt
                            ? timeStory(story.createdAt)
                            : ""}
                        </span>
                      </div>

                      {story?.musicInfo?.nameMusic &&
                        story.showMusicCard !== false && (
                        <span className="text-[11px] text-white/85 flex items-center gap-1 truncate mt-0.5">
                          <Music className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {story.musicInfo.nameMusic}
                            {story.musicInfo.author
                              ? ` · ${story.musicInfo.author}`
                              : ""}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className={styles.controls}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMuted((m) => !m);
                      }}
                      aria-label={isMuted ? "Bật âm thanh" : "Tắt âm thanh"}
                      className={styles.controlBtn}
                    >
                      {isMuted ? (
                        <VolumeX className="w-[18px] h-[18px] text-white" />
                      ) : (
                        <Volume2 className="w-[18px] h-[18px] text-white" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPlaying((p) => !p);
                      }}
                      aria-label={isPlaying ? "Tạm dừng" : "Phát tiếp"}
                      className={styles.controlBtn}
                    >
                      {isPlaying ? (
                        <Pause className="w-[18px] h-[18px] text-white" />
                      ) : (
                        <Play className="w-[18px] h-[18px] text-white ml-0.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className={styles.progressBar}>
                  {stories.map((s, idx) => (
                    <div
                      key={`${s._id}-${idx}`}
                      className="flex-1 h-[2.5px] bg-white/30 rounded-full relative overflow-hidden"
                    >
                      <div
                        ref={idx === current ? attachProgressBarFill : undefined}
                        className="h-full w-full bg-white rounded-full absolute left-0 top-0 origin-left will-change-transform"
                        style={
                          idx === current
                            ? { transition: "none" }
                            : {
                                transform: `scaleX(${idx < current ? 1 : 0})`,
                                transition: "none",
                              }
                        }
                      />
                    </div>
                  ))}
                </div>

                {/* Top gradient scrim */}
                <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-black/72 via-black/35 to-transparent z-10 pointer-events-none" />

                {/* Header */}
                <div className={styles.header}>
                  <div className={styles.authorInfo}>
                    <Image
                      src={author.profilePicture || "/api/placeholder/40/40"}
                      alt={author.username}
                      width={34}
                      height={34}
                      draggable={false}
                      className="w-[34px] h-[34px] rounded-full object-cover border border-white/20 shrink-0 pointer-events-none"
                    />
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-white font-semibold text-sm truncate flex items-center gap-1">
                          {author.username}
                          {author.checkMark && (
                            <svg
                              aria-label="Đã xác minh"
                              fill="#0095F6"
                              height="12"
                              role="img"
                              viewBox="0 0 40 40"
                              width="12"
                              className="shrink-0"
                            >
                              <title>Đã xác minh</title>
                              <path
                                d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                                fillRule="evenodd"
                              />
                            </svg>
                          )}
                        </span>
                        <span className="text-xs text-white/70 shrink-0">
                          {author.username === USERNAME_ADMIN ||
                          (story?.expiresAt &&
                            new Date(story.expiresAt).getFullYear() >= 2090)
                            ? "vĩnh viễn"
                            : story?.createdAt
                            ? timeStory(story.createdAt)
                            : ""}
                        </span>
                      </div>

                      {story?.musicInfo?.nameMusic &&
                        story.showMusicCard !== false && (
                        <span className="text-[11px] text-white/85 flex items-center gap-1 truncate mt-0.5">
                          <Music className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {story.musicInfo.nameMusic}
                            {story.musicInfo.author
                              ? ` · ${story.musicInfo.author}`
                              : ""}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className={styles.controls}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMuted((m) => !m);
                      }}
                      aria-label={isMuted ? "Bật âm thanh" : "Tắt âm thanh"}
                      className={styles.controlBtn}
                    >
                      {isMuted ? (
                        <VolumeX className="w-[18px] h-[18px] text-white" />
                      ) : (
                        <Volume2 className="w-[18px] h-[18px] text-white" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPlaying((p) => !p);
                      }}
                      aria-label={isPlaying ? "Tạm dừng" : "Phát tiếp"}
                      className={styles.controlBtn}
                    >
                      {isPlaying ? (
                        <Pause className="w-[18px] h-[18px] text-white" />
                      ) : (
                        <Play className="w-[18px] h-[18px] text-white ml-0.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose();
                      }}
                      aria-label="Đóng tin"
                      className={`${styles.controlBtn} ${styles.mobileCloseBtn}`}
                    >
                      <X className="w-5 h-5 text-white" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Media Swiper — middle tier (100% unobstructed on wide desktop; full-card on portrait & mobile) */}
            <div
              ref={mediaWrapRef}
              className={
                wideDesktop
                  ? `${styles.wideMediaWrap} ${styles.mediaSwiperHost}`
                  : `flex-1 w-full h-full flex items-center justify-center overflow-hidden relative ${styles.mediaSwiperHost}`
              }
            >
              {/* Tap-to-pause/play center indicator */}
              {tapPlayFeedback && (
                <div className={styles.tapPlayPulse} aria-hidden="true">
                  {tapPlayFeedback === "pause" ? (
                    <Pause className="w-7 h-7 text-white fill-white" />
                  ) : (
                    <Play className="w-7 h-7 text-white fill-white ml-0.5" />
                  )}
                </div>
              )}

              {/* Custom dragged caption stays at its exact coordinate inside the media */}
              {wideDesktop && story?.caption && story.captionPos && (
                <div
                  className="absolute z-20 pointer-events-none max-w-[84%] text-center"
                  style={{
                    left: `${Math.min(90, Math.max(10, story.captionPos.x * 100))}%`,
                    top: `${Math.min(86, Math.max(14, story.captionPos.y * 100))}%`,
                    transform: "translate(-50%, -50%)",
                  }}
                >
                  <span className="inline-block px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-xs sm:text-sm font-medium leading-snug shadow-md">
                    {story.caption}
                  </span>
                </div>
              )}

              {wideDesktop && feedbackToast && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-xs font-medium shadow-lg whitespace-nowrap">
                  {feedbackToast}
                </div>
              )}
              <Swiper
                key={author._id}
                onSwiper={(swiper) => {
                  swiperRef.current = swiper;
                  window.requestAnimationFrame(syncSwiperLayout);
                }}
                initialSlide={initialIndex + leadOffset}
                slidesPerView={1}
                spaceBetween={16}
                observer={true}
                observeParents={true}
                speed={isMobile ? 140 : 300}
                allowTouchMove={true}
                resistanceRatio={0.45}
                onSlideChange={handleSlideChange}
                onSlideChangeTransitionEnd={handleSlideChangeTransitionEnd}
                onTouchStart={handleSwiperTouchStart}
                onTouchEnd={handleSwiperTouchEnd}
                className="w-full h-full"
              >
                {hasPrevSentinel && leadOffset > 0 && (
                  <SwiperSlide
                    key="sentinel-prev"
                    className={`flex items-center justify-center relative ${styles.slide}`}
                    style={{ backgroundColor: "#000000" }}
                  >
                    <div className="w-full h-full flex items-center justify-center bg-black relative select-none">
                      {prevAuthorPreview?.story && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={
                            prevAuthorPreview.story.mediaType === "video"
                              ? getVideoPosterUrl(prevAuthorPreview.story.mediaUrl) ||
                                prevAuthorPreview.author.profilePicture ||
                                ""
                              : prevAuthorPreview.story.mediaUrl
                          }
                          alt=""
                          draggable={false}
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      )}
                    </div>
                  </SwiperSlide>
                )}

                {stories.map((s, idx) => {
                  const fitClassForThisSlide =
                    storyFitStyles[s._id] || "object-cover";
                  const slideBackgroundColor = getSlideBackground(
                    s._id,
                    s.mediaType
                  );
                  const isNeighborSlide = Math.abs(idx - current) === 1;
                  const posterSrc =
                    s.mediaType.startsWith("video")
                      ? getVideoPosterUrl(s.mediaUrl)
                      : "";

                  return (
                    <SwiperSlide
                      key={`${author._id}-${s._id}-slide-${idx}`}
                      className={`flex items-center justify-center relative ${styles.slide}`}
                      style={{ backgroundColor: slideBackgroundColor }}
                    >
                      {idx === current ? (
                        s.mediaType.startsWith("video") ? (
                          <div className="w-full h-full flex items-center justify-center bg-black relative select-none">
                            {/* Poster sits directly beneath <video> so frame 0 paints immediately with zero black flicker */}
                            {posterSrc && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={posterSrc}
                                alt=""
                                draggable={false}
                                className={`absolute inset-0 w-full h-full ${fitClassForThisSlide} pointer-events-none`}
                              />
                            )}
                            <StoryPooledVideoHost
                              key={s._id}
                              storyId={s._id}
                              src={getCompatibleVideoUrl(s.mediaUrl)}
                              poster={posterSrc}
                              autoPlay={isPlaying}
                              muted={
                                s.audioUrl
                                  ? s.muteOriginalAudio !== false
                                  : isMuted
                              }
                              fitClass={fitClassForThisSlide}
                              setVideoRef={setVideoRef}
                              onLoadedMetadata={(video) => {
                                const dim = {
                                  w: video.videoWidth,
                                  h: video.videoHeight,
                                };
                                mediaDimsRef.current[s._id] = dim;
                                setMediaDims((prev) =>
                                  prev[s._id]?.w === dim.w &&
                                  prev[s._id]?.h === dim.h
                                    ? prev
                                    : { ...prev, [s._id]: dim }
                                );
                                const determinedFit = getStoryMediaFit(
                                  video.videoWidth,
                                  video.videoHeight,
                                  window.innerWidth <= 768
                                );
                                setStoryFitStyles((prevStyles) => ({
                                  ...prevStyles,
                                  [s._id]: determinedFit,
                                }));
                              }}
                              onEnded={() => {
                                nextStory();
                              }}
                            />
                          </div>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center relative select-none overflow-hidden">
                            <Image
                              src={s.mediaUrl}
                              alt={s.caption || "story"}
                              fill
                              priority
                              draggable={false}
                              unoptimized={
                                s.mediaUrl.startsWith("data:") ||
                                s.mediaUrl.startsWith("blob:")
                              }
                              onContextMenu={(e) => e.preventDefault()}
                              onDragStart={(e) => e.preventDefault()}
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                if (
                                  img.naturalWidth > 0 &&
                                  img.naturalHeight > 0
                                ) {
                                  const dim = {
                                    w: img.naturalWidth,
                                    h: img.naturalHeight,
                                  };
                                  mediaDimsRef.current[s._id] = dim;
                                  setMediaDims((prev) =>
                                    prev[s._id]?.w === dim.w &&
                                    prev[s._id]?.h === dim.h
                                      ? prev
                                      : { ...prev, [s._id]: dim }
                                  );
                                  const determinedFit = getStoryMediaFit(
                                    img.naturalWidth,
                                    img.naturalHeight,
                                    window.innerWidth <= 768
                                  );
                                  setStoryFitStyles((prevStyles) => ({
                                    ...prevStyles,
                                    [s._id]: determinedFit,
                                  }));
                                }
                              }}
                              className={`relative z-[1] ${fitClassForThisSlide} select-none pointer-events-none`}
                            />
                          </div>
                        )
                      ) : isNeighborSlide && s.mediaType.startsWith("video") ? (
                        <div className="w-full h-full flex items-center justify-center bg-black relative select-none">
                          {posterSrc && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={posterSrc}
                              alt=""
                              draggable={false}
                              className={`w-full h-full ${fitClassForThisSlide} pointer-events-none`}
                            />
                          )}
                        </div>
                      ) : isNeighborSlide ? (
                        <div className="w-full h-full flex items-center justify-center relative select-none">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={s.mediaUrl}
                            alt=""
                            draggable={false}
                            className={`w-full h-full ${fitClassForThisSlide} pointer-events-none`}
                          />
                        </div>
                      ) : (
                        <div className="w-full h-full" />
                      )}
                    </SwiperSlide>
                  );
                })}

                {hasNextSentinel && (
                  <SwiperSlide
                    key="sentinel-next"
                    className={`flex items-center justify-center relative ${styles.slide}`}
                    style={{ backgroundColor: "#000000" }}
                  >
                    <div className="w-full h-full flex items-center justify-center bg-black relative select-none">
                      {nextAuthorPreview?.story && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={
                            nextAuthorPreview.story.mediaType === "video"
                              ? getVideoPosterUrl(nextAuthorPreview.story.mediaUrl) ||
                                nextAuthorPreview.author.profilePicture ||
                                ""
                              : nextAuthorPreview.story.mediaUrl
                          }
                          alt=""
                          draggable={false}
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      )}
                    </div>
                  </SwiperSlide>
                )}
              </Swiper>
            </div>

            {/* Caption & Bottom Interaction Bar:
                - Wide desktop: clean bottom tier below the video (never obscures media)
                - Portrait desktop & mobile: unchanged floating overlay inside the card */}
            {wideDesktop ? (
              <>
                {feedbackToast && (
                  <div className="absolute bottom-[82px] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-xs font-medium shadow-lg whitespace-nowrap">
                    {feedbackToast}
                  </div>
                )}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={styles.wideBottomBar}
                >
                {story?.caption && !story.captionPos && (
                  <div className={styles.wideCaptionText}>{story.caption}</div>
                )}

                <IsProfile
                  profileId={author.username}
                  fallback={
                    <div className={styles.bottomReplyOverlay}>
                      <InputStory
                        message={message}
                        setMessage={setMessage}
                        handleSendMessage={handleSendMessage}
                        handleKeyPress={handleKeyPress}
                        isLiked={Boolean(story?._id && likedStories[story._id])}
                        onHeartClick={handleHeartStory}
                        onInputFocus={() => {
                          ensureStoryAuth();
                        }}
                        placeholder={`Trả lời ${author.username}...`}
                        sending={sending}
                      />
                    </div>
                  }
                >
                  <div className={styles.wideOwnerRow}>
                    <ViewStory
                      inline
                      uniqueViewerCount={uniqueViewerCount}
                      previewAvatars={viewers
                        .slice(0, 3)
                        .map((v) => v.profilePicture)
                        .filter((u): u is string => Boolean(u))}
                      onClick={() => {
                        if (isOwner) setShowViewers((v) => !v);
                      }}
                    />
                  </div>
                </IsProfile>
              </div>
              </>
            ) : (
              <>
                {/* Caption overlay — positioned at exact user-dragged coordinates when set */}
                {story?.caption && (
                  <div
                    className={
                      story.captionPos
                        ? "absolute z-20 pointer-events-none max-w-[84%] text-center"
                        : `absolute left-4 right-4 z-20 pointer-events-none text-center ${
                            isOwner ? "bottom-16" : "bottom-[76px]"
                          }`
                    }
                    style={
                      story.captionPos
                        ? {
                            left: `${Math.min(90, Math.max(10, story.captionPos.x * 100))}%`,
                            top: `${Math.min(86, Math.max(14, story.captionPos.y * 100))}%`,
                            transform: "translate(-50%, -50%)",
                          }
                        : undefined
                    }
                  >
                    <span className="inline-block px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-xs sm:text-sm font-medium leading-snug shadow-md">
                      {story.caption}
                    </span>
                  </div>
                )}

                {/* Feedback pill when heart or message sent */}
                {feedbackToast && (
                  <div className="absolute bottom-[112px] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-xs font-medium shadow-lg whitespace-nowrap">
                    {feedbackToast}
                  </div>
                )}

                {/* Owner viewer count OR floating translucent Reply Bar inside the full-height Story card */}
                <IsProfile
                  profileId={author.username}
                  fallback={
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={styles.bottomReplyOverlay}
                    >
                      <InputStory
                        message={message}
                        setMessage={setMessage}
                        handleSendMessage={handleSendMessage}
                        handleKeyPress={handleKeyPress}
                        isLiked={Boolean(story?._id && likedStories[story._id])}
                        onHeartClick={handleHeartStory}
                        onInputFocus={() => {
                          ensureStoryAuth();
                        }}
                        placeholder={`Trả lời ${author.username}...`}
                        sending={sending}
                      />
                    </div>
                  }
                >
                  <div className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-black/55 via-black/20 to-transparent z-10 pointer-events-none">
                    <ViewStory
                      uniqueViewerCount={uniqueViewerCount}
                      previewAvatars={viewers
                        .slice(0, 3)
                        .map((v) => v.profilePicture)
                        .filter((u): u is string => Boolean(u))}
                      onClick={() => {
                        if (isOwner) setShowViewers((v) => !v);
                      }}
                    />
                  </div>
                </IsProfile>

                {!useDesktopSidePanel && viewerSheet}
              </>
            )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {useDesktopSidePanel && viewerSheet && (
          <div className={styles.sidePanelDock}>{viewerSheet}</div>
        )}
      </div>
    </div>
  );
};

export default StoryUi;
