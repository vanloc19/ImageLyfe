import React from "react";
import { createPortal } from "react-dom";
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

type CubeDragDir = "next" | "prev";

interface CubeFaceData {
  key: string;
  author: Author;
  stories: Story[];
  slideIndex: number;
  story: Story;
  isOwner: boolean;
}

const CUBE_SNAP_DURATION_MS = 260;
const CUBE_COMMIT_THRESHOLD = 0.42;
const CUBE_FLICK_VELOCITY = 0.35;
const CUBE_MAX_SHADE = 0.42;
const CUBE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

// Pure full-bleed inward cube (CubeIn) geometry shared by initial JSX render
// and imperative pointermove updates so target face can NEVER mount on top of
// current face at translateX(0) rotateY(0deg).
function getCubeFaceGeometry(
  dir: CubeDragDir,
  role: "current" | "target",
  rawProgress: number
) {
  const t = Math.max(0, Math.min(1, rawProgress));
  if (dir === "next") {
    if (role === "current") {
      return {
        transformOrigin: "right center",
        transform: `translateX(${-t * 100}%) rotateY(${t * 90}deg)`,
        shadeBg:
          "linear-gradient(to left, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.22) 45%, transparent 100%)",
        shadeOpacity: t * CUBE_MAX_SHADE,
      };
    }
    return {
      transformOrigin: "left center",
      transform: `translateX(${(1 - t) * 100}%) rotateY(${-(1 - t) * 90}deg)`,
      shadeBg:
        "linear-gradient(to right, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.22) 45%, transparent 100%)",
      shadeOpacity: (1 - t) * CUBE_MAX_SHADE,
    };
  }
  if (role === "current") {
    return {
      transformOrigin: "left center",
      transform: `translateX(${t * 100}%) rotateY(${-t * 90}deg)`,
      shadeBg:
        "linear-gradient(to right, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.22) 45%, transparent 100%)",
      shadeOpacity: t * CUBE_MAX_SHADE,
    };
  }
  return {
    transformOrigin: "right center",
    transform: `translateX(${(-1 + t) * 100}%) rotateY(${(1 - t) * 90}deg)`,
    shadeBg:
      "linear-gradient(to left, rgba(0, 0, 0, 0.88) 0%, rgba(0, 0, 0, 0.22) 45%, transparent 100%)",
    shadeOpacity: (1 - t) * CUBE_MAX_SHADE,
  };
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
  hasPrevAuthor?: boolean;
  hasNextAuthor?: boolean;
  prevAuthorPreview?: AuthorPreview | null;
  nextAuthorPreview?: AuthorPreview | null;
  carouselAuthors?: StoryAuthorCarouselItem[];
  useDesktopCarousel?: boolean;
  onSelectAuthor?: (authorId: string) => void;
  onCommitSlide: (realIdx: number) => void;
  onCommitAuthorSwitch: (dir: "next" | "prev") => void;
  onCubeInteractingChange?: (active: boolean) => void;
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
  hasPrevAuthor = false,
  hasNextAuthor = false,
  prevAuthorPreview = null,
  nextAuthorPreview = null,
  carouselAuthors = [],
  useDesktopCarousel = false,
  onSelectAuthor,
  onCommitSlide,
  onCommitAuthorSwitch,
  onCubeInteractingChange,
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
  const [sideThumbLandscape, setSideThumbLandscape] = React.useState<
    Record<string, boolean>
  >({});
  const recordSideThumbDims = React.useCallback(
    (authorId: string, width: number, height: number) => {
      if (!authorId || width <= 0 || height <= 0) return;
      const isLandscape = width / height > 0.85;
      setSideThumbLandscape((prev) =>
        prev[authorId] === isLandscape
          ? prev
          : { ...prev, [authorId]: isLandscape }
      );
    },
    []
  );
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
    pointerId: number;
    x: number;
    y: number;
    time: number;
    pointerType: string;
    cardLeft: number;
    cardWidth: number;
    locked: "none" | "cube" | "vertical";
    samples: Array<{ x: number; t: number }>;
  } | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const cubeViewportRef = React.useRef<HTMLDivElement | null>(null);
  const currentFaceRef = React.useRef<HTMLDivElement | null>(null);
  const targetFaceRef = React.useRef<HTMLDivElement | null>(null);
  const currentShadeRef = React.useRef<HTMLDivElement | null>(null);
  const targetShadeRef = React.useRef<HTMLDivElement | null>(null);
  const mobileDockRef = React.useRef<HTMLDivElement | null>(null);
  const [cubeDragDir, setCubeDragDir] = React.useState<CubeDragDir | null>(null);
  const cubeActiveRef = React.useRef<{
    dir: CubeDragDir | null;
    progress: number;
    snapping: boolean;
    snapShouldCommit: boolean;
    snapTimer: number | null;
    snapToken: number;
  }>({
    dir: null,
    progress: 0,
    snapping: false,
    snapShouldCommit: false,
    snapTimer: null,
    snapToken: 0,
  });
  const wasPlayingBeforeHoldRef = React.useRef<boolean>(false);
  const pendingTapSnapRef = React.useRef<{
    dir: CubeDragDir;
    token: number;
  } | null>(null);
  const pendingTapRafRef = React.useRef<number | null>(null);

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
            posterUrl:
              story.posterUrl ||
              getVideoPosterUrl(story.mediaUrl, story.posterUrl) ||
              undefined,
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
            posterUrl:
              story.posterUrl ||
              getVideoPosterUrl(story.mediaUrl, story.posterUrl) ||
              undefined,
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

  // Keep latest callbacks/flags in refs for window pointer listeners without re-binding per frame
  const isPlayingRef = React.useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const hasPrevRef = React.useRef(hasPrev);
  hasPrevRef.current = hasPrev;
  const hasNextRef = React.useRef(hasNext);
  hasNextRef.current = hasNext;
  const currentRef = React.useRef(current);
  currentRef.current = current;
  const storiesLenRef = React.useRef(stories.length);
  storiesLenRef.current = stories.length;
  const hasPrevAuthorRef = React.useRef(hasPrevAuthor);
  hasPrevAuthorRef.current = hasPrevAuthor;
  const hasNextAuthorRef = React.useRef(hasNextAuthor);
  hasNextAuthorRef.current = hasNextAuthor;
  const prevStoryRef = React.useRef(prevStory);
  prevStoryRef.current = prevStory;
  const nextStoryRef = React.useRef(nextStory);
  nextStoryRef.current = nextStory;
  const onCommitSlideRef = React.useRef(onCommitSlide);
  onCommitSlideRef.current = onCommitSlide;
  const onCommitAuthorSwitchRef = React.useRef(onCommitAuthorSwitch);
  onCommitAuthorSwitchRef.current = onCommitAuthorSwitch;
  const onCubeInteractingChangeRef = React.useRef(onCubeInteractingChange);
  onCubeInteractingChangeRef.current = onCubeInteractingChange;

  const applyCubeFrame = React.useCallback(
    (dir: CubeDragDir, rawProgress: number, withTransition: boolean) => {
      const t = Math.max(0, Math.min(1, rawProgress));
      const transitionCss = withTransition
        ? `transform ${CUBE_SNAP_DURATION_MS}ms ${CUBE_EASING}`
        : "none";
      const shadeTransitionCss = withTransition
        ? `opacity ${CUBE_SNAP_DURATION_MS}ms ${CUBE_EASING}`
        : "none";
      const dockTransitionCss = withTransition
        ? `opacity ${CUBE_SNAP_DURATION_MS}ms ${CUBE_EASING}`
        : "none";

      const vp = cubeViewportRef.current;
      if (vp) {
        vp.dataset.storyCubeDir = dir;
        vp.dataset.storyCubeProgress = t.toFixed(3);
      }

      const currEl = currentFaceRef.current;
      const targetEl = targetFaceRef.current;
      const currGeom = getCubeFaceGeometry(dir, "current", t);
      const targetGeom = getCubeFaceGeometry(dir, "target", t);
      if (currEl) {
        currEl.style.transition = transitionCss;
        currEl.style.zIndex = t >= 0.99 ? "1" : "2";
        currEl.style.transformOrigin = currGeom.transformOrigin;
        currEl.style.transform = currGeom.transform;
      }
      if (targetEl) {
        targetEl.style.transition = transitionCss;
        targetEl.style.zIndex = t >= 0.99 ? "2" : "1";
        targetEl.style.transformOrigin = targetGeom.transformOrigin;
        targetEl.style.transform = targetGeom.transform;
      }

      if (currentShadeRef.current) {
        currentShadeRef.current.style.transition = shadeTransitionCss;
        currentShadeRef.current.style.background = currGeom.shadeBg;
        currentShadeRef.current.style.opacity = String(currGeom.shadeOpacity);
      }
      if (targetShadeRef.current) {
        targetShadeRef.current.style.transition = shadeTransitionCss;
        targetShadeRef.current.style.background = targetGeom.shadeBg;
        targetShadeRef.current.style.opacity = String(targetGeom.shadeOpacity);
      }

      if (mobileDockRef.current) {
        mobileDockRef.current.style.transition = dockTransitionCss;
        mobileDockRef.current.style.opacity = withTransition
          ? "1"
          : String(Math.max(0.55, 1 - Math.sin(t * Math.PI) * 0.45));
      }
    },
    []
  );

  const resetCubeInlineStyles = React.useCallback(() => {
    const state = cubeActiveRef.current;
    if (state.snapTimer !== null) {
      window.clearTimeout(state.snapTimer);
      state.snapTimer = null;
    }
    if (pendingTapRafRef.current !== null) {
      window.cancelAnimationFrame(pendingTapRafRef.current);
      pendingTapRafRef.current = null;
    }
    pendingTapSnapRef.current = null;
    state.dir = null;
    state.progress = 0;
    state.snapping = false;
    state.snapShouldCommit = false;
    state.snapToken += 1;

    const vp = cubeViewportRef.current;
    if (vp) {
      delete vp.dataset.storyCubeDir;
      delete vp.dataset.storyCubeProgress;
    }
    for (const el of [currentFaceRef.current, targetFaceRef.current]) {
      if (!el) continue;
      el.style.transition = "";
      el.style.transform = "";
      el.style.transformOrigin = "";
    }
    for (const shade of [currentShadeRef.current, targetShadeRef.current]) {
      if (!shade) continue;
      shade.style.transition = "";
      shade.style.opacity = "0";
    }
    if (mobileDockRef.current) {
      mobileDockRef.current.style.transition = "";
      mobileDockRef.current.style.opacity = "1";
    }
  }, []);

  const cancelCubeInteraction = React.useCallback(() => {
    resetCubeInlineStyles();
    setCubeDragDir(null);
    onCubeInteractingChangeRef.current?.(false);
  }, [resetCubeInlineStyles]);

  const finishCubeSnap = React.useCallback(
    (dir: CubeDragDir, shouldCommit: boolean, expectedToken: number) => {
      const state = cubeActiveRef.current;
      if (state.snapToken !== expectedToken) return;

      if (shouldCommit) {
        // Keep the cube locked on the incoming face (progress = 1, target on top)
        // until React commits the new current slide/author in useLayoutEffect —
        // eliminates the 1-frame flash back to the outgoing slide!
        state.snapping = false;
        state.progress = 1;
        applyCubeFrame(dir, 1, false);
        wasPlayingBeforeHoldRef.current = false;
        onCubeInteractingChangeRef.current?.(false);

        if (dir === "next") {
          if (currentRef.current < storiesLenRef.current - 1) {
            onCommitSlideRef.current(currentRef.current + 1);
          } else if (hasNextAuthorRef.current) {
            onCommitAuthorSwitchRef.current("next");
          }
        } else {
          if (currentRef.current > 0) {
            onCommitSlideRef.current(currentRef.current - 1);
          } else if (hasPrevAuthorRef.current) {
            onCommitAuthorSwitchRef.current("prev");
          }
        }

        // Safety cleanup only if parent commit was a no-op (e.g., author fetch failed)
        state.snapTimer = window.setTimeout(() => {
          if (cubeActiveRef.current.snapToken === expectedToken) {
            resetCubeInlineStyles();
            setCubeDragDir(null);
          }
        }, 280);
        return;
      }

      resetCubeInlineStyles();
      setCubeDragDir(null);
      onCubeInteractingChangeRef.current?.(false);
      if (wasPlayingBeforeHoldRef.current) {
        wasPlayingBeforeHoldRef.current = false;
        setIsPlaying(true);
      }
    },
    [applyCubeFrame, resetCubeInlineStyles, setIsPlaying]
  );

  // Immediately align mounted target face on the very frame React renders it (zero pop),
  // and launch the smooth CubeIn animation when initiated by a mobile tap.
  React.useLayoutEffect(() => {
    if (!isMobile || !cubeDragDir) return;
    if (cubeActiveRef.current.dir !== cubeDragDir) return;

    const pendingTap = pendingTapSnapRef.current;
    if (
      pendingTap &&
      pendingTap.dir === cubeDragDir &&
      pendingTap.token === cubeActiveRef.current.snapToken
    ) {
      pendingTapSnapRef.current = null;
      const { dir, token } = pendingTap;
      applyCubeFrame(dir, 0, false);
      pendingTapRafRef.current = window.requestAnimationFrame(() => {
        pendingTapRafRef.current = null;
        if (cubeActiveRef.current.snapToken !== token) return;
        const currEl = currentFaceRef.current;
        const onTransitionEnd = (ev: TransitionEvent) => {
          if (ev.target !== currEl || ev.propertyName !== "transform") return;
          currEl?.removeEventListener("transitionend", onTransitionEnd);
          finishCubeSnap(dir, true, token);
        };
        if (currEl) {
          void currEl.offsetWidth;
          currEl.addEventListener("transitionend", onTransitionEnd);
        }
        cubeActiveRef.current.progress = 1;
        applyCubeFrame(dir, 1, true);
        cubeActiveRef.current.snapTimer = window.setTimeout(() => {
          currEl?.removeEventListener("transitionend", onTransitionEnd);
          finishCubeSnap(dir, true, token);
        }, CUBE_SNAP_DURATION_MS + 40);
      });
      return;
    }

    applyCubeFrame(
      cubeDragDir,
      cubeActiveRef.current.progress,
      cubeActiveRef.current.snapping
    );
  }, [isMobile, cubeDragDir, applyCubeFrame, finishCubeSnap]);

  // Ensure cube transforms reset cleanly whenever author or active slide changes (e.g. instant tap cut)
  React.useLayoutEffect(() => {
    resetCubeInlineStyles();
    setCubeDragDir(null);
  }, [author._id, current, story?._id, resetCubeInlineStyles]);

  React.useEffect(() => {
    return () => {
      resetCubeInlineStyles();
    };
  }, [resetCubeInlineStyles]);

  const startCubeSnap = React.useCallback(
    (dir: CubeDragDir, shouldCommit: boolean) => {
      const targetProgress = shouldCommit ? 1 : 0;
      const state = cubeActiveRef.current;
      if (state.snapTimer !== null) {
        window.clearTimeout(state.snapTimer);
        state.snapTimer = null;
      }
      state.dir = dir;
      state.snapping = true;
      state.snapShouldCommit = shouldCommit;
      state.snapToken += 1;
      const token = state.snapToken;

      if (Math.abs(targetProgress - state.progress) < 0.005) {
        state.progress = targetProgress;
        finishCubeSnap(dir, shouldCommit, token);
        return;
      }

      const currEl = currentFaceRef.current;
      const onTransitionEnd = (ev: TransitionEvent) => {
        if (ev.target !== currEl || ev.propertyName !== "transform") return;
        currEl?.removeEventListener("transitionend", onTransitionEnd);
        finishCubeSnap(dir, shouldCommit, token);
      };

      // Force one reflow so transition picks up the exact current drag angle before animating
      if (currEl) {
        void currEl.offsetWidth;
        currEl.addEventListener("transitionend", onTransitionEnd);
      }

      state.progress = targetProgress;
      applyCubeFrame(dir, targetProgress, true);

      // Safety timer ensures cube can never stall between faces
      state.snapTimer = window.setTimeout(() => {
        currEl?.removeEventListener("transitionend", onTransitionEnd);
        finishCubeSnap(dir, shouldCommit, token);
      }, CUBE_SNAP_DURATION_MS + 40);
    },
    [applyCubeFrame, finishCubeSnap]
  );

  const triggerCubeTap = React.useCallback(
    (dir: CubeDragDir) => {
      const canGoNext =
        currentRef.current < storiesLenRef.current - 1 || hasNextAuthorRef.current;
      const canGoPrev = currentRef.current > 0 || hasPrevAuthorRef.current;

      // Rapid tap while a cube animation is already in flight: flush the
      // in-flight target AND advance for this new tap so every single tap
      // moves exactly 1 slide (A1 -> A2 -> A3 -> B1) with zero dropped taps.
      if (cubeActiveRef.current.snapping || cubeActiveRef.current.dir) {
        const activeDir = cubeActiveRef.current.dir;
        resetCubeInlineStyles();
        setCubeDragDir(null);
        onCubeInteractingChangeRef.current?.(false);
        if (activeDir === "next") nextStoryRef.current();
        else if (activeDir === "prev") prevStoryRef.current();
        if (dir === "next") nextStoryRef.current();
        else if (canGoPrev) prevStoryRef.current();
        return;
      }

      if (dir === "next" && !canGoNext) {
        nextStoryRef.current();
        return;
      }
      if (dir === "prev" && !canGoPrev) {
        nextStoryRef.current();
        return;
      }

      const state = cubeActiveRef.current;
      if (state.snapTimer !== null) {
        window.clearTimeout(state.snapTimer);
        state.snapTimer = null;
      }
      if (pendingTapRafRef.current !== null) {
        window.cancelAnimationFrame(pendingTapRafRef.current);
        pendingTapRafRef.current = null;
      }
      state.dir = dir;
      state.progress = 0;
      state.snapping = true;
      state.snapShouldCommit = true;
      state.snapToken += 1;
      pendingTapSnapRef.current = { dir, token: state.snapToken };
      onCubeInteractingChangeRef.current?.(true);
      setCubeDragDir(dir);
    },
    [resetCubeInlineStyles]
  );

  // Mobile gestures:
  // - Horizontal drag: custom 3D cube hinge following finger 1:1 (zero scroll-snap!)
  // - Press & hold (> 220ms without moving): pause while held, resume on release
  // - Quick tap (< 260ms, move < 12px): same smooth CubeIn turn as manual swipe
  // Desktop gestures:
  // - Mouse click: toggle pause/resume in place
  // - Mouse drag (> 45px): prevStory() / nextStory()
  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, input, textarea, a")) return;
    if (isMobile && cubeActiveRef.current.snapping) {
      const { dir, snapShouldCommit } = cubeActiveRef.current;
      if (snapShouldCommit && dir) {
        resetCubeInlineStyles();
        setCubeDragDir(null);
        onCubeInteractingChangeRef.current?.(false);
        if (dir === "next") nextStoryRef.current();
        else prevStoryRef.current();
      } else {
        cancelCubeInteraction();
      }
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const now = performance.now();
    pointerDownRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      pointerType: e.pointerType,
      cardLeft: rect.left,
      cardWidth: rect.width || window.innerWidth,
      locked: "none",
      samples: [{ x: e.clientX, t: now }],
    };
    wasPausedByHoldRef.current = false;
    wasPlayingBeforeHoldRef.current = isPlaying;
    clearHoldPauseTimer();
    // PC click is a pause/resume toggle handled on pointer-up; do not arm
    // the mobile press-and-hold pause for a desktop mouse.
    if (!isMobile && e.pointerType === "mouse") return;
    holdPauseTimerRef.current = window.setTimeout(() => {
      holdPauseTimerRef.current = null;
      if (
        pointerDownRef.current &&
        pointerDownRef.current.locked === "none" &&
        isPlayingRef.current
      ) {
        wasPausedByHoldRef.current = true;
        setIsPlaying(false);
      }
    }, 220);
  };

  // Window-level pointermove/up/cancel keeps mobile cube drag tracking smoothly even near screen edges
  React.useEffect(() => {
    if (!isMobile) return;

    const canDragInDir = (dir: CubeDragDir) =>
      dir === "next"
        ? currentRef.current < storiesLenRef.current - 1 || hasNextAuthorRef.current
        : currentRef.current > 0 || hasPrevAuthorRef.current;

    const handleMove = (e: PointerEvent) => {
      const start = pointerDownRef.current;
      if (!start || e.pointerId !== start.pointerId) return;

      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (absDx > 8 || absDy > 8) {
        clearHoldPauseTimer();
      }

      if (start.locked === "vertical") return;

      if (start.locked === "none") {
        if (absDx > 8 && absDx > absDy * 1.1) {
          start.locked = "cube";
          if (wasPausedByHoldRef.current) {
            wasPausedByHoldRef.current = false;
          }
          onCubeInteractingChangeRef.current?.(true);
        } else if (absDy > 10 && absDy > absDx) {
          start.locked = "vertical";
          return;
        } else {
          return;
        }
      }

      const now = performance.now();
      start.samples.push({ x: e.clientX, t: now });
      while (start.samples.length > 2 && now - start.samples[0].t > 100) {
        start.samples.shift();
      }

      if (Math.abs(dx) < 0.5) {
        if (cubeActiveRef.current.dir) {
          cubeActiveRef.current.progress = 0;
          applyCubeFrame(cubeActiveRef.current.dir, 0, false);
        }
        return;
      }

      const dir: CubeDragDir = dx < 0 ? "next" : "prev";
      if (!canDragInDir(dir)) {
        if (cubeActiveRef.current.dir) {
          cubeActiveRef.current.progress = 0;
          applyCubeFrame(cubeActiveRef.current.dir, 0, false);
        }
        return;
      }

      const width = Math.max(1, cubeViewportRef.current?.clientWidth || start.cardWidth);
      const progress = Math.max(0, Math.min(1, absDx / width));
      const dirChanged = cubeActiveRef.current.dir !== dir;
      cubeActiveRef.current.dir = dir;
      cubeActiveRef.current.progress = progress;
      cubeActiveRef.current.snapping = false;

      if (dirChanged) {
        applyCubeFrame(dir, progress, false);
        setCubeDragDir(dir);
      } else {
        applyCubeFrame(dir, progress, false);
      }
    };

    const handleEnd = (e: PointerEvent, cancelled: boolean) => {
      const start = pointerDownRef.current;
      if (!start || e.pointerId !== start.pointerId) return;
      clearHoldPauseTimer();
      pointerDownRef.current = null;

      if (start.locked === "cube") {
        const dir = cubeActiveRef.current.dir;
        if (!dir) {
          resetCubeInlineStyles();
          setCubeDragDir(null);
          onCubeInteractingChangeRef.current?.(false);
          if (wasPlayingBeforeHoldRef.current) {
            wasPlayingBeforeHoldRef.current = false;
            setIsPlaying(true);
          }
          return;
        }

        const samples = start.samples;
        const first = samples[0];
        const last = samples[samples.length - 1];
        const releaseNow = performance.now();
        // If finger paused (> 80ms) before lifting, velocity is 0 so holding at
        // a partial angle never accidentally flick-commits on release.
        const isStaleMotion = !last || releaseNow - last.t > 80;
        const vx =
          !isStaleMotion && samples.length >= 2 && last.t - first.t >= 16
            ? (last.x - first.x) / (last.t - first.t)
            : 0;
        const progress = cubeActiveRef.current.progress;
        const wantsCommit =
          !cancelled &&
          canDragInDir(dir) &&
          (dir === "next"
            ? (progress >= CUBE_COMMIT_THRESHOLD && vx < 0.15) ||
              (vx <= -CUBE_FLICK_VELOCITY && progress >= 0.08)
            : (progress >= CUBE_COMMIT_THRESHOLD && vx > -0.15) ||
              (vx >= CUBE_FLICK_VELOCITY && progress >= 0.08));

        startCubeSnap(dir, wantsCommit);
        return;
      }

      if (wasPausedByHoldRef.current) {
        wasPausedByHoldRef.current = false;
        setIsPlaying(true);
        return;
      }

      if (cancelled) return;
      if ((e.target as HTMLElement | null)?.closest?.("button, input, textarea, a")) {
        return;
      }

      const absDx = Math.abs(e.clientX - start.x);
      const absDy = Math.abs(e.clientY - start.y);
      const pressMs = Date.now() - start.time;

      // Mobile quick tap uses the same smooth CubeIn rotation as swiping
      if (absDx < 12 && absDy < 12 && pressMs < 260) {
        primeStoryVideoOnGesture();
        const relX = (e.clientX - start.cardLeft) / Math.max(1, start.cardWidth);
        triggerCubeTap(relX < 0.5 ? "prev" : "next");
      }
    };

    const onMove = (e: PointerEvent) => handleMove(e);
    const onUp = (e: PointerEvent) => handleEnd(e, false);
    const onCancel = (e: PointerEvent) => handleEnd(e, true);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [
    isMobile,
    clearHoldPauseTimer,
    applyCubeFrame,
    resetCubeInlineStyles,
    startCubeSnap,
    triggerCubeTap,
    setIsPlaying,
  ]);

  // Prevent iOS Safari elastic bounce / horizontal back-swipe while actively rotating the cube
  React.useEffect(() => {
    if (!isMobile) return;
    const vp = cubeViewportRef.current;
    if (!vp) return;
    const onTouchMove = (e: TouchEvent) => {
      if (pointerDownRef.current?.locked === "cube" && e.cancelable) {
        e.preventDefault();
      }
    };
    vp.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      vp.removeEventListener("touchmove", onTouchMove);
    };
  }, [isMobile, author._id]);

  // Desktop-only pointer handlers (click pauses/resumes; mouse drag >= 45px changes story)
  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile) return;
    const start = pointerDownRef.current;
    if (!start || e.pointerId !== start.pointerId) return;
    if (
      Math.abs(e.clientX - start.x) > 10 ||
      Math.abs(e.clientY - start.y) > 10
    ) {
      clearHoldPauseTimer();
    }
  };

  const handleCardPointerCancel = () => {
    if (isMobile) return;
    clearHoldPauseTimer();
    pointerDownRef.current = null;
    if (wasPausedByHoldRef.current) {
      wasPausedByHoldRef.current = false;
      setIsPlaying(true);
    }
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile) return;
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
    if (start.pointerType === "mouse" && absDx < 12 && absDy < 12) {
      if (!isPlaying) primeStoryVideoOnGesture();
      setIsPlaying((prev) => !prev);
      return;
    }

    // Touch tablet (>768px) quick tap fallback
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

    // Desktop mouse click-drag fallback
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

  const isAuthorOwner = (targetAuthor: Author) =>
    Boolean(
      (userId && targetAuthor._id && userId === targetAuthor._id) ||
        (currentUsername &&
          targetAuthor.username &&
          currentUsername === targetAuthor.username)
    );

  const resolveTargetFace = (dir: CubeDragDir): CubeFaceData | null => {
    if (dir === "next") {
      if (current < stories.length - 1) {
        const nextIdx = current + 1;
        const nextSlide = stories[nextIdx];
        if (!nextSlide) return null;
        return {
          key: `${author._id}-${nextSlide._id}-${nextIdx}`,
          author,
          stories,
          slideIndex: nextIdx,
          story: nextSlide,
          isOwner,
        };
      }
      if (!hasNextAuthor) return null;
      if (nextAuthorPreview?.story) {
        return {
          key: `author-${nextAuthorPreview.author._id}-${nextAuthorPreview.story._id}`,
          author: nextAuthorPreview.author,
          stories: [nextAuthorPreview.story],
          slideIndex: 0,
          story: nextAuthorPreview.story,
          isOwner: isAuthorOwner(nextAuthorPreview.author),
        };
      }
      const nextItem = effectiveCarousel[activeAuthorIdx + 1];
      if (!nextItem) return null;
      const fallbackStory: Story = {
        _id: `preview-${nextItem.author._id}`,
        mediaUrl: nextItem.coverUrl || "",
        posterUrl:
          nextItem.mediaType === "video" ? nextItem.coverUrl || null : null,
        mediaType: nextItem.mediaType || "image",
        createdAt: nextItem.createdAt || "",
        expiresAt: nextItem.expiresAt,
      };
      return {
        key: `author-${nextItem.author._id}-preview`,
        author: nextItem.author,
        stories: [fallbackStory],
        slideIndex: 0,
        story: fallbackStory,
        isOwner: isAuthorOwner(nextItem.author),
      };
    }

    if (current > 0) {
      const prevIdx = current - 1;
      const prevSlide = stories[prevIdx];
      if (!prevSlide) return null;
      return {
        key: `${author._id}-${prevSlide._id}-${prevIdx}`,
        author,
        stories,
        slideIndex: prevIdx,
        story: prevSlide,
        isOwner,
      };
    }
    if (!hasPrevAuthor) return null;
    if (prevAuthorPreview?.story) {
      return {
        key: `author-${prevAuthorPreview.author._id}-${prevAuthorPreview.story._id}`,
        author: prevAuthorPreview.author,
        stories: [prevAuthorPreview.story],
        slideIndex: 0,
        story: prevAuthorPreview.story,
        isOwner: isAuthorOwner(prevAuthorPreview.author),
      };
    }
    const prevItem = effectiveCarousel[activeAuthorIdx - 1];
    if (!prevItem) return null;
    const fallbackStory: Story = {
      _id: `preview-${prevItem.author._id}`,
      mediaUrl: prevItem.coverUrl || "",
      posterUrl:
        prevItem.mediaType === "video" ? prevItem.coverUrl || null : null,
      mediaType: prevItem.mediaType || "image",
      createdAt: prevItem.createdAt || "",
      expiresAt: prevItem.expiresAt,
    };
    return {
      key: `author-${prevItem.author._id}-preview`,
      author: prevItem.author,
      stories: [fallbackStory],
      slideIndex: 0,
      story: fallbackStory,
      isOwner: isAuthorOwner(prevItem.author),
    };
  };

  const formatFaceAge = (faceAuthor: Author, faceStory?: Story) =>
    faceAuthor.username === USERNAME_ADMIN ||
    (faceStory?.expiresAt && new Date(faceStory.expiresAt).getFullYear() >= 2090)
      ? "vĩnh viễn"
      : faceStory?.createdAt
      ? timeStory(faceStory.createdAt)
      : "";

  const renderSlideMedia = (s: Story, isPrimary: boolean) => {
    const fitClassForThisSlide = storyFitStyles[s._id] || "object-cover";
    const slideBackgroundColor = getSlideBackground(s._id, s.mediaType);
    const isVideoSlide = s.mediaType.startsWith("video");
    const posterSrc = isVideoSlide
      ? getVideoPosterUrl(s.mediaUrl, s.posterUrl)
      : "";
    const slideDim = mediaDimsRef.current[s._id];
    const showInnerAmbient = Boolean(
      !isMobile &&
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

    const mobileLandscapeBackdrop =
      isMobile && fitClassForThisSlide === "object-contain" && innerAmbientSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={innerAmbientSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={styles.mobileLandscapeBackdrop}
        />
      ) : null;

    if (!s.mediaUrl && !posterSrc) {
      return (
        <div
          className="w-full h-full flex items-center justify-center relative select-none overflow-hidden"
          style={{ backgroundColor: "#0c1014" }}
        />
      );
    }

    return (
      <div
        className="w-full h-full flex items-center justify-center relative select-none overflow-hidden"
        style={{
          backgroundColor: showInnerAmbient ? "#0c1014" : slideBackgroundColor,
        }}
      >
        {isPrimary ? (
          isVideoSlide ? (
            <div
              className="w-full h-full flex items-center justify-center relative select-none overflow-hidden"
              style={{ backgroundColor: mobileLandscapeBackdrop ? "#0c1014" : slideBackgroundColor }}
            >
              {mobileLandscapeBackdrop}
              {innerAmbientStage}
              <div className="relative z-[1] w-full h-full">
                <StoryPooledVideoHost
                  key={s._id}
                  storyId={s._id}
                  src={getCompatibleVideoUrl(s.mediaUrl)}
                  poster={posterSrc}
                  autoPlay={isPlaying}
                  muted={
                    s.audioUrl ? s.muteOriginalAudio !== false : isMuted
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
              {mobileLandscapeBackdrop}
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
                alt={s.caption || "story"}
                draggable={false}
                onContextMenu={(e) => e.preventDefault()}
                onDragStart={(e) => e.preventDefault()}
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
                className={`relative z-[1] w-full h-full ${fitClassForThisSlide} select-none pointer-events-none`}
              />
            </div>
          )
        ) : isVideoSlide ? (
          <div
            className="w-full h-full flex items-center justify-center relative select-none overflow-hidden"
            style={{ backgroundColor: mobileLandscapeBackdrop ? "#0c1014" : slideBackgroundColor }}
          >
            {mobileLandscapeBackdrop}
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
            {mobileLandscapeBackdrop}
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
          </div>
        )}
      </div>
    );
  };

  const renderMobileCubeFace = (
    face: CubeFaceData,
    role: "current" | "target"
  ) => {
    const isPrimary = role === "current";
    const activeDir = cubeDragDir || cubeActiveRef.current.dir;
    const geom = activeDir
      ? getCubeFaceGeometry(activeDir, role, cubeActiveRef.current.progress)
      : null;
    return (
      <div
        key={face.key}
        ref={isPrimary ? currentFaceRef : targetFaceRef}
        data-story-cube-face={role}
        className={styles.storyCubeFace}
        style={{
          zIndex: isPrimary
            ? cubeActiveRef.current.progress >= 0.99
              ? 1
              : 2
            : cubeActiveRef.current.progress >= 0.99
            ? 2
            : 1,
          ...(geom
            ? {
                transformOrigin: geom.transformOrigin,
                transform: geom.transform,
              }
            : undefined),
        }}
      >
        <div className={styles.progressBar}>
          {face.stories.map((s, idx) => (
            <div
              key={`${s._id}-${idx}`}
              className="flex-1 h-[2.5px] bg-white/30 rounded-full relative overflow-hidden"
            >
              <div
                ref={
                  isPrimary && idx === face.slideIndex
                    ? attachProgressBarFill
                    : undefined
                }
                className="h-full w-full bg-white rounded-full absolute left-0 top-0 origin-left will-change-transform"
                style={{
                  transform: `scaleX(${
                    idx === face.slideIndex
                      ? 0
                      : idx < face.slideIndex
                      ? 1
                      : 0
                  })`,
                  transition: "none",
                }}
              />
            </div>
          ))}
        </div>

        {/* Top gradient scrim rotates with the face */}
        <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-black/72 via-black/35 to-transparent z-10 pointer-events-none" />

        {/* Header belongs to this face and rotates with it */}
        <div
          className={`${styles.header} ${
            !isPrimary ? "pointer-events-none" : ""
          }`}
        >
          <div className={styles.authorInfo}>
            <Image
              src={face.author.profilePicture || "/api/placeholder/40/40"}
              alt={face.author.username}
              width={34}
              height={34}
              draggable={false}
              className="w-[34px] h-[34px] rounded-full object-cover border border-white/20 shrink-0 pointer-events-none"
            />
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-white font-semibold text-ig-body truncate flex items-center gap-1">
                  {face.author.username}
                  {face.author.checkMark && (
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
                  {formatFaceAge(face.author, face.story)}
                </span>
              </div>

              {face.story?.musicInfo?.nameMusic &&
                face.story.showMusicCard !== false && (
                  <span className="text-ig-micro text-white/85 flex items-center gap-1 truncate mt-0.5">
                    <Music className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {face.story.musicInfo.nameMusic}
                      {face.story.musicInfo.author
                        ? ` · ${face.story.musicInfo.author}`
                        : ""}
                    </span>
                  </span>
                )}
            </div>
          </div>

          <div className={styles.controls}>
            <button
              type="button"
              tabIndex={isPrimary ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                if (isPrimary) setIsMuted((m) => !m);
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
              tabIndex={isPrimary ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                if (isPrimary) setIsPlaying((p) => !p);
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
              tabIndex={isPrimary ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                if (isPrimary) onClose();
              }}
              aria-label="Đóng tin"
              className={`${styles.controlBtn} ${styles.mobileCloseBtn}`}
            >
              <X className="w-5 h-5 text-white" />
            </button>
          </div>
        </div>

        {/* Media fills the cube face */}
        <div className="w-full h-full flex items-center justify-center overflow-hidden relative">
          {renderSlideMedia(face.story, isPrimary)}
        </div>

        {/* Caption belongs to this face and rotates with it */}
        {face.story?.caption && (
          <div
            className={
              face.story.captionPos
                ? "absolute z-20 pointer-events-none max-w-[84%] text-center"
                : `absolute left-4 right-4 z-20 pointer-events-none text-center ${
                    face.isOwner ? "bottom-16" : "bottom-7"
                  }`
            }
            style={
              face.story.captionPos
                ? {
                    left: `${Math.min(
                      90,
                      Math.max(10, face.story.captionPos.x * 100)
                    )}%`,
                    top: `${Math.min(
                      86,
                      Math.max(14, face.story.captionPos.y * 100)
                    )}%`,
                    transform: "translate(-50%, -50%)",
                  }
                : undefined
            }
          >
            <span className="inline-block px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-ig-meta sm:text-ig-body font-medium leading-ig-body shadow-md">
              {face.story.caption}
            </span>
          </div>
        )}

        {/* Owner viewer count rotates with the owner's face */}
        {isPrimary && (
          <IsProfile profileId={author.username} fallback={null}>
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
        )}

        {/* Subtle 3D cube depth shade anchored to the moving hinge crease */}
        <div
          ref={isPrimary ? currentShadeRef : targetShadeRef}
          className={styles.storyCubeShade}
          style={
            geom
              ? {
                  background: geom.shadeBg,
                  opacity: geom.shadeOpacity,
                }
              : undefined
          }
        />
      </div>
    );
  };

  const currentFaceData: CubeFaceData | null = story
    ? {
        key: `${author._id}-${story._id}-${current}`,
        author,
        stories,
        slideIndex: current,
        story,
        isOwner,
      }
    : null;
  const targetFaceData =
    isMobile && cubeDragDir ? resolveTargetFace(cubeDragDir) : null;

  const modalNode = (
    <div
      data-story-modal-root="true"
      className={`fixed inset-0 z-[1300] flex items-center justify-center w-screen h-[100dvh] overflow-hidden ${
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
                      ref={(img) => {
                        if (
                          img &&
                          img.complete &&
                          img.naturalWidth > 0 &&
                          img.naturalHeight > 0
                        ) {
                          recordSideThumbDims(
                            item.author._id,
                            img.naturalWidth,
                            img.naturalHeight
                          );
                        }
                      }}
                      src={itemCover}
                      alt={item.author.username}
                      data-side-thumb-fit={
                        sideThumbLandscape[item.author._id] ? "contain" : "cover"
                      }
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                          recordSideThumbDims(
                            item.author._id,
                            img.naturalWidth,
                            img.naturalHeight
                          );
                        }
                      }}
                      className={`${styles.sideBg} ${
                        sideThumbLandscape[item.author._id]
                          ? styles.sideBgLandscape
                          : ""
                      }`}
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
            {isMobile ? (
              <>
                <div
                  ref={cubeViewportRef}
                  data-story-cube-viewport="true"
                  className={styles.storyCubeViewport}
                >
                  {currentFaceData &&
                    renderMobileCubeFace(currentFaceData, "current")}
                  {targetFaceData &&
                    renderMobileCubeFace(targetFaceData, "target")}
                </div>

                {/* Feedback pill when heart or message sent */}
                {feedbackToast && (
                  <div className="absolute bottom-[74px] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-ig-meta font-medium shadow-lg whitespace-nowrap">
                    {feedbackToast}
                  </div>
                )}

                {/* Mobile reply dock stays in its own stationary strip below the cube */}
                <IsProfile
                  profileId={author.username}
                  fallback={
                    <div
                      ref={mobileDockRef}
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
                  {null}
                </IsProfile>

                {!useDesktopSidePanel && viewerSheet}
              </>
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
                          {formatFaceAge(author, story)}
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

                {/* Desktop active media */}
                <div className={`flex-1 w-full h-full ${styles.storyDesktopMedia}`}>
                  {story && renderSlideMedia(story, true)}
                </div>

                {/* Caption overlay — positioned at exact user-dragged coordinates when set */}
                {story?.caption && (
                  <div
                    className={
                      story.captionPos
                        ? "absolute z-20 pointer-events-none max-w-[84%] text-center"
                        : `absolute left-4 right-4 z-20 pointer-events-none text-center ${
                            isOwner ? "bottom-16" : "bottom-[84px]"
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
                    <span className="inline-block px-3.5 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-white text-ig-meta sm:text-ig-body font-medium leading-ig-body shadow-md">
                      {story.caption}
                    </span>
                  </div>
                )}

                {/* Feedback pill when heart or message sent */}
                {feedbackToast && (
                  <div className="absolute bottom-[116px] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-ig-meta font-medium shadow-lg whitespace-nowrap">
                    {feedbackToast}
                  </div>
                )}

                {/* Owner viewer count stays inside the bottom of the card as
                    before. Mobile reply dock sits below the media; desktop
                    reply dock is outside to the right. */}
                <IsProfile
                  profileId={author.username}
                  fallback={
                    isMobile ? (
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
                    ) : null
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
              </>
            )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Desktop non-owner: reply input + heart + send right of the card */}
        {!isMobile && !isOwner && (
          <div
            className={styles.desktopReplyDock}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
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
        )}

        {useDesktopSidePanel && viewerSheet && (
          <div className={styles.sidePanelDock}>{viewerSheet}</div>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modalNode, document.body);
};

export default StoryUi;
