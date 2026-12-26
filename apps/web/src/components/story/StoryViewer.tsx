import React from "react";
import { useRouter } from "next/navigation";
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
  leadOffset?: number;
  hasPrevSentinel?: boolean;
  hasNextSentinel?: boolean;
  prevAuthorPreview?: AuthorPreview | null;
  nextAuthorPreview?: AuthorPreview | null;
  carouselAuthors?: StoryAuthorCarouselItem[];
  useDesktopCarousel?: boolean;
  onSelectAuthor?: (authorId: string) => void;
  trackRef: React.MutableRefObject<HTMLDivElement | null>;
  onTrackIndexCommit: (trackIdx: number) => void;
  onSelectStorySlide?: (realIdx: number) => void;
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
  leadOffset = 0,
  hasPrevSentinel = false,
  hasNextSentinel = false,
  prevAuthorPreview = null,
  nextAuthorPreview = null,
  carouselAuthors = [],
  useDesktopCarousel = false,
  onSelectAuthor,
  trackRef,
  onTrackIndexCommit,
  onSelectStorySlide,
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
  const toastTimerRef = React.useRef<number | null>(null);
  const holdPauseTimerRef = React.useRef<number | null>(null);
  const wasPausedByHoldRef = React.useRef<boolean>(false);
  const [showViewers, setShowViewers] = React.useState(false);
  const [isMobile, setIsMobile] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false
  );
  const [isMounted, setIsMounted] = React.useState(false);

  React.useEffect(() => {
    const raf = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  const [viewersByStory, setViewersByStory] = React.useState<
    Record<string, Viewer[]>
  >({});
  const mediaDimsRef = React.useRef<Record<string, { w: number; h: number }>>({});
  const recordStoryImageDims = React.useCallback(
    (storyId: string, width: number, height: number) => {
      if (!storyId || width <= 0 || height <= 0) return;
      const existing = mediaDimsRef.current[storyId];
      if (existing && existing.w === width && existing.h === height) return;
      mediaDimsRef.current[storyId] = { w: width, h: height };
      const determinedFit = getStoryMediaFit(
        width,
        height,
        typeof window !== "undefined" ? window.innerWidth <= 768 : false
      );
      setStoryFitStyles((prevStyles) =>
        prevStyles[storyId] === determinedFit
          ? prevStyles
          : { ...prevStyles, [storyId]: determinedFit }
      );
    },
    [setStoryFitStyles]
  );
  const authorIdRef = React.useRef<string>(author._id);
  authorIdRef.current = author._id;
  const pointerDownRef = React.useRef<{
    x: number;
    y: number;
    time: number;
    pointerType: string;
    cardLeft: number;
    cardWidth: number;
  } | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const mediaWrapRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const checkMobile = () => {
      const nextMobile = window.innerWidth <= 768;
      setIsMobile(nextMobile);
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
      if (holdPauseTimerRef.current) {
        window.clearTimeout(holdPauseTimerRef.current);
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

  const clearHoldPauseTimer = React.useCallback(() => {
    if (holdPauseTimerRef.current) {
      window.clearTimeout(holdPauseTimerRef.current);
      holdPauseTimerRef.current = null;
    }
  }, []);

  // Native Instagram/TikTok Story gestures:
  // - Touch horizontal drag: 100% handled by native CSS scroll-snap (.storyTrack) with 120Hz grip
  // - Mobile press & hold (> 220ms without moving): pauses while held, resumes on release
  // - Mobile quick tap (< 260ms): left half -> prevStory(), right half -> nextStory()
  // - Desktop mouse click on the active Story: toggle pause/resume, never navigate
  // - Desktop mouse drag (> 45px): prevStory() / nextStory()
  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, input, textarea, a")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    pointerDownRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      pointerType: e.pointerType,
      cardLeft: rect.left,
      cardWidth: rect.width || window.innerWidth,
    };
    wasPausedByHoldRef.current = false;
    clearHoldPauseTimer();
    // PC click is a pause/resume toggle handled on pointer-up; do not arm
    // the mobile press-and-hold pause for a desktop mouse.
    if (!isMobile && e.pointerType === "mouse") return;
    holdPauseTimerRef.current = window.setTimeout(() => {
      holdPauseTimerRef.current = null;
      if (pointerDownRef.current && isPlaying) {
        wasPausedByHoldRef.current = true;
        setIsPlaying(false);
      }
    }, 220);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerDownRef.current;
    if (!start) return;
    if (
      Math.abs(e.clientX - start.x) > 10 ||
      Math.abs(e.clientY - start.y) > 10
    ) {
      clearHoldPauseTimer();
    }
  };

  const handleCardPointerCancel = () => {
    clearHoldPauseTimer();
    pointerDownRef.current = null;
    if (wasPausedByHoldRef.current) {
      wasPausedByHoldRef.current = false;
      setIsPlaying(true);
    }
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearHoldPauseTimer();
    const start = pointerDownRef.current;
    pointerDownRef.current = null;

    if (wasPausedByHoldRef.current) {
      wasPausedByHoldRef.current = false;
      setIsPlaying(true);
      return;
    }

    if (!start) return;
    if ((e.target as HTMLElement).closest("button, input, textarea, a")) return;

    const signedDx = e.clientX - start.x;
    const absDx = Math.abs(signedDx);
    const absDy = Math.abs(e.clientY - start.y);
    const pressMs = Date.now() - start.time;

    // PC only: clicking the active Story pauses/resumes it in place.
    // Navigation stays on the arrows, backdrop, keyboard, and mouse drag.
    if (!isMobile && start.pointerType === "mouse" && absDx < 12 && absDy < 12) {
      if (!isPlaying) primeStoryVideoOnGesture();
      setIsPlaying((prev) => !prev);
      return;
    }

    // Mobile quick tap navigates like Instagram Stories: left half = previous,
    // right half = next. When a direction is unavailable fall through to the
    // modal's end-of-author handling instead of swallowing the tap.
    if (absDx < 12 && absDy < 12 && pressMs < 260) {
      primeStoryVideoOnGesture();
      const relX = (e.clientX - start.cardLeft) / Math.max(1, start.cardWidth);
      if (relX < 0.5) {
        if (hasPrev) prevStory();
        else nextStory();
      } else {
        nextStory();
      }
      return;
    }

    // Desktop mouse click-drag fallback (touch dragging is handled natively by CSS scroll-snap)
    if (start.pointerType === "mouse" && absDx >= 45 && absDx > absDy * 1.15) {
      primeStoryVideoOnGesture();
      if (signedDx < -45) {
        nextStory();
      } else if (signedDx > 45 && hasPrev) {
        prevStory();
      }
    }
  };

  const isVideoStory = story?.mediaType === "video";
  // Keep steady Instagram portrait card width for all stories; landscape media uses object-contain inside it.
  const isLandscapeOnDesktop = false;
  const wideDesktop = false;
  const useDesktopSidePanel = !isMobile;

  // Track active slide from native horizontal CSS scroll-snap track (zero JS touchmove fighting!)
  const onTrackIndexCommitRef = React.useRef(onTrackIndexCommit);
  onTrackIndexCommitRef.current = onTrackIndexCommit;
  const currentTrackIdxRef = React.useRef(current + leadOffset);
  currentTrackIdxRef.current = current + leadOffset;

  React.useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const cardEl = mediaWrapRef.current?.parentElement || null;

    let settleTimer: number | null = null;
    let cubeRaf: number | null = null;

    // Facebook-style cube: the outgoing and incoming faces rotate around
    // their shared edge while the fixed chrome fades out, swaps at the
    // halfway point, then fades back in. Mobile only; desktop keeps its
    // carousel. Transforms are compositor-only and cleared on settle.
    const applyCubeTransform = () => {
      cubeRaf = null;
      if (window.innerWidth > 768) return;
      const w = track.clientWidth;
      if (w <= 0) return;
      const pos = track.scrollLeft / w;
      const nearest = Math.round(pos);
      const distance = Math.min(0.5, Math.abs(pos - nearest));
      const lastIdx = leadOffset + stories.length - 1 + Number(hasNextSentinel);
      const onSentinel =
        (hasPrevSentinel && nearest === 0) ||
        (hasNextSentinel && nearest === lastIdx);
      cardEl?.style.setProperty(
        "--story-chrome-opacity",
        onSentinel ? "0" : String(Math.max(0, 1 - distance * 2))
      );
      track.style.transform = `scale(${1 - 0.07 * Math.sin(Math.PI * distance)})`;
      Array.from(track.children).forEach((child, i) => {
        const el = child as HTMLElement;
        const offset = i - pos;
        if (Math.abs(offset) > 1.2) {
          el.style.transform = "";
          el.style.borderRadius = "";
          return;
        }
        const clamped = Math.max(-1, Math.min(1, offset));
        el.style.transformOrigin = offset >= 0 ? "left center" : "right center";
        el.style.transform = `rotateY(${clamped * 68}deg)`;
        el.style.borderRadius = `${Math.min(22, Math.abs(offset) * 30)}px`;
        el.style.zIndex = String(10 - Math.round(Math.abs(offset) * 5));
        const shade = el.querySelector<HTMLElement>("[data-story-cube-shade]");
        if (shade) shade.style.opacity = String(Math.abs(clamped) * 0.38);
      });
    };
    const scheduleCubeTransform = () => {
      if (cubeRaf === null) cubeRaf = window.requestAnimationFrame(applyCubeTransform);
    };

    const commitCurrentScroll = () => {
      const w = track.clientWidth;
      if (w <= 0) return;
      const idx = Math.round(track.scrollLeft / w);
      onTrackIndexCommitRef.current(idx);
    };

    const onScroll = () => {
      scheduleCubeTransform();
      const w = track.clientWidth;
      // Start the incoming slide's playback at the halfway point, but let an
      // author sentinel finish its cube rotation before switching author;
      // committing it halfway remounted the track and cut the transition.
      if (w > 0) {
        const last = leadOffset + stories.length - 1 + Number(hasNextSentinel);
        const targetIdx = Math.max(0, Math.min(last, Math.round(track.scrollLeft / w)));
        const isSentinel =
          (hasPrevSentinel && targetIdx === 0) ||
          (hasNextSentinel && targetIdx === last);
        if (!isSentinel && targetIdx !== currentTrackIdxRef.current) {
          onTrackIndexCommitRef.current(targetIdx);
        }
      }
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        commitCurrentScroll();
      }, 110);
    };

    const onScrollEnd = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      commitCurrentScroll();
    };

    track.addEventListener("scroll", onScroll, { passive: true });
    track.addEventListener("scrollend", onScrollEnd, { passive: true });
    scheduleCubeTransform();
    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      if (cubeRaf !== null) window.cancelAnimationFrame(cubeRaf);
      track.removeEventListener("scroll", onScroll);
      track.removeEventListener("scrollend", onScrollEnd);
      track.style.transform = "";
      cardEl?.style.removeProperty("--story-chrome-opacity");
      Array.from(track.children).forEach((child) => {
        const el = child as HTMLElement;
        el.style.transform = "";
        el.style.borderRadius = "";
      });
    };
  }, [trackRef, author._id, hasPrevSentinel, hasNextSentinel, leadOffset, stories.length]);

  // Keep track aligned on viewport WIDTH changes only (iOS toolbar height resizes must not re-scroll)
  React.useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    let lastWidth = track.clientWidth;
    const ro = new ResizeObserver(() => {
      const w = track.clientWidth;
      if (w <= 0 || w === lastWidth) return;
      lastWidth = w;
      if (pointerDownRef.current) return;
      track.scrollLeft = currentTrackIdxRef.current * w;
    });
    ro.observe(track);
    return () => ro.disconnect();
  }, [trackRef, author._id]);

  const viewerSheet = canShowViewers && (
    <ViewStoryUi
      sidePanel={useDesktopSidePanel}
      onClose={() => setShowViewers(false)}
      viewers={viewers}
      stories={stories}
      currentIndex={current}
      onSelectStory={(idx) => onSelectStorySlide?.(idx)}
    />
  );

  const effectiveCarousel = React.useMemo<StoryAuthorCarouselItem[]>(() => {
    const fallbackItem: StoryAuthorCarouselItem = {
      author,
      coverUrl:
        story?.mediaType === "video"
          ? getVideoPosterUrl(story.mediaUrl, story.posterUrl) || author.profilePicture || ""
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
                  {itemCover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={itemCover}
                      alt={item.author.username}
                      data-side-thumb-fit="cover"
                      className={styles.sideBg}
                      draggable={false}
                    />
                  )}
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
                          <span className="text-ig-heading font-bold text-white grid place-items-center w-full h-full">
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
                    onPointerMove={handleCardPointerMove}
                    onPointerUp={handleCardPointerUp}
                    onPointerCancel={handleCardPointerCancel}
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
                        style={{
                          transform: `scaleX(${idx === current ? 0 : idx < current ? 1 : 0})`,
                          transition: "none",
                        }}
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
                        <span className="text-white font-semibold text-ig-body truncate flex items-center gap-1">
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
                        <span className="text-ig-meta text-white/70 shrink-0">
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
                        <span className="text-ig-micro text-white/85 flex items-center gap-1 truncate mt-0.5">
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
                        style={{
                          transform: `scaleX(${idx === current ? 0 : idx < current ? 1 : 0})`,
                          transition: "none",
                        }}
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
                        <span className="text-white font-semibold text-ig-body truncate flex items-center gap-1">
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
                        <span className="text-ig-meta text-white/70 shrink-0">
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
                        <span className="text-ig-micro text-white/85 flex items-center gap-1 truncate mt-0.5">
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

            {/* Native horizontal scroll-snap media pager — matches Reels 120Hz tactile feel */}
            <div
              ref={mediaWrapRef}
              className={
                wideDesktop
                  ? `${styles.wideMediaWrap} ${styles.mediaSwiperHost}`
                  : `flex-1 w-full h-full flex items-center justify-center overflow-hidden relative ${styles.mediaSwiperHost}`
              }
            >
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
                  <span className="inline-block px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-ig-meta sm:text-ig-body font-medium leading-ig-body shadow-md">
                    {story.caption}
                  </span>
                </div>
              )}

              {wideDesktop && feedbackToast && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-ig-meta font-medium shadow-lg whitespace-nowrap">
                  {feedbackToast}
                </div>
              )}
              <div
                ref={trackRef}
                key={author._id}
                className={styles.storyTrack}
              >
                {hasPrevSentinel && leadOffset > 0 && (
                  <div
                    key="sentinel-prev"
                    className={styles.storyTrackSlide}
                    style={{ backgroundColor: "#0c1014" }}
                  >
                    <div data-story-cube-shade className={styles.storyCubeShade} />
                    <div className="w-full h-full flex items-center justify-center bg-[#0c1014] relative select-none">
                      {prevAuthorPreview?.story && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={
                            prevAuthorPreview.story.mediaType === "video"
                              ? getVideoPosterUrl(prevAuthorPreview.story.mediaUrl, prevAuthorPreview.story.posterUrl) ||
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
                  </div>
                )}

                {stories.map((s, idx) => {
                  const fitClassForThisSlide =
                    storyFitStyles[s._id] || "object-cover";
                  const slideBackgroundColor = getSlideBackground(
                    s._id,
                    s.mediaType
                  );
                  const isVideoSlide = s.mediaType.startsWith("video");
                  const posterSrc = isVideoSlide
                    ? getVideoPosterUrl(s.mediaUrl, s.posterUrl)
                    : "";
                  const slideDim = mediaDimsRef.current[s._id];
                  const showInnerAmbient = Boolean(
                    !(isMobile && isVideoSlide) &&
                      fitClassForThisSlide === "object-contain" &&
                      slideDim &&
                      slideDim.h > 0 &&
                      slideDim.w / slideDim.h > 0.85
                  );
                  const innerAmbientSrc = isVideoSlide ? posterSrc : s.mediaUrl;
                  const innerAmbientStage =
                    showInnerAmbient && innerAmbientSrc && slideDim ? (
                      <div
                        aria-hidden="true"
                        className={styles.innerAmbientStage}
                        style={{ aspectRatio: `${slideDim.w} / ${slideDim.h}` }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={innerAmbientSrc}
                          alt=""
                          draggable={false}
                          className={styles.innerAmbientTop}
                        />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={innerAmbientSrc}
                          alt=""
                          draggable={false}
                          className={styles.innerAmbientBottom}
                        />
                      </div>
                    ) : null;

                  return (
                    <div
                      key={`${author._id}-${s._id}-slide-${idx}`}
                      className={styles.storyTrackSlide}
                      style={{
                        backgroundColor: showInnerAmbient
                          ? "#0c1014"
                          : slideBackgroundColor,
                      }}
                    >
                      <div data-story-cube-shade className={styles.storyCubeShade} />
                      {idx === current ? (
                        isVideoSlide ? (
                          <div className="w-full h-full flex items-center justify-center bg-[#0c1014] relative select-none overflow-hidden">
                            {innerAmbientStage}
                            <div className="relative z-[1] w-full h-full">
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
                                  recordStoryImageDims(
                                    s._id,
                                    video.videoWidth,
                                    video.videoHeight
                                  );
                                }}
                                onEnded={() => {
                                  nextStory();
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="w-full h-full flex items-center justify-center relative select-none overflow-hidden">
                            {innerAmbientStage}
                            {/* Same plain <img> structure as neighbor slides: swapping markup mid-scroll
                                causes WebKit repaint stalls and off-snap scroll positions. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              ref={(img) => {
                                if (
                                  img &&
                                  img.complete &&
                                  img.naturalWidth > 0 &&
                                  img.naturalHeight > 0
                                ) {
                                  recordStoryImageDims(
                                    s._id,
                                    img.naturalWidth,
                                    img.naturalHeight
                                  );
                                }
                              }}
                              src={s.mediaUrl}
                              alt={s.caption || "story"}
                              draggable={false}
                              onContextMenu={(e) => e.preventDefault()}
                              onDragStart={(e) => e.preventDefault()}
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                if (
                                  img.naturalWidth > 0 &&
                                  img.naturalHeight > 0
                                ) {
                                  recordStoryImageDims(
                                    s._id,
                                    img.naturalWidth,
                                    img.naturalHeight
                                  );
                                }
                              }}
                              className={`relative z-[1] w-full h-full ${fitClassForThisSlide} select-none pointer-events-none`}
                            />
                          </div>
                        )
                      ) : isVideoSlide ? (
                        <div className="w-full h-full flex items-center justify-center bg-[#0c1014] relative select-none overflow-hidden">
                          {innerAmbientStage}
                          {posterSrc && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={posterSrc}
                              alt=""
                              draggable={false}
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                                  recordStoryImageDims(
                                    s._id,
                                    img.naturalWidth,
                                    img.naturalHeight
                                  );
                                }
                              }}
                              className={`relative z-[1] w-full h-full ${fitClassForThisSlide} pointer-events-none`}
                            />
                          )}
                        </div>
                      ) : (
                        <div className="w-full h-full flex items-center justify-center relative select-none overflow-hidden">
                          {innerAmbientStage}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            ref={(img) => {
                              if (
                                img &&
                                img.complete &&
                                img.naturalWidth > 0 &&
                                img.naturalHeight > 0
                              ) {
                                recordStoryImageDims(
                                  s._id,
                                  img.naturalWidth,
                                  img.naturalHeight
                                );
                              }
                            }}
                            src={s.mediaUrl}
                            alt=""
                            draggable={false}
                            onLoad={(e) => {
                              const img = e.currentTarget;
                              if (
                                img.naturalWidth > 0 &&
                                img.naturalHeight > 0
                              ) {
                                recordStoryImageDims(
                                  s._id,
                                  img.naturalWidth,
                                  img.naturalHeight
                                );
                              }
                            }}
                            className={`relative z-[1] w-full h-full ${fitClassForThisSlide} pointer-events-none`}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                {hasNextSentinel && (
                  <div
                    key="sentinel-next"
                    className={styles.storyTrackSlide}
                    style={{ backgroundColor: "#0c1014" }}
                  >
                    <div data-story-cube-shade className={styles.storyCubeShade} />
                    <div className="w-full h-full flex items-center justify-center bg-[#0c1014] relative select-none">
                      {nextAuthorPreview?.story && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={
                            nextAuthorPreview.story.mediaType === "video"
                              ? getVideoPosterUrl(nextAuthorPreview.story.mediaUrl, nextAuthorPreview.story.posterUrl) ||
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
                  </div>
                )}
              </div>
            </div>

            {/* Caption & Bottom Interaction Bar:
                - Wide desktop: clean bottom tier below the video (never obscures media)
                - Portrait desktop & mobile: unchanged floating overlay inside the card */}
            {wideDesktop ? (
              <>
                {feedbackToast && (
                  <div className="absolute bottom-[82px] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-ig-meta font-medium shadow-lg whitespace-nowrap">
                    {feedbackToast}
                  </div>
                )}
                <div
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  className={styles.wideBottomBar}
                >
                {story?.caption && !story.captionPos && (
                  <div className={styles.wideCaptionText}>{story.caption}</div>
                )}

                <IsProfile
                  profileId={author.username}
                  fallback={
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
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
                            isOwner ? "bottom-16" : "bottom-[92px]"
                          }`
                    }
                    style={{
                      opacity: "var(--story-chrome-opacity, 1)",
                      ...(story.captionPos
                        ? {
                            left: `${Math.min(90, Math.max(10, story.captionPos.x * 100))}%`,
                            top: `${Math.min(86, Math.max(14, story.captionPos.y * 100))}%`,
                            transform: "translate(-50%, -50%)",
                          }
                        : {}),
                    }}
                  >
                    <span className="inline-block px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-ig-meta sm:text-ig-body font-medium leading-ig-body shadow-md">
                      {story.caption}
                    </span>
                  </div>
                )}

                {/* Feedback pill when heart or message sent */}
                {feedbackToast && (
                  <div className="absolute bottom-[128px] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-ig-meta font-medium shadow-lg whitespace-nowrap">
                    {feedbackToast}
                  </div>
                )}

                {/* Mobile: reply + heart docked at the bottom inside the Story,
                    like Facebook. Desktop renders it outside the video below. */}
                {isMobile && (
                <IsProfile
                  profileId={author.username}
                  fallback={
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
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
                  <div
                    className="absolute bottom-0 left-0 w-full h-24 bg-gradient-to-t from-black/55 via-black/20 to-transparent z-10 pointer-events-none"
                    style={{ opacity: "var(--story-chrome-opacity, 1)" }}
                  >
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
                )}

                {!useDesktopSidePanel && viewerSheet}
              </>
            )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Desktop: reply input + heart live outside/below the video card */}
        {!isMobile && (
          <div
            className={styles.desktopReplyDock}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <IsProfile
              profileId={author.username}
              fallback={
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
              }
            >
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
            </IsProfile>
          </div>
        )}

        {useDesktopSidePanel && viewerSheet && (
          <div className={styles.sidePanelDock}>{viewerSheet}</div>
        )}
      </div>
    </div>
  );
};

export default StoryUi;
