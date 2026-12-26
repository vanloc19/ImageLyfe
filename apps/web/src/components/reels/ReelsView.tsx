"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Clapperboard, X } from "lucide-react";
import type { Post } from "@/types/Home";
import {
  deletePostById,
  getPostById,
  getReels,
  likePost,
} from "@/services/PostService";
import { followUserApi } from "@/services/UserService";
import { useUser } from "@/hooks/useUser";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "@/components/common/VideoPlayer";
import { isIOSStandalonePwa } from "@/components/common/IOSDetector";
import PostSetting, { MenuItem } from "@/components/post/PostSettingModal";
import Comment from "@/components/post/CommentList";
import CommentInput from "@/components/post/CommentInput";
import { POST_CREATED_EVENT } from "@/contexts/PostContext";
import { socketService } from "@/libs/SocketClient";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import {
  dedupeRequest,
  getSessionFeedSeed,
  readSWR,
  resetSessionFeedSeed,
  writeSWR,
} from "@/utils/fastCache";
import { cancelGroupPrefetch, prefetchReelsWindow } from "@/utils/mediaPrefetch";
import { getCompatibleVideoUrl } from "@/utils/mediaUrl";
import { hasClientAuthSession } from "@/utils/authSession";
import { warmSharedVideoUrl } from "@/utils/iosVideoPool";
import { IgChevronDownIcon, IgChevronUpIcon } from "./ReelsIcons";
import {
  REPOSTED_STORAGE_KEY,
  SAVED_STORAGE_KEY,
  extractReelIdFromLocation,
  persistIdSet,
  readStoredIdSet,
} from "./ReelHelpers";
import { ReelSlideCard } from "./ReelSlideCard";
import { ReelsLoadingSkeleton } from "./ReelsLoadingSkeleton";
import type {
  ReelPost,
  ReelsViewportSnapshot,
  ReplyData,
} from "./ReelTypes";
import styles from "./ReelsView.module.scss";

let reelsViewportCache: ReelsViewportSnapshot | null = null;
let hasMountedReelsOnce = false;

export default function ReelsView({
  initialReelId,
}: {
  initialReelId?: string;
} = {}) {
  const router = useRouter();
  const { user } = useUser();
  const handleAuthorClick = useHandleUserClick();

  const [reels, setReels] = useState<ReelPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  // True while the scroller is moving so outgoing Reels stop audio immediately
  // instead of waiting for the debounced activeIndex commit.
  const [isScrolling, setIsScrolling] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false,
  );
  const [mobileNavHidden, setMobileNavHidden] = useState(false);

  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [repostedIds, setRepostedIds] = useState<Set<string>>(new Set());
  const [followingMap, setFollowingMap] = useState<Record<string, boolean>>({});
  const [followPendingMap, setFollowPendingMap] = useState<
    Record<string, boolean>
  >({});

  const [commentReelId, setCommentReelId] = useState<string | null>(null);
  const [commentAnchorLeft, setCommentAnchorLeft] = useState<number | null>(
    null,
  );
  const [replyTo, setReplyTo] = useState<ReplyData | null>(null);
  const [moreReel, setMoreReel] = useState<ReelPost | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const commentPanelRef = useRef<HTMLDivElement>(null);
  const prevActiveIndexRef = useRef(0);
  const prevNavIndexRef = useRef(0);
  const restoringScrollIndexRef = useRef<number | null>(null);
  const wasCommentOpenRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    setSavedIds(readStoredIdSet(SAVED_STORAGE_KEY));
    setRepostedIds(readStoredIdSet(REPOSTED_STORAGE_KEY));
    const mq = window.matchMedia("(max-width: 768px)");
    const syncMobile = () => setIsMobile(mq.matches);
    syncMobile();
    mq.addEventListener("change", syncMobile);
    return () => {
      mq.removeEventListener("change", syncMobile);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const reelsSeedRef = useRef<number>(getSessionFeedSeed("reels"));
  const isFreshReelsVisitRef = useRef(false);

  const loadReelsPage = useCallback(
    async (pageNum: number, append: boolean) => {
      const resolvedTargetId =
        initialReelId ||
        extractReelIdFromLocation() ||
        (reelsViewportCache?.pendingRestore
          ? reelsViewportCache.activeReelId
          : undefined);

      // Instant 0ms restore when returning via Back from a profile/post to the exact reel & scroll position
      if (
        !append &&
        pageNum === 1 &&
        resolvedTargetId &&
        reelsViewportCache &&
        reelsViewportCache.reels.length > 0
      ) {
        const cachedIdx = reelsViewportCache.reels.findIndex(
          (p) => p._id === resolvedTargetId,
        );
        if (cachedIdx >= 0) {
          hasMountedReelsOnce = true;
          const snapshot = reelsViewportCache;
          reelsViewportCache = { ...snapshot, pendingRestore: false };
          restoringScrollIndexRef.current = cachedIdx > 0 ? cachedIdx : null;
          prevActiveIndexRef.current = cachedIdx;
          prevNavIndexRef.current = cachedIdx;
          setReels(snapshot.reels);
          setActiveIndex(cachedIdx);
          setPage(snapshot.page);
          setHasMore(snapshot.hasMore);
          setFollowingMap((prev) => ({ ...snapshot.followingMap, ...prev }));
          setLoading(false);
          prefetchReelsWindow(snapshot.reels, cachedIdx, 9);
          return;
        }
      }

      // When switching fresh to /reels from another page (not Back-from-profile),
      // rotate to a brand-new feed seed so users always discover fresh Reels!
      if (!append && pageNum === 1) {
        if (!resolvedTargetId && hasMountedReelsOnce) {
          reelsSeedRef.current = resetSessionFeedSeed("reels");
          isFreshReelsVisitRef.current = true;
          restoringScrollIndexRef.current = null;
          prevActiveIndexRef.current = 0;
          prevNavIndexRef.current = 0;
          setActiveIndex(0);
          scrollerRef.current?.scrollTo({
            top: 0,
            behavior: "instant" as ScrollBehavior,
          });
        } else {
          isFreshReelsVisitRef.current = false;
        }
        hasMountedReelsOnce = true;
      }

      const seed = reelsSeedRef.current;
      const cacheKey = `reels:page1:${seed}`;

      // Instant hydration from pre-warmed boot cache or persisted SWR on page 1 (skip stale latest on fresh page switch)
      let hadInstantCache = false;
      if (!append && pageNum === 1 && !isFreshReelsVisitRef.current) {
        const warm =
          readSWR<{ reels: ReelPost[]; hasMore: boolean }>(cacheKey, 180_000) ||
          readSWR<{ reels: ReelPost[]; hasMore: boolean }>(
            "reels:latest",
            600_000,
          );
        if (
          warm &&
          Array.isArray(warm.data?.reels) &&
          warm.data.reels.length > 0
        ) {
          let cachedList = [...warm.data.reels];
          if (resolvedTargetId) {
            const idx = cachedList.findIndex((p) => p._id === resolvedTargetId);
            if (idx > 0) {
              const [found] = cachedList.splice(idx, 1);
              cachedList = [found, ...cachedList];
            }
          }
          if (!resolvedTargetId || cachedList[0]?._id === resolvedTargetId) {
            hadInstantCache = true;
            setReels(cachedList);
            setHasMore(Boolean(warm.data.hasMore));
            setPage(1);
            setLoading(false);
            prefetchReelsWindow(cachedList, 0, 9);
            // If boot cache for THIS session's random seed is fresh, skip redundant page 1 fetch!
            const sessionHit = readSWR<{ reels: ReelPost[]; hasMore: boolean }>(
              cacheKey,
              180_000,
            );
            if (sessionHit?.isFresh) {
              setFollowingMap((prev) => {
                const next = { ...prev };
                for (const item of cachedList) {
                  const aid = item.author?._id;
                  if (
                    aid &&
                    typeof item.isFollowing === "boolean" &&
                    !(aid in next)
                  ) {
                    next[aid] = item.isFollowing;
                  }
                }
                return next;
              });
              return;
            }
          }
        }
      }

      try {
        if (append) setLoadingMore(true);
        else if (!hadInstantCache) setLoading(true);

        const res = await dedupeRequest(`req:reels:${pageNum}:${seed}`, () =>
          getReels(pageNum, 14, seed),
        );
        let list: ReelPost[] = Array.isArray(res?.reels)
          ? res.reels
          : Array.isArray(res?.posts)
            ? res.posts
            : [];

        if (!append && pageNum === 1 && list.length > 0) {
          writeSWR(
            cacheKey,
            { reels: list, hasMore: Boolean(res?.hasMore) },
            { persist: false },
          );
          writeSWR(
            "reels:latest",
            { reels: list.slice(0, 14), hasMore: Boolean(res?.hasMore) },
            { persist: true },
          );
        }

        // If opened via /reels/[id], pin that specific reel at index 0 cleanly
        if (!append && resolvedTargetId) {
          const idx = list.findIndex((p) => p._id === resolvedTargetId);
          if (idx > 0) {
            const [found] = list.splice(idx, 1);
            list = [found, ...list];
          } else if (idx === -1) {
            try {
              const single = await getPostById(resolvedTargetId);
              if (single?._id) {
                list = [single as ReelPost, ...list];
              }
            } catch {
              // Fall back to default feed if id not found
            }
          }
        }

        setReels((prev) => {
          if (!append) return list;
          const existing = new Set(prev.map((p) => p._id));
          return [...prev, ...list.filter((p) => !existing.has(p._id))];
        });
        setFollowingMap((prev) => {
          const next = { ...prev };
          for (const item of list) {
            const aid = item.author?._id;
            if (
              aid &&
              typeof item.isFollowing === "boolean" &&
              !(aid in next)
            ) {
              next[aid] = item.isFollowing;
            }
          }
          return next;
        });
        setPage(pageNum);
        setHasMore(Boolean(res?.hasMore));
      } catch {
        // handled silently
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [initialReelId],
  );

  // Sync active reel ID into URL bar (/reels/<id>) as user scrolls — preserve Next.js history state!
  // On initial load of `/reels` (no initialReelId and still on slide 0), keep `/reels` untouched so
  // crawlers and canonical URL resolution see `/reels` cleanly until the user actually scrolls.
  const hasScrolledReelsRef = useRef(Boolean(initialReelId));
  useEffect(() => {
    if (activeIndex > 0) {
      hasScrolledReelsRef.current = true;
    }
    if (restoringScrollIndexRef.current !== null) return;
    if (!hasScrolledReelsRef.current) return;
    const active = reels[activeIndex];
    if (!active?._id || typeof window === "undefined") return;
    const targetPath = `/reels/${active._id}`;
    if (window.location.pathname === targetPath) return;
    // Defer replaceState slightly on mobile so WebKit scroll-snap momentum is never interrupted
    const timer = window.setTimeout(() => {
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(window.history.state, "", targetPath);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [activeIndex, reels]);

  // Keep in-memory viewport snapshot synced so Back from profile restores exact reel & feed order
  useEffect(() => {
    if (reels.length === 0) return;
    const active = reels[activeIndex];
    if (!active?._id) return;
    reelsViewportCache = {
      seed: reelsSeedRef.current,
      reels,
      activeIndex,
      activeReelId: active._id,
      page,
      hasMore,
      followingMap,
      pendingRestore: reelsViewportCache?.pendingRestore ?? false,
    };
  }, [reels, activeIndex, page, hasMore, followingMap]);

  // Restore exact slide scroll position synchronously before first paint when returning via Back
  useLayoutEffect(() => {
    const targetIdx = restoringScrollIndexRef.current;
    if (loading || targetIdx === null || reels.length <= targetIdx) return;
    const scroller = scrollerRef.current;
    const targetSlide = slideRefs.current[targetIdx];
    if (!scroller || !targetSlide) return;
    scroller.scrollTo({
      top: targetSlide.offsetTop,
      behavior: "instant" as ScrollBehavior,
    });
    const timer = window.setTimeout(() => {
      if (restoringScrollIndexRef.current === targetIdx) {
        restoringScrollIndexRef.current = null;
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [reels.length, loading]);

  const markReelsForReturnRestore = useCallback(() => {
    if (reels.length === 0) return;
    const active = reels[activeIndex];
    if (!active?._id) return;
    if (typeof window !== "undefined") {
      const targetPath = `/reels/${active._id}`;
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(window.history.state, "", targetPath);
      }
    }
    reelsViewportCache = {
      seed: reelsSeedRef.current,
      reels,
      activeIndex,
      activeReelId: active._id,
      page,
      hasMore,
      followingMap,
      pendingRestore: true,
    };
  }, [reels, activeIndex, page, hasMore, followingMap]);

  const handleReelAuthorClick = useCallback(
    (username: string) => {
      markReelsForReturnRestore();
      handleAuthorClick(username);
    },
    [markReelsForReturnRestore, handleAuthorClick],
  );

  // Keep Desktop Comments popover anchored snugly right beside the active actionRail without moving the video
  const computeCommentAnchor = useCallback(() => {
    if (typeof window === "undefined" || window.innerWidth <= 768) {
      setCommentAnchorLeft(null);
      return;
    }
    const activeSlide = slideRefs.current[activeIndex];
    const rail = activeSlide?.querySelector(
      '[aria-label="Tương tác thước phim"]',
    );
    if (!rail) {
      setCommentAnchorLeft(null);
      return;
    }
    const railRect = rail.getBoundingClientRect();
    const panelWidth = 368;
    const rightGutterForArrows = 64;
    const idealLeft = Math.round(railRect.right + 16);
    const maxLeft = Math.max(
      88,
      window.innerWidth - panelWidth - rightGutterForArrows,
    );
    setCommentAnchorLeft(Math.min(idealLeft, maxLeft));
  }, [activeIndex]);

  useEffect(() => {
    if (!commentReelId) return;
    computeCommentAnchor();
    window.addEventListener("resize", computeCommentAnchor);
    return () => window.removeEventListener("resize", computeCommentAnchor);
  }, [commentReelId, computeCommentAnchor]);

  // Auto-close comment popover whenever the user scrolls/switches to another reel
  useEffect(() => {
    if (prevActiveIndexRef.current !== activeIndex) {
      prevActiveIndexRef.current = activeIndex;
      setCommentReelId(null);
      setReplyTo(null);
    }
  }, [activeIndex]);

  // Recover iOS Safari layout scroll offset ONLY when mobile comment sheet actually closes (never during normal swipe!)
  useEffect(() => {
    if (!isMobile || typeof window === "undefined") return;
    if (commentReelId) {
      wasCommentOpenRef.current = true;
      return;
    }
    if (!wasCommentOpenRef.current) return;
    wasCommentOpenRef.current = false;

    const restoreAfterCommentClose = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      const scroller = scrollerRef.current;
      const targetSlide = slideRefs.current[activeIndex];
      if (scroller && targetSlide) {
        scroller.scrollTo({
          top: targetSlide.offsetTop,
          behavior: "instant" as ScrollBehavior,
        });
      }
    };

    restoreAfterCommentClose();
    const t = window.setTimeout(restoreAfterCommentClose, 140);
    return () => {
      window.clearTimeout(t);
    };
  }, [isMobile, commentReelId, activeIndex]);

  // Desktop click-outside closes comment popover while still allowing wheel scroll & nav buttons
  useEffect(() => {
    if (!commentReelId || isMobile) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (commentPanelRef.current?.contains(target)) return;
      if (target.closest('[aria-label="Điều hướng thước phim"]')) return;
      if (target.closest('[aria-label="Bình luận"]')) return;
      setCommentReelId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [commentReelId, isMobile]);

  useEffect(() => {
    loadReelsPage(1, false);
  }, [loadReelsPage]);

  // Realtime sync: new video posts, likes, and comments
  useEffect(() => {
    const prependIfVideo = (incoming: Post) => {
      if (!incoming?._id) return;
      const isVideo =
        incoming.type === "video" ||
        (Array.isArray(incoming.media) &&
          incoming.media.some((m) => m?.type === "video"));
      if (!isVideo) return;
      setReels((prev) => {
        if (prev.some((r) => r._id === incoming._id)) return prev;
        return [incoming as ReelPost, ...prev];
      });
    };

    const handleLocalCreated = (e: Event) => {
      const detail = (e as CustomEvent<Post>).detail;
      if (detail) prependIfVideo(detail);
    };

    const handleSocketCreated = (data: { post: Record<string, unknown> }) => {
      if (data?.post) prependIfVideo(data.post as unknown as Post);
    };

    const handlePostLiked = (data: {
      postId: string;
      userId: string;
      isLike: boolean;
      totalLikes: number;
    }) => {
      setReels((prev) =>
        prev.map((r) =>
          r._id === data.postId
            ? {
                ...r,
                totalLikes: data.totalLikes,
                isLike: data.userId === user?._id ? data.isLike : r.isLike,
              }
            : r,
        ),
      );
    };

    const handleCommentCreated = (data: {
      itemId: string;
      itemType: "post" | "reel";
      comment: {
        id: string;
        authorId: string;
        text: string;
        createdAt: string;
        updatedAt?: string;
        [key: string]: unknown;
      };
    }) => {
      if (!data?.itemId) return;
      setReels((prev) =>
        prev.map((r) =>
          r._id === data.itemId
            ? { ...r, totalComments: (r.totalComments || 0) + 1 }
            : r,
        ),
      );
    };

    window.addEventListener(POST_CREATED_EVENT, handleLocalCreated);
    socketService.onPostCreated(handleSocketCreated);
    socketService.onPostLiked(handlePostLiked);
    socketService.onCommentCreated(handleCommentCreated);

    return () => {
      window.removeEventListener(POST_CREATED_EVENT, handleLocalCreated);
      socketService.offPostCreated(handleSocketCreated);
      socketService.offPostLiked(handlePostLiked);
      socketService.offCommentCreated(handleCommentCreated);
    };
  }, [user?._id]);

  const reelsIdsKey = reels.map((r) => r._id).join("|");

  // Track active slide via IntersectionObserver + passive scroll fallback inside the snap scroller
  useEffect(() => {
    const root = scrollerRef.current;
    if (loading || !root || reels.length === 0) return;

    slideRefs.current.length = reels.length;

    const commitActiveSlide = (idx: number) => {
      if (Number.isNaN(idx) || idx < 0 || idx >= reels.length) return;
      if (restoringScrollIndexRef.current !== null) {
        if (idx === restoringScrollIndexRef.current) {
          restoringScrollIndexRef.current = null;
        } else {
          return;
        }
      }
      setActiveIndex((prev) => (prev === idx ? prev : idx));
    };

    const syncFromScroll = () => {
      const viewCenter = root.scrollTop + root.clientHeight / 2;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < reels.length; i += 1) {
        const el = slideRefs.current[i];
        if (!el) continue;
        const center = el.offsetTop + el.offsetHeight / 2;
        const dist = Math.abs(center - viewCenter);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      commitActiveSlide(bestIdx);
    };

    let settleTimer: number | null = null;
    let pendingObserverIdx: number | null = null;
    const beginScroll = () => {
      setIsScrolling(true);
    };
    const endScroll = () => {
      setIsScrolling(false);
    };
    const scheduleSettle = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        const nextIdx = pendingObserverIdx;
        pendingObserverIdx = null;
        if (nextIdx !== null) {
          commitActiveSlide(nextIdx);
        } else {
          syncFromScroll();
        }
        endScroll();
      }, 35);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.8) {
            const idx = Number((entry.target as HTMLElement).dataset.reelIndex);
            // Debounce snap-index commits until scrolling settles so fast flicks never
            // thrash the single shared <video> through intermediate slides.
            if (Number.isNaN(idx)) continue;
            pendingObserverIdx = idx;
          }
        }
      },
      { root, threshold: [0.8] },
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    const onScroll = () => {
      beginScroll();
      scheduleSettle();
    };
    const onScrollEnd = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      pendingObserverIdx = null;
      syncFromScroll();
      endScroll();
    };
    const onTouchMove = () => {
      beginScroll();
      scheduleSettle();
    };
    const onWheel = () => {
      beginScroll();
      scheduleSettle();
    };
    const onTouchEnd = () => {
      // Momentum scrolling that follows will keep rescheduling through onScroll;
      // a gesture that ends without scrolling settles here instead of staying stuck.
      scheduleSettle();
    };
    const clearPendingRestore = () => {
      restoringScrollIndexRef.current = null;
    };

    root.addEventListener("scroll", onScroll, { passive: true });
    root.addEventListener("scrollend", onScrollEnd, { passive: true });
    root.addEventListener("wheel", clearPendingRestore, { passive: true });
    root.addEventListener("wheel", onWheel, { passive: true });
    root.addEventListener("touchmove", clearPendingRestore, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: true });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    root.addEventListener("touchcancel", onTouchEnd, { passive: true });

    syncFromScroll();

    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      observer.disconnect();
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("scrollend", onScrollEnd);
      root.removeEventListener("wheel", clearPendingRestore);
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("touchmove", clearPendingRestore);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [reelsIdsKey, reels.length, loading]);

  // Prefetch only activeIndex + 1, and never while the active video is buffering.
  useEffect(() => {
    if (reels.length === 0) return;
    const startPrefetch = () => {
      prefetchReelsWindow(reels, activeIndex, 1);
      const nextReel = reels[activeIndex + 1];
      if (nextReel) {
        const nextMediaVid = Array.isArray(nextReel.media)
          ? nextReel.media.find((m) => m?.type === "video" && m?.url)?.url
          : undefined;
        const nextRawUrl = nextMediaVid || nextReel.fileUrl;
        if (nextRawUrl) {
          warmSharedVideoUrl(getCompatibleVideoUrl(nextRawUrl));
        }
      }
    };
    const activeVideo =
      slideRefs.current[activeIndex]?.querySelector<HTMLVideoElement>("video") || null;
    if (!activeVideo) {
      startPrefetch();
      return;
    }
    const isBuffering = () =>
      !activeVideo.paused && !activeVideo.ended && activeVideo.readyState < 3;
    const onWaiting = () => cancelGroupPrefetch("reels");
    const onReady = () => {
      if (!isBuffering()) startPrefetch();
    };
    activeVideo.addEventListener("waiting", onWaiting);
    activeVideo.addEventListener("canplay", onReady);
    activeVideo.addEventListener("playing", onReady);
    if (isBuffering()) cancelGroupPrefetch("reels");
    else startPrefetch();
    return () => {
      activeVideo.removeEventListener("waiting", onWaiting);
      activeVideo.removeEventListener("canplay", onReady);
      activeVideo.removeEventListener("playing", onReady);
    };
  }, [activeIndex, reels]);

  // Preload next API page early (when <= 7 Reels remain) so the prefetch buffer always stays full
  useEffect(() => {
    if (
      hasMore &&
      !loadingMore &&
      reels.length > 0 &&
      activeIndex >= reels.length - 7
    ) {
      loadReelsPage(page + 1, true);
    }
  }, [activeIndex, hasMore, loadingMore, loadReelsPage, page, reels.length]);

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(reels.length - 1, nextIndex));
      const target = slideRefs.current[clamped];
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [reels.length],
  );

  // Keyboard ArrowUp / ArrowDown navigation (works even while comments are open unless typing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "Escape") {
        setCommentReelId(null);
        setMoreReel(null);
        return;
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || moreReel) {
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, moreReel, scrollToIndex]);

  const userIdRef = useRef<string | undefined>(user?._id);
  userIdRef.current = user?._id;
  const isMobileRef = useRef<boolean>(isMobile);
  isMobileRef.current = isMobile;
  const followingMapRef = useRef<Record<string, boolean>>(followingMap);
  followingMapRef.current = followingMap;

  const requireAuth = useCallback(() => {
    if (!userIdRef.current && !hasClientAuthSession()) {
      router.push("/accounts/login");
      return false;
    }
    return true;
  }, [router]);

  const handleLike = useCallback(async (reel: ReelPost) => {
    if (!requireAuth()) return;
    const nextLiked = !reel.isLike;
    setReels((prev) =>
      prev.map((r) =>
        r._id === reel._id
          ? {
              ...r,
              isLike: nextLiked,
              totalLikes: nextLiked
                ? (r.totalLikes || 0) + 1
                : Math.max(0, (r.totalLikes || 0) - 1),
            }
          : r,
      ),
    );
    try {
      const res = await likePost(reel._id);
      if (typeof res?.totalLikes === "number") {
        setReels((prev) =>
          prev.map((r) =>
            r._id === reel._id
              ? {
                  ...r,
                  isLike: Boolean(res.isLike),
                  totalLikes: res.totalLikes,
                }
              : r,
          ),
        );
      }
    } catch {
      // Revert optimistic update on failure
      setReels((prev) =>
        prev.map((r) =>
          r._id === reel._id
            ? { ...r, isLike: reel.isLike, totalLikes: reel.totalLikes }
            : r,
        ),
      );
    }
  }, [requireAuth]);

  const handleFollow = useCallback(async (reel: ReelPost) => {
    if (!requireAuth()) return;
    const authorId = reel.author?._id;
    if (!authorId || authorId === userIdRef.current) return;
    const prevFollowed = Boolean(followingMapRef.current[authorId]);

    setFollowPendingMap((prev) => ({ ...prev, [authorId]: true }));
    setFollowingMap((prev) => ({ ...prev, [authorId]: !prevFollowed }));
    try {
      const res = await followUserApi(authorId);
      const isNowFollowing = res?.action === "followed";
      setFollowingMap((prev) => ({ ...prev, [authorId]: isNowFollowing }));
      showToast(
        isNowFollowing
          ? `Đã theo dõi ${reel.author.username}`
          : `Đã bỏ theo dõi ${reel.author.username}`,
      );
    } catch {
      setFollowingMap((prev) => ({ ...prev, [authorId]: prevFollowed }));
    } finally {
      setFollowPendingMap((prev) => ({ ...prev, [authorId]: false }));
    }
  }, [requireAuth, showToast]);

  const handleRepost = useCallback((reel: ReelPost) => {
    if (!requireAuth()) return;
    setRepostedIds((prev) => {
      const next = new Set(prev);
      if (next.has(reel._id)) {
        next.delete(reel._id);
        showToast("Đã hủy đăng lại thước phim");
      } else {
        next.add(reel._id);
        showToast("Đã đăng lại thước phim");
      }
      persistIdSet(REPOSTED_STORAGE_KEY, next);
      return next;
    });
  }, [requireAuth, showToast]);

  const handleShare = useCallback(async (reel: ReelPost) => {
    const shareUrl = `${window.location.origin}/post/${reel._id}`;
    try {
      if (navigator.share && isMobileRef.current) {
        await navigator.share({
          title: `Thước phim của ${reel.author?.username || "Imagelyfe"}`,
          text: reel.caption || "",
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      showToast("Đã sao chép liên kết thước phim");
    } catch {
      showToast("Đã sao chép liên kết thước phim");
    }
  }, [showToast]);

  const handleSave = useCallback((reel: ReelPost) => {
    if (!requireAuth()) return;
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(reel._id)) {
        next.delete(reel._id);
        showToast("Đã bỏ khỏi mục đã lưu");
      } else {
        next.add(reel._id);
        showToast("Đã lưu thước phim");
      }
      persistIdSet(SAVED_STORAGE_KEY, next);
      return next;
    });
  }, [requireAuth, showToast]);

  const handleOpenComments = useCallback((target: ReelPost) => {
    setReplyTo(null);
    setCommentReelId((prev) => (prev === target._id ? null : target._id));
  }, []);

  const buildMoreMenuItems = (reel: ReelPost): MenuItem[] => {
    const isOwner = Boolean(user?._id && reel.author?._id === user._id);
    const items: MenuItem[] = [];
    let id = 1;

    // On mobile, Share & Repost are consolidated into the `...` menu
    if (isMobile) {
      items.push({ id: id++, label: "Chia sẻ", action: "share" });
      items.push({
        id: id++,
        label: repostedIds.has(reel._id) ? "Hủy đăng lại" : "Đăng lại",
        action: "repost",
      });
    }

    if (isOwner) {
      items.push({ id: id++, label: "Xóa", danger: true, action: "delete" });
    } else {
      items.push({
        id: id++,
        label: "Báo cáo",
        danger: true,
        action: "report",
      });
    }

    items.push({ id: id++, label: "Đi đến bài viết", action: "go_to_post" });
    items.push({ id: id++, label: "Sao chép liên kết", action: "copy_link" });
    items.push({ id: id++, label: "Hủy", action: "cancel" });
    return items;
  };

  const handleMoreAction = async (action: string) => {
    if (!moreReel) return;
    const target = moreReel;
    setMoreReel(null);

    switch (action) {
      case "share":
        await handleShare(target);
        break;
      case "repost":
        handleRepost(target);
        break;
      case "copy_link":
        try {
          await navigator.clipboard.writeText(
            `${window.location.origin}/post/${target._id}`,
          );
          showToast("Đã sao chép liên kết");
        } catch {
          showToast("Đã sao chép liên kết");
        }
        break;
      case "go_to_post":
        markReelsForReturnRestore();
        router.push(`/post/${target._id}`);
        break;
      case "delete":
        try {
          await deletePostById(target._id);
          setReels((prev) => prev.filter((r) => r._id !== target._id));
          showToast("Đã xóa thước phim");
        } catch {
          showToast("Không thể xóa thước phim");
        }
        break;
      case "report":
        if (!requireAuth()) return;
        showToast("Đã gửi báo cáo. Cảm ơn phản hồi của bạn.");
        break;
      default:
        break;
    }
  };

  const activeCommentReel = commentReelId
    ? reels.find((r) => r._id === commentReelId) || null
    : null;

  const mobileCommentOpen = isMobile && Boolean(activeCommentReel);
  const hasReelsList = !loading && reels.length > 0;
  useBodyScrollLock(mobileCommentOpen);

  // Auto-hide mobile bottom SiderBar strictly on slide direction change (activeIndex) so JS NEVER fights touch scroll-snap
  // Disabled in iOS Add-to-Home-Screen (PWA standalone) where the bottom tab bar stays permanently pinned.
  useEffect(() => {
    if (!isMobile || !hasReelsList || isIOSStandalonePwa()) {
      setMobileNavHidden(false);
      prevNavIndexRef.current = 0;
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", {
          detail: { hidden: false },
        }),
      );
      return;
    }

    const prevIdx = prevNavIndexRef.current;
    if (activeIndex === 0) {
      setMobileNavHidden(false);
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", {
          detail: { hidden: false },
        }),
      );
    } else if (activeIndex > prevIdx) {
      setMobileNavHidden(true);
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", {
          detail: { hidden: true },
        }),
      );
    } else if (activeIndex < prevIdx) {
      setMobileNavHidden(false);
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", {
          detail: { hidden: false },
        }),
      );
    }
    prevNavIndexRef.current = activeIndex;
  }, [isMobile, hasReelsList, activeIndex]);

  // Always restore mobile SiderBar on unmount from Reels
  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", {
          detail: { hidden: false },
        }),
      );
    };
  }, []);

  // Pause active Reels video cleanly while mobile comment drawer is open, and resume on close
  useEffect(() => {
    if (!mobileCommentOpen) return;
    acquireVideoModalLock();
    return () => {
      releaseVideoModalLock();
    };
  }, [mobileCommentOpen]);

  if (loading) {
    return <ReelsLoadingSkeleton />;
  }

  if (reels.length === 0) {
    return (
      <div className={styles.reelsPage}>
        <div className={styles.centerState}>
          <Clapperboard size={48} strokeWidth={1.5} />
          <h2 className="text-ig-title font-bold text-[#f5f5f5]">
            Chưa có thước phim nào
          </h2>
          <p className="text-ig-body text-[#a8a8a8] max-w-[320px]">
            Khi bạn hoặc mọi người đăng bài viết video, các video sẽ tự động
            xuất hiện tại đây.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${styles.reelsPage} ${
        mobileNavHidden ? styles.mobileNavHidden : ""
      }`}
    >
      <div ref={scrollerRef} className={styles.reelsScroller}>
        {reels.map((reel, idx) => {
          const authorId = reel.author?._id || "";
          const isOwnPost = Boolean(user?._id && authorId === user._id);
          // On mobile/iOS, window heavy ReelSlideCard mounts to [activeIndex - 1 .. activeIndex + 2]
          // so WebKit never holds 14-42 off-screen <video>/layer trees that cause swipe jank.
          const shouldMountCard = !isMobile || Math.abs(idx - activeIndex) <= 2;
          return (
            <div
              key={reel._id}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              data-reel-index={idx}
              className={styles.reelSlide}
            >
              {shouldMountCard ? (
                <ReelSlideCard
                  reel={reel}
                  isActive={idx === activeIndex}
                  // Next Reel is pre-warmed directly in the standby iosVideoPool slot (0ms handoff, no duplicate download)
                  preloadVideo={idx === activeIndex}
                  pausedByOverlay={mobileCommentOpen}
                  isScrolling={isScrolling}
                  isMobile={isMobile}
                  isOwnPost={isOwnPost}
                  isSaved={savedIds.has(reel._id)}
                  isReposted={repostedIds.has(reel._id)}
                  isFollowing={Boolean(followingMap[authorId])}
                  followPending={Boolean(followPendingMap[authorId])}
                  onLike={handleLike}
                  onOpenComments={handleOpenComments}
                  onRepost={handleRepost}
                  onShare={handleShare}
                  onSave={handleSave}
                  onOpenMore={setMoreReel}
                  onFollow={handleFollow}
                  onAuthorClick={handleReelAuthorClick}
                />
              ) : (
                <div className={styles.reelStage} aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop floating Up / Down reel navigation buttons */}
      <div className={styles.desktopNavBtns} aria-label="Điều hướng thước phim">
        <button
          type="button"
          className={styles.navCircleBtn}
          disabled={activeIndex <= 0}
          onClick={() => scrollToIndex(activeIndex - 1)}
          aria-label="Thước phim trước"
        >
          <IgChevronUpIcon size={20} />
        </button>
        <button
          type="button"
          className={styles.navCircleBtn}
          disabled={activeIndex >= reels.length - 1}
          onClick={() => scrollToIndex(activeIndex + 1)}
          aria-label="Thước phim tiếp theo"
        >
          <IgChevronDownIcon size={20} />
        </button>
      </div>

      {/* Desktop: non-blocking compact Comments Popover (scrolling/switching reels auto-closes)
          Mobile: portal to document.body so fixed .reelsPage (bottom: 60px; overflow: hidden) never clips CommentInput */}
      {activeCommentReel &&
        (isMobile ? (
          typeof window !== "undefined" ? (
            createPortal(
              <>
                <div
                  onClick={() => setCommentReelId(null)}
                  style={{
                    position: "fixed",
                    inset: 0,
                    height: "100lvh",
                    backgroundColor: "rgba(12, 16, 20, 0.88)",
                    zIndex: 9999,
                  }}
                />
                <Comment
                  post={activeCommentReel}
                  onClose={() => setCommentReelId(null)}
                  animationClass="slideIn"
                  variant="reels"
                />
              </>,
              document.body,
            )
          ) : null
        ) : (
          <div className={styles.commentsBackdrop}>
            <div
              ref={commentPanelRef}
              className={styles.commentsPanel}
              style={
                commentAnchorLeft !== null
                  ? { left: `${commentAnchorLeft}px`, right: "auto" }
                  : undefined
              }
              role="dialog"
              aria-modal="false"
              aria-label="Bình luận thước phim"
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.commentsHeader}>
                <button
                  type="button"
                  className={styles.commentsCloseBtn}
                  onClick={() => setCommentReelId(null)}
                  aria-label="Đóng bình luận"
                >
                  <X size={18} strokeWidth={2.2} />
                </button>
                <h2 className={styles.commentsTitle}>Bình luận</h2>
                <span
                  className={styles.commentsHeaderSpacer}
                  aria-hidden="true"
                />
              </div>

              <div className={styles.commentsBody}>
                <Comment
                  post={activeCommentReel}
                  onReplySelect={(data) => setReplyTo(data)}
                  variant="reels"
                />
              </div>

              {replyTo && (
                <div className={styles.commentsReplyBanner}>
                  <span>
                    Đang trả lời <strong>@{replyTo.username}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label="Hủy trả lời"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <div className={styles.commentsInputWrap}>
                <div className={styles.commentsPillRow}>
                  {user?.profilePicture ? (
                    <Image
                      src={user.profilePicture}
                      alt={user.username || "Bạn"}
                      width={30}
                      height={30}
                      unoptimized={
                        user.profilePicture.startsWith("data:") ||
                        user.profilePicture.startsWith("blob:")
                      }
                      className={styles.commentsUserAvatar}
                    />
                  ) : (
                    <span className={styles.commentsUserAvatarFallback} />
                  )}
                  <div className={styles.commentsInputInner}>
                    <CommentInput
                      post={activeCommentReel}
                      replyTo={replyTo}
                      onReplyCancel={() => setReplyTo(null)}
                      variant="reels"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}

      {/* More (`...`) Modal reusing PostSetting (includes Share & Repost on Mobile) */}
      {moreReel && (
        <PostSetting
          profileId={moreReel.author?._id || ""}
          menuItems={buildMoreMenuItems(moreReel)}
          onAction={handleMoreAction}
          onClose={() => setMoreReel(null)}
        />
      )}

      {toast && (
        <div role="status" className={styles.toast}>
          {toast}
        </div>
      )}
    </div>
  );
}
