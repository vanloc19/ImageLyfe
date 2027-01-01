"use client";

import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import styles from "./PostModal.module.scss";
import { ChevronLeft, X } from "lucide-react";
import { useTime } from "@/hooks/useTime";
import PostActions from "./PostActions";
import { usePostEvents } from "./postEvents";
import ProfileOwnerOnly from "@/components/profile/ProfileOwnerOnly";
import { deletePostById } from "@/services/PostService";
import ActionOverlay, { SUCCESS_HOLD_MS } from '@/components/common/ActionOverlay';
import { Post } from "@/types/Home";
import Comment from "./CommentList";
import CommentInput from "./CommentInput";
import InteractionButton from "@/components/feed/InteractionButton";
import { BiDotsHorizontalRounded } from "react-icons/bi";
import { useCount } from "@/hooks/useCount";
import { usePostContext } from "@/contexts/PostContext";
import { getSessionUsername, hasClientAuthSession } from "@/utils/authSession";
import ShortenCaption from "@/components/common/ShortenCaption";
import MediaCarousel, { getPostMediaItems } from "@/components/common/MediaCarousel";
import PostMusic from "@/components/post/PostMusic";
import AmbientGlow from "@/components/common/AmbientGlow";
import type { PostMediaItem } from "@/types/Home";
import { getOptimizedImageUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "@/components/common/VideoPlayer";
import { emitModalSync } from "@/components/common/videoPlayerCoordinator";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import StoryAvatar from "@/components/story/StoryAvatar";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStoryHome } from "@/store/story";
import PostTaggedOverlay from "./PostTaggedOverlay";

type PostModalProps = {
  post: Post;
  onClose?: () => void;
  initialVideoTime?: number;
  initialSlideIndex?: number;
  initialPosterUrl?: string;
  detail?: boolean;
  hasPrevPost?: boolean;
  hasNextPost?: boolean;
  onPrevPost?: () => void;
  onNextPost?: () => void;
};

interface ReplyData {
  commentId: string;
  username: string;
  fullname?: string;
}

// Persist measured media dimensions across Explore/Profile post switches to eliminate 1:1 flash/layout jump
const postMediaDimsCache = new Map<string, { width: number; height: number }>();
// Persist per-slide aspect ratios per post so mixed landscape/portrait carousels lock to the tallest slide on mobile
const postSlideRatiosCache = new Map<string, Record<number, number>>();

export default function PostModal({
  post,
  onClose,
  initialVideoTime = 0,
  initialSlideIndex = 0,
  initialPosterUrl,
  detail = false,
  hasPrevPost = false,
  hasNextPost = false,
  onPrevPost,
  onNextPost,
}: PostModalProps) {
  const router = useRouter();
  const { fromNow } = useTime();
  const handleUserClick = useHandleUserClick();
  const [showSettings, setShowSettings] = useState(false);
  const [deletion, setDeletion] = useState<'uploading' | 'success' | 'error'>();
  useEffect(() => {
    if (deletion !== 'success') return;
    const timer = window.setTimeout(() => {
      onClose?.();
      const username = getSessionUsername();
      router.push(username ? `/${username}` : '/');
    }, SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [deletion, onClose, router]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previousUrl = useRef<string>("");
  const [replyTo, setReplyTo] = useState<ReplyData | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== "undefined"
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1366, h: 860 },
  );

  const { format } = useCount();
  const { handleLikeRealtime, posts } = usePostContext();
  const dispatch = useAppDispatch();
  const storyGroups = useAppSelector((state) => state.story.stories);

  useEffect(() => {
    if (storyGroups.length === 0) {
      dispatch(fetchStoryHome());
    }
  }, [dispatch, storyGroups.length]);

  // Menu edits, keyed by id so they never leak to the previous/next post.
  const [edits, setEdits] = useState<Record<string, Partial<Post>>>({});
  usePostEvents((postId, changes) =>
    setEdits((prev) => ({ ...prev, [postId]: { ...prev[postId], ...changes } })),
  );
  const currentPost = useMemo(
    () => ({ ...(posts.find((p) => p._id === post._id) || post), ...edits[post._id] }),
    [posts, post, edits],
  );

  const matchedStoryGroup = useMemo(() => {
    const authorId = currentPost.author?._id;
    const authorUsername = currentPost.author?.username;
    return storyGroups.find(
      (g) =>
        (authorId && g.author?._id === authorId) ||
        (authorUsername && g.author?.username === authorUsername),
    );
  }, [storyGroups, currentPost.author?._id, currentPost.author?.username]);

  const authorHasStory = Boolean(
    currentPost.hasStories ||
    (matchedStoryGroup && matchedStoryGroup.stories.length > 0),
  );
  const authorHasViewedStories = Boolean(
    currentPost.hasViewedStories ?? matchedStoryGroup?.allViewed,
  );
  const mediaItems = useMemo(
    () => getPostMediaItems(currentPost),
    [currentPost],
  );
  const safeInitialSlideIndex = Math.max(
    0,
    Math.min(
      Math.max(0, mediaItems.length - 1),
      Math.floor(Number.isFinite(initialSlideIndex) ? initialSlideIndex : 0),
    ),
  );
  const [activeMediaItem, setActiveMediaItem] = useState<PostMediaItem | null>(
    () => mediaItems[safeInitialSlideIndex] || mediaItems[0] || null,
  );
  const [activeMediaDims, setActiveMediaDims] = useState<{
    width: number;
    height: number;
  } | null>(() => {
    const initialUrl =
      mediaItems[safeInitialSlideIndex]?.url || mediaItems[0]?.url;
    return initialUrl ? postMediaDimsCache.get(initialUrl) || null : null;
  });
  const [mediaRatios, setMediaRatios] = useState<Record<number, number>>(() => ({
    ...(postSlideRatiosCache.get(currentPost._id) || {}),
  }));
  const isMultiMedia = mediaItems.length > 1;
  const mediaProbeKey = useMemo(
    () =>
      mediaItems
        .map((m) => `${m.type}:${m.posterUrl || ""}:${m.url}`)
        .join("|"),
    [mediaItems],
  );
  const recordSlideRatio = useCallback(
    (idx: number, dims: { width: number; height: number }) => {
      if (dims.width <= 0 || dims.height <= 0) return;
      const ratio = dims.width / dims.height;
      const cached = postSlideRatiosCache.get(currentPost._id) || {};
      const prevRatio = cached[idx];
      if (prevRatio !== undefined && Math.abs(prevRatio - ratio) < 0.005) {
        return;
      }
      postSlideRatiosCache.set(currentPost._id, { ...cached, [idx]: ratio });
      setMediaRatios((prev) => {
        const cur = prev[idx];
        if (cur !== undefined && Math.abs(cur - ratio) < 0.005) return prev;
        return { ...prev, [idx]: ratio };
      });
    },
    [currentPost._id],
  );
  const [activeVideoEl, setActiveVideoEl] = useState<HTMLVideoElement | null>(
    null,
  );
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSlideIndexRef = useRef(safeInitialSlideIndex);
  const activeVideoElRef = useRef<HTMLVideoElement | null>(null);
  const activeMediaItemRef = useRef<PostMediaItem | null>(activeMediaItem);
  activeMediaItemRef.current = activeMediaItem;
  const lastKnownModalTimeRef = useRef(initialVideoTime);
  const currentPostIdRef = useRef(currentPost._id);
  currentPostIdRef.current = currentPost._id;
  const postContainerRef = useRef<HTMLDivElement>(null);
  const [showMobileComments, setShowMobileComments] = useState(false);
  const [mobileCommentOverlayClass, setMobileCommentOverlayClass] =
    useState("");
  const [mobileCommentDrawerClass, setMobileCommentDrawerClass] = useState("");
  const mobileCommentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const prevPostIdRef = useRef(post._id);
  const searchParams = useSearchParams();
  const deepLinkCommentId = searchParams?.get("commentId");
  const autoOpenedCommentKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevPostIdRef.current !== post._id) {
      prevPostIdRef.current = post._id;
      const firstItem = mediaItems[0] || null;
      setActiveMediaItem(firstItem);
      // Use cached ratio immediately if known; otherwise keep previous ratio until new media reports dimensions (no 1:1 flash!)
      const cachedDims = firstItem?.url
        ? postMediaDimsCache.get(firstItem.url)
        : undefined;
      if (cachedDims) {
        setActiveMediaDims(cachedDims);
      }
      setMediaRatios({ ...(postSlideRatiosCache.get(post._id) || {}) });
      setReplyTo(null);
      setShowMobileComments(false);
      postContainerRef.current?.scrollTo({ top: 0 });
    }
  }, [post._id, mediaItems]);

  // Probe all slides for multi-media posts so mobile Explore/Detail locks to the tallest slide height
  useEffect(() => {
    if (!isMultiMedia || typeof window === "undefined") return;
    let cancelled = false;
    const probes: HTMLImageElement[] = [];
    mediaItems.forEach((item, idx) => {
      const cachedDims = item.url ? postMediaDimsCache.get(item.url) : undefined;
      if (cachedDims && cachedDims.width > 0 && cachedDims.height > 0) {
        recordSlideRatio(idx, cachedDims);
        return;
      }
      const probeUrl =
        item.type === "video"
          ? getVideoPosterUrl(item.url, item.posterUrl)
          : getOptimizedImageUrl(item.url);
      if (!probeUrl) return;
      const probe = new window.Image();
      probe.onload = () => {
        if (cancelled || probe.naturalWidth <= 0 || probe.naturalHeight <= 0) {
          return;
        }
        const dims = { width: probe.naturalWidth, height: probe.naturalHeight };
        if (item.url) postMediaDimsCache.set(item.url, dims);
        recordSlideRatio(idx, dims);
      };
      probe.src = probeUrl;
      probes.push(probe);
    });
    return () => {
      cancelled = true;
      probes.forEach((p) => {
        p.onload = null;
      });
    };
  }, [isMultiMedia, mediaProbeKey, mediaItems, recordSlideRatio]);

  useEffect(() => {
    return () => {
      if (mobileCommentTimerRef.current) {
        clearTimeout(mobileCommentTimerRef.current);
      }
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const captureModalPlaybackSnapshot = useCallback(() => {
    const v = activeVideoElRef.current;
    const item = activeMediaItemRef.current;
    const currentTime =
      v && Number.isFinite(v.currentTime)
        ? v.currentTime
        : lastKnownModalTimeRef.current;
    lastKnownModalTimeRef.current = currentTime;
    return {
      postId: currentPostIdRef.current,
      slideIndex: activeSlideIndexRef.current,
      src: item?.url || currentPost.fileUrl || "",
      currentTime: Number.isFinite(currentTime) ? currentTime : 0,
    };
  }, [currentPost.fileUrl]);

  const requestClose = useCallback(() => {
    if (detail || !onClose || isClosingRef.current) return;
    isClosingRef.current = true;
    const snapshot = captureModalPlaybackSnapshot();
    const v = activeVideoElRef.current;
    if (v) {
      if (!v.paused) v.pause();
      v.muted = true;
    }
    if (typeof document !== "undefined") {
      document.querySelectorAll('video[data-modal-player="true"]').forEach((el) => {
        const video = el as HTMLVideoElement;
        if (!video.paused) video.pause();
        video.muted = true;
      });
    }
    emitModalSync(snapshot);
    setIsClosing(true);
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 200);
  }, [detail, onClose, captureModalPlaybackSnapshot]);

  const handleActiveIndexChange = useCallback(
    (idx: number, item: PostMediaItem) => {
      activeSlideIndexRef.current = idx;
      setActiveMediaItem((prev) =>
        prev?.url === item.url && prev?.type === item.type ? prev : item,
      );
    },
    [],
  );

  const handleActiveVideoElementChange = useCallback(
    (el: HTMLVideoElement | null) => {
      activeVideoElRef.current = el;
      setActiveVideoEl(el);
    },
    [],
  );

  const handleActiveMediaDimensions = useCallback(
    (dims: { width: number; height: number }) => {
      if (activeMediaItem?.url && dims.width > 0 && dims.height > 0) {
        postMediaDimsCache.set(activeMediaItem.url, dims);
      }
      setActiveMediaDims((prev) =>
        prev?.width === dims.width && prev?.height === dims.height
          ? prev
          : dims,
      );
    },
    [activeMediaItem?.url],
  );

  const handleOpenMobileComments = useCallback(() => {
    if (mobileCommentTimerRef.current) {
      clearTimeout(mobileCommentTimerRef.current);
      mobileCommentTimerRef.current = null;
    }
    setShowMobileComments(true);
    setMobileCommentOverlayClass("");
    setMobileCommentDrawerClass("");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setMobileCommentOverlayClass("fadeIn");
        setMobileCommentDrawerClass("slideIn");
      });
    });
  }, []);

  const handleCloseMobileComments = useCallback(() => {
    if (mobileCommentTimerRef.current) {
      clearTimeout(mobileCommentTimerRef.current);
      mobileCommentTimerRef.current = null;
    }
    setMobileCommentOverlayClass("fadeOut");
    setMobileCommentDrawerClass("slideOut");
    mobileCommentTimerRef.current = setTimeout(() => {
      setShowMobileComments(false);
      setMobileCommentOverlayClass("");
      setMobileCommentDrawerClass("");
      mobileCommentTimerRef.current = null;
    }, 310);
  }, []);

  // Track viewport size so desktop modal keeps a steady, balanced ImageLyfeframe across 1:1, 4:5, 9:16, and 16:9 media
  useEffect(() => {
    const syncViewport = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  // On Mobile/Responsive, auto-open the comments drawer when arriving via /post/[id]?commentId=...
  useEffect(() => {
    if (!deepLinkCommentId || viewport.w > 768) return;
    const key = `${post._id}:${deepLinkCommentId}`;
    if (autoOpenedCommentKeyRef.current === key) return;
    autoOpenedCommentKeyRef.current = key;
    handleOpenMobileComments();
  }, [deepLinkCommentId, viewport.w, post._id, handleOpenMobileComments]);

  const activeGlowType =
    activeMediaItem?.type || (currentPost.type === "video" ? "video" : "image");
  const showVideoAmbient = activeGlowType === "video";

  // Adaptive balanced desktop geometry:
  // - Images match natural ratio closely ([0.74, 1.38]) so 1:1 & 4:5 photos fill top-to-bottom cleanly with ZERO black bars
  // - Videos keep steady cinema stage so AmbientGlow radiates cleanly on the sides
  const desktopGeometry = useMemo(() => {
    if (viewport.w <= 768) return null;

    const isLarge = viewport.w >= 1920;
    const isUltra = viewport.w >= 2400;
    // Collapsed sidebar width (see global.css main[data-page="post"] margins)
    const sidebarOffset = isUltra
      ? 104
      : viewport.w >= 1680
        ? 88
        : detail
          ? 72
          : 0;
    const rightPanelW = isUltra
      ? 680
      : isLarge
        ? 600
        : viewport.w >= 1360
          ? 500
          : viewport.w <= 1140
            ? 420
            : 480;
    const horizPad = isUltra ? 96 : isLarge ? 72 : detail ? 56 : 104;
    const vertPad = isUltra ? 80 : isLarge ? 72 : detail ? 64 : 56;
    const totalWCap = isUltra ? 2160 : isLarge ? 1720 : 1260;
    const modalHCap = isUltra ? 1060 : isLarge ? 940 : 820;
    const mediaAspectCap = isUltra ? 1.08 : isLarge ? 1.02 : 0.9;
    const maxTotalW = Math.min(
      totalWCap,
      Math.max(rightPanelW + 380, viewport.w - sidebarOffset - horizPad),
    );
    const maxMediaW = Math.max(380, maxTotalW - rightPanelW);
    const baseModalH = Math.min(
      modalHCap,
      Math.max(520, viewport.h - vertPad),
    );

    const mediaW = Math.min(
      maxMediaW,
      Math.round(baseModalH * mediaAspectCap),
    );

    return {
      mediaW,
      modalH: baseModalH,
      totalW: mediaW + rightPanelW,
    };
  }, [viewport, detail]);

  useBodyScrollLock(!detail);

  // Freeze sidebar layout state to the page behind the modal before replaceState updates pathname
  useLayoutEffect(() => {
    if (detail) return;
    const root = document.documentElement;
    const originPath = window.location.pathname || "/";
    if (!root.classList.contains("ig-post-modal-open")) {
      root.dataset.postModalOrigin = originPath;
      root.classList.add("ig-post-modal-open");
      window.dispatchEvent(new Event("ig:post-modal-change"));
    }
    return () => {
      root.classList.remove("ig-post-modal-open");
      delete root.dataset.postModalOrigin;
      window.dispatchEvent(new Event("ig:post-modal-change"));
    };
  }, [detail]);

  // Child layout effects run first, so enable autoplay only after pausing the feed.
  const [hasPlaybackLock, setHasPlaybackLock] = useState(false);
  useLayoutEffect(() => {
    if (detail) return;
    acquireVideoModalLock();
    setHasPlaybackLock(true);
    previousUrl.current = window.location.pathname + window.location.search;
    return () => {
      const snapshot = captureModalPlaybackSnapshot();
      releaseVideoModalLock(snapshot);
      const target = `/post/${post._id}`;
      if (
        window.location.pathname.startsWith("/post/") &&
        previousUrl.current !== target
      ) {
        window.history.replaceState(
          { path: previousUrl.current },
          "",
          previousUrl.current || "/",
        );
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  // Smooth URL update with replaceState when switching posts (< / >) inside the SAME modal without remounting!
  useEffect(() => {
    if (detail) return;
    const nextUrl = `/post/${post._id}`;
    if (window.location.pathname !== nextUrl) {
      window.history.replaceState({ path: nextUrl }, "", nextUrl);
    }
  }, [post._id, detail]);

  useEffect(() => {
    if (detail || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showSettings) {
        requestClose();
        return;
      }
      if (
        showSettings ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && hasPrevPost && onPrevPost) {
        onPrevPost();
      } else if (e.key === "ArrowRight" && hasNextPost && onNextPost) {
        onNextPost();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    detail,
    onClose,
    requestClose,
    showSettings,
    hasPrevPost,
    hasNextPost,
    onPrevPost,
    onNextPost,
  ]);

  const navigateToUser = (username?: string) => {
    if (!username) return;
    if (onClose) onClose();
    handleUserClick(username);
  };

  useEffect(() => {
    if (!detail && onClose) {
      const handlePopState = () => {
        onClose();
      };
      window.addEventListener("popstate", handlePopState);
      return () => {
        window.removeEventListener("popstate", handlePopState);
      };
    }
  }, [onClose, detail]);

  const toggleSettings = () => {
    setShowSettings((prev) => !prev);
  };

  const handleSettingAction = async (action: string) => {
    if (
      (action === "delete" || action === "report" || action === "block") &&
      !hasClientAuthSession()
    ) {
      setShowSettings(false);
      if (onClose) onClose();
      router.push("/accounts/login");
      return;
    }

    if (action === "delete") {
      if (deletion) return;
      setShowSettings(false);
      setDeletion('uploading');
      try {
        await deletePostById(post._id);
        setDeletion('success');
      } catch {
        setDeletion('error');
      }
    } else {
      setShowSettings(false);
    }
  };

  const handleReplySelect = (replyData: ReplyData) => {
    setReplyTo(replyData);
  };

  const handleReplyCancel = () => {
    setReplyTo(null);
  };

  const isMobileViewport = viewport.w <= 768;

  const renderContent = () => {
    const mediaAspect =
      activeMediaDims && activeMediaDims.height > 0
        ? activeMediaDims.width / activeMediaDims.height
        : 1;
    const carouselRatioValues = Object.values(mediaRatios).filter(
      (r) => Number.isFinite(r) && r > 0,
    );
    const minCarouselRatio =
      carouselRatioValues.length > 0 ? Math.min(...carouselRatioValues) : null;
    const maxCarouselRatio =
      carouselRatioValues.length > 0 ? Math.max(...carouselRatioValues) : null;
    const hasMixedCarouselAspect = Boolean(
      isMultiMedia &&
        minCarouselRatio !== null &&
        maxCarouselRatio !== null &&
        maxCarouselRatio / minCarouselRatio > 1.08,
    );
    // Lock mobile carousel height to the tallest slide in the post and clamp directly
    // to max-height (never letting aspect-ratio exceed max-height on iOS WebKit).
    const mobileMaxMediaH = Math.max(240, Math.min(viewport.h - 196, 560));
    const mobileMinAspect =
      viewport.w > 0 ? Math.max(0.5625, viewport.w / mobileMaxMediaH) : 0.69;
    const lockedMobileRatio =
      isMultiMedia && minCarouselRatio !== null ? minCarouselRatio : mediaAspect;
    const mobileAspect = Math.max(
      mobileMinAspect,
      Math.min(1.85, lockedMobileRatio),
    );

    const headerNode = (
      <div className={styles.postHeader}>
        <div className={styles.userInfo}>
          {isMobileViewport && (
            <button
              type="button"
              onClick={() => {
                if (onClose) onClose();
                else if (window.history.length > 1) router.back();
                else router.push("/");
              }}
              aria-label="Quay lại"
              className="w-8 h-8 -ml-1.5 mr-0.5 rounded-full flex items-center justify-center text-[var(--ig-primary-text)] hover:bg-[var(--ig-hover-overlay)] active:bg-[var(--ig-hover-overlay)] transition-colors flex-shrink-0 cursor-pointer"
            >
              <ChevronLeft size={24} strokeWidth={2.2} />
            </button>
          )}
          {authorHasStory && currentPost.author ? (
            <div className={styles.storyAvatarSlot}>
              <StoryAvatar
                author={{
                  _id:
                    matchedStoryGroup?.author?._id ||
                    currentPost.author._id ||
                    "",
                  username: currentPost.author.username || "",
                  profilePicture: currentPost.author.profilePicture,
                  checkMark: currentPost.author.checkMark,
                }}
                hasStories={true}
                hasViewed={authorHasViewedStories}
                size="small"
              />
            </div>
          ) : (
            <div
              className={styles.avatarContainer}
              onClick={() => navigateToUser(currentPost.author?.username)}
              style={{ cursor: "pointer" }}
            >
              {currentPost.author?.profilePicture ? (
                <Image
                  src={currentPost.author.profilePicture}
                  alt={currentPost.author.username || "Avatar"}
                  width={36}
                  height={36}
                  className={styles.avatar}
                />
              ) : (
                <div className={styles.defaultAvatar}>
                  {(currentPost.author?.username || "U")
                    .charAt(0)
                    .toUpperCase()}
                </div>
              )}
            </div>
          )}
          <div className={styles.userDetails}>
            <span
              className={`${styles.username} inline-flex w-fit max-w-full items-center gap-0.5 cursor-pointer hover:underline`}
              onClick={() => navigateToUser(currentPost.author?.username)}
            >
              {currentPost.author?.username}
              {currentPost.author?.checkMark && (
                <span
                  style={{
                    display: "inline-block",
                    verticalAlign: "middle",
                    marginLeft: 4,
                  }}
                >
                  <svg
                    aria-label="Đã xác minh"
                    fill="#0095F6"
                    height="12"
                    role="img"
                    viewBox="0 0 40 40"
                    width="12"
                  >
                    <title>Đã xác minh</title>
                    <path
                      d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                      fillRule="evenodd"
                    />
                  </svg>
                </span>
              )}
            </span>
            {currentPost.music && <PostMusic key={currentPost._id} music={currentPost.music} alwaysInView />}
            {!isMobileViewport && currentPost.caption && (
              <ShortenCaption
                text={currentPost.caption}
                maxLines={1}
                className={styles.caption}
              />
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            className={styles.moreButton}
            onClick={toggleSettings}
            aria-label="Tùy chọn bài viết"
          >
            <BiDotsHorizontalRounded size={24} />
          </button>
          {isMobileViewport && !detail && onClose && (
            <button
              type="button"
              className={styles.moreButton}
              onClick={requestClose}
              aria-label="Đóng"
            >
              <X size={22} />
            </button>
          )}
        </div>
      </div>
    );

    return (
      <div
        ref={postContainerRef}
        className={
          detail
            ? `${styles.postContainer} ${styles.postContainerDetail}`
            : styles.postContainer
        }
        style={
          detail && desktopGeometry
            ? {
                width: `${desktopGeometry.totalW}px`,
                height: `${desktopGeometry.modalH}px`,
              }
            : undefined
        }
      >
        {isMobileViewport && headerNode}

        {/* Left / top media / carousel column */}
        <div
          className={`${styles.imageContainer} select-none`}
          style={
            isMobileViewport
              ? { aspectRatio: String(mobileAspect) }
              : desktopGeometry
                ? { width: `${desktopGeometry.mediaW}px`, flex: "0 0 auto" }
                : undefined
          }
          onContextMenu={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
        >
          <AmbientGlow
            src={activeMediaItem?.url || currentPost.fileUrl}
            type={activeGlowType}
            videoElement={showVideoAmbient ? activeVideoEl : null}
            variant="modal"
            active
          />

          {/* Subtle top/bottom vignette scrim so carousel dots & video edges stay crisp */}
          <div className={styles.mediaEdgeScrim} aria-hidden="true" />

          <div
            key={currentPost._id}
            className={`relative z-[1] w-full h-full flex items-center justify-center ${styles.mediaFadeStage}`}
          >
            <MediaCarousel
              postId={currentPost._id}
              items={mediaItems}
              mediaRatios={mediaRatios}
              isMobile={isMobileViewport}
              alt={
                currentPost.caption || currentPost.author?.username || "Post"
              }
              objectFit={
                isMobileViewport
                  ? hasMixedCarouselAspect
                    ? "contain"
                    : "cover"
                  : "contain"
              }
              rounded={!isMobileViewport}
              dotsPlacement="overlay"
              autoPlayVideo={detail || hasPlaybackLock}
              initialIndex={safeInitialSlideIndex}
              initialVideoTime={initialVideoTime}
              initialPosterUrl={initialPosterUrl}
              isModalPlayer
              showFullscreen
              videoRef={videoRef}
              onActiveIndexChange={handleActiveIndexChange}
              onActiveMediaDimensions={handleActiveMediaDimensions}
              onMediaDimensions={recordSlideRatio}
              onActiveVideoElement={handleActiveVideoElementChange}
              hasPrevBoundary={isMobileViewport && hasPrevPost}
              hasNextBoundary={isMobileViewport && hasNextPost}
              onPrevBoundary={onPrevPost}
              onNextBoundary={onNextPost}
            />
          </div>
          <PostTaggedOverlay
            taggedUsers={currentPost.taggedUsers}
            onSelectUser={(uname) => navigateToUser(uname)}
          />
        </div>

        {/* Right / bottom panel: desktop keeps inline comments + composer; mobile reuses bottom-sheet Comment drawer */}
        <div className={styles.infoContainer}>
          {!isMobileViewport && headerNode}

          {!isMobileViewport && (
            <Comment post={currentPost} onReplySelect={handleReplySelect} />
          )}

          <div className={styles.footerBlock}>
            <InteractionButton
              post={currentPost}
              isLiked={currentPost.isLike}
              TotalHeart={currentPost.totalLikes}
              TotalComment={currentPost.totalComments}
              onLikeRealtime={handleLikeRealtime}
              onClick={isMobileViewport ? handleOpenMobileComments : undefined}
            />

            <div className={styles.likesInfo}>
              {currentPost.totalLikes === 0 ? (
                <p className={styles.likesEmpty}>
                  Hãy là người đầu tiên <strong>thích bài viết này</strong>
                </p>
              ) : (
                <span className={styles.likesCount}>
                  {currentPost.hideLikes ? (
                    <ProfileOwnerOnly profileId={currentPost.author?.username} fallback={<>Lượt thích</>}>
                      {format(currentPost.totalLikes)} người thích
                    </ProfileOwnerOnly>
                  ) : (
                    <>{format(currentPost.totalLikes)} người thích</>
                  )}
                </span>
              )}

              {isMobileViewport && currentPost.caption && (
                <div className="mt-1 text-ig-body leading-ig-body text-[#f5f5f5]">
                  <span
                    className="font-semibold mr-1.5 cursor-pointer hover:underline"
                    onClick={() => navigateToUser(currentPost.author?.username)}
                  >
                    {currentPost.author?.username}
                  </span>
                  <ShortenCaption
                    text={currentPost.caption}
                    maxLines={3}
                    className={styles.caption}
                  />
                </div>
              )}

              {isMobileViewport && (
                <button
                  type="button"
                  onClick={handleOpenMobileComments}
                  className="mt-1 text-left text-ig-body leading-ig-body text-[#a8a8a8] hover:text-[#f5f5f5] cursor-pointer"
                >
                  {(currentPost.totalComments || 0) > 0
                    ? `Xem tất cả ${format(currentPost.totalComments || 0)} bình luận`
                    : "Thêm bình luận..."}
                </button>
              )}

              {currentPost.createdAt && (
                <p className={styles.timestamp}>
                  {fromNow(currentPost.createdAt)}
                </p>
              )}
            </div>

            {!isMobileViewport && (
              <CommentInput
                post={currentPost}
                replyTo={replyTo}
                onReplyCancel={handleReplyCancel}
                detail={detail}
                variant="feed"
              />
            )}
          </div>
        </div>
      </div>
    );
  };

  if (deletion === 'uploading') return <ActionOverlay status="uploading" label="Đang xóa bài viết" uploadingText="Đang xóa bài viết..." />;
  if (deletion === 'success') return <ActionOverlay status="success" label="Đã xóa bài viết" successText="Bài viết của bạn đã được xóa." />;
  if (deletion === 'error') return <ActionOverlay status="error" label="Không thể xóa bài viết" errorMessage="Bài viết chưa được xóa. Vui lòng thử lại." onClose={() => setDeletion(undefined)} />;

  const mobileCommentPortal =
    typeof window !== "undefined" && isMobileViewport && showMobileComments
      ? createPortal(
          <>
            <div
              onClick={(e) => {
                e.stopPropagation();
                handleCloseMobileComments();
              }}
              style={{
                position: "fixed",
                inset: 0,
                backgroundColor: "rgba(0, 0, 0, 0.38)",
                zIndex: 9999,
                opacity: mobileCommentOverlayClass === "fadeIn" ? 1 : 0,
                transition: "opacity 0.25s ease-in-out",
              }}
            />
            <Comment
              post={currentPost}
              onClose={handleCloseMobileComments}
              animationClass={mobileCommentDrawerClass}
            />
          </>,
          document.body,
        )
      : null;

  if (detail) {
    return (
      <>
        <div className={styles.ambientShell}>{renderContent()}</div>
        {mobileCommentPortal}
        {showSettings && (
          <PostActions
            post={currentPost}
            onClose={() => setShowSettings(false)}
            onDelete={() => void handleSettingAction("delete")}
          />
        )}
      </>
    );
  }

  const modalNode = (
    <div
      className={`${styles.modalOverlay} ${isClosing ? styles.modalOverlayClosing : ""}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && onClose) requestClose();
      }}
    >
      <button
        type="button"
        className={styles.closeButton}
        onClick={requestClose}
        aria-label="Đóng"
      >
        <X size={28} />
      </button>

      {hasPrevPost && onPrevPost && (
        <button
          type="button"
          className={`${styles.modalNavBtn} ${styles.modalNavPrev}`}
          onClick={(e) => {
            e.stopPropagation();
            onPrevPost();
          }}
          aria-label="Bài viết trước"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M15.5 4.5L8 12l7.5 7.5"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}

      {hasNextPost && onNextPost && (
        <button
          type="button"
          className={`${styles.modalNavBtn} ${styles.modalNavNext}`}
          onClick={(e) => {
            e.stopPropagation();
            onNextPost();
          }}
          aria-label="Bài viết tiếp theo"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M8.5 4.5L16 12l-7.5 7.5"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
      <div className={styles.ambientShell}>
        <div
          className={`${styles.modalContent} ${isClosing ? styles.modalContentClosing : ""}`}
          style={
            desktopGeometry
              ? {
                  width: `${desktopGeometry.totalW}px`,
                  height: `${desktopGeometry.modalH}px`,
                }
              : undefined
          }
          role="dialog"
          aria-modal="true"
          aria-label={`Bài viết của ${currentPost.author?.username || "người dùng"}`}
        >
          {renderContent()}
        </div>
      </div>

      {mobileCommentPortal}

      {showSettings && (
        <PostActions
          post={currentPost}
          onClose={() => setShowSettings(false)}
          onDelete={() => void handleSettingAction("delete")}
        />
      )}
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modalNode, document.body);
}
