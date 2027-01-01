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
import { ChevronLeft, Clapperboard, Plus, X } from "lucide-react";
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
import PostSetting, { MenuItem } from "@/components/post/PostSettingModal";
import PostActions from "@/components/post/PostActions";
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
import { prefetchReelsWindow } from "@/utils/mediaPrefetch";
import { canPreloadNextVideo, requiresMediaGestureElement, SILENT_WAV_DATA_URI, subscribeMediaGestureUnlock, supportsVideoPreload, warmSharedVideoUrl } from "@/utils/iosVideoPool";
import { isActiveCallMediaLocked } from "@/utils/callMediaLock";
import { isVideoModalLocked } from "@/components/common/videoPlayerCoordinator";
import { getCompatibleVideoUrl } from "@/utils/mediaUrl";
import { hasClientAuthSession } from "@/utils/authSession";
import { useVirtualizer } from "@/hooks/useVirtualizer";
import { IgChevronDownIcon, IgChevronUpIcon } from "./ReelsIcons";
import {
  REPOSTED_STORAGE_KEY,
  SAVED_STORAGE_KEY,
  extractReelIdFromLocation,
  getAlignedReelSnapTarget,
  getReelAudioTarget,
  getReleasedReelTarget,
  getReelSnapTarget,
  getReelVideoMedia,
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

export interface ReelsOverlayRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function buildClipInsetFromRect(rect?: ReelsOverlayRect | null): string {
  if (!rect || typeof window === "undefined") {
    return "inset(8% 0% 8% 0% round 12px)";
  }
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const top = Math.max(0, Math.round(rect.top));
  const left = Math.max(0, Math.round(rect.left));
  const right = Math.max(0, Math.round(vw - (rect.left + rect.width)));
  const bottom = Math.max(0, Math.round(vh - (rect.top + rect.height)));
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 0px)`;
}

export default function ReelsView({
  initialReelId,
  initialReel,
  initialTime = 0,
  originRect = null,
  onBack,
  externalPosts,
  onExternalNearEnd,
  onExternalLike,
  onExternalDelete,
}: {
  initialReelId?: string;
  initialReel?: ReelPost;
  initialTime?: number;
  originRect?: ReelsOverlayRect | null;
  /** `resumeAt` is where the opening reel stopped, for the player underneath. */
  onBack?: (resumeAt?: number) => void;
  /** Fixed list (e.g. Explore) shown instead of the Reels feed. */
  externalPosts?: ReelPost[];
  onExternalNearEnd?: () => void;
  onExternalLike?: (postId: string, isLike: boolean) => void;
  onExternalDelete?: (postId: string) => void;
} = {}) {
  const isOverlayMode = Boolean(onBack);
  const [overlayPhase, setOverlayPhase] = useState<
    "entering" | "open" | "closing"
  >(() => (isOverlayMode ? "entering" : "open"));
  const closeTimerRef = useRef<number | null>(null);
  const router = useRouter();
  const { user } = useUser();
  const handleAuthorClick = useHandleUserClick();

  const [reels, setReels] = useState<ReelPost[]>(() =>
    externalPosts ?? (initialReel ? [initialReel] : []),
  );
  const [loading, setLoading] = useState(() => !initialReel && !externalPosts);
  // Append only never-seen posts so local likes and removals survive parent updates.
  const seenExternalRef = useRef(new Set(externalPosts?.map((p) => p._id)));
  useEffect(() => {
    const fresh = externalPosts?.filter((p) => !seenExternalRef.current.has(p._id));
    if (!fresh?.length) return;
    fresh.forEach((p) => seenExternalRef.current.add(p._id));
    setReels((prev) => [...prev, ...fresh]);
  }, [externalPosts]);

  // Discarded renders of the lazy overlay can start media requests even off-DOM.
  const [canMountPlayers, setCanMountPlayers] = useState(!isOverlayMode);
  useLayoutEffect(() => {
    if (!isOverlayMode) return;
    setCanMountPlayers(true);
  }, [isOverlayMode]);

  // Smooth Instagram expand animation from the tapped Home video rect on open
  useEffect(() => {
    if (!isOverlayMode) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setOverlayPhase("open");
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, [isOverlayMode]);

  // iOS can stop repainting a playing video inside a clipped, will-change layer,
  // so both are dropped once the open animation has finished.
  const [overlaySettled, setOverlaySettled] = useState(false);
  useEffect(() => {
    if (overlayPhase !== "open") return;
    const timer = window.setTimeout(() => setOverlaySettled(true), 320);
    return () => window.clearTimeout(timer);
  }, [overlayPhase]);

  const handleAnimatedBack = useCallback(() => {
    if (!onBack) return;
    if (closeTimerRef.current) return;
    // Restore the full-screen clip for one frame so the close animation has a start value.
    setOverlaySettled(false);
    closeTimerRef.current = window.setTimeout(() => {
      setOverlayPhase("closing");
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        // Only the opening reel maps back to the Home post; a dormant local <video> stays at 0.
        const slide = activeIndexRef.current === 0 ? slideRefs.current[0] : null;
        const times = Array.from(slide?.querySelectorAll("video") ?? [], (v) => v.currentTime);
        onBack(times.length ? Math.max(...times) : undefined);
      }, 240);
    }, 34);
  }, [onBack]);
  const handlePageBack = useCallback(() => {
    if (window.history.length > 1) router.back();
    else router.push("/");
  }, [router]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  // True while the scroller is moving so outgoing Reels stop audio immediately
  // instead of waiting for the debounced activeIndex commit.
  const [isScrolling, setIsScrolling] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false,
  );
  const sharedAudioRef = useRef<HTMLAudioElement>(null);
  const retainTrack = isMobile && requiresMediaGestureElement();
  // Home passes originRect: move its playing <video> into the overlay instead of loading a second one.
  const useReelPool = !isOverlayMode || retainTrack || Boolean(originRect);
  const [headerHidden, setHeaderHidden] = useState(false);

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
  const [reelSheet, setReelSheet] = useState<{ reel: ReelPost; view: "report" | "share" } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Prime an unused retained track even when the first Reel has original audio.
  useEffect(() => {
    if (!retainTrack) return;
    let primedAudio: HTMLAudioElement | null = null;
    const isUnusedPrime = (audio: HTMLAudioElement) => !audio.dataset.reelAudioOwner && audio.getAttribute("src") === SILENT_WAV_DATA_URI;
    const prime = () => {
      const audio = sharedAudioRef.current;
      if (!audio || commentReelId || moreReel || overlayPhase !== "open" ||
          isActiveCallMediaLocked() || isVideoModalLocked() ||
          audio.dataset.reelAudioOwner || audio.getAttribute("src")) return;
      primedAudio = audio;
      audio.src = SILENT_WAV_DATA_URI;
      audio.muted = false;
      void audio.play().then(() => {
        if (isUnusedPrime(audio)) audio.pause();
      }).catch(() => {
        if (isUnusedPrime(audio)) audio.removeAttribute("src");
      });
    };
    const unsubscribe = subscribeMediaGestureUnlock(prime);
    if (navigator.userActivation?.isActive) prime();
    return () => {
      unsubscribe();
      if (primedAudio && isUnusedPrime(primedAudio)) primedAudio.pause();
    };
  }, [retainTrack, commentReelId, moreReel, overlayPhase]);
  // End retained track priming.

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
        !isOverlayMode &&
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
      if (!isOverlayMode && !append && pageNum === 1) {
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
      let hadInstantCache = Boolean(initialReel && !append && pageNum === 1);
      if (!isOverlayMode && !append && pageNum === 1 && !isFreshReelsVisitRef.current) {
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

        // Reuse the boot page, but pin the exact Home media only in this viewer.
        const cached = isOverlayMode && pageNum === 1
          ? readSWR<{ reels: ReelPost[]; hasMore: boolean }>(cacheKey, 180_000)
          : null;
        const res = cached?.isFresh && cached.data.reels?.length
          ? cached.data
          : await dedupeRequest(`req:reels:page${pageNum}:${seed}`, () =>
              getReels(pageNum, 14, seed),
            );
        let list: ReelPost[] = Array.isArray(res?.reels)
          ? res.reels
          : Array.isArray(res?.posts)
            ? res.posts
            : [];

        if (!append && pageNum === 1 && !cached?.isFresh && list.length > 0) {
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

        // If opened via Home video overlay, keep the tapped video pinned at index 0
        if (!append && initialReel) {
          list = [
            initialReel,
            ...list.filter((p) => p._id !== initialReel._id),
          ];
        } else if (!append && resolvedTargetId) {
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
    [initialReelId, initialReel, isOverlayMode],
  );

  // Sync active reel ID into URL bar (/reels/<id>) as user scrolls — preserve Next.js history state!
  // On initial load of `/reels` (no initialReelId and still on slide 0), keep `/reels` untouched so
  // crawlers and canonical URL resolution see `/reels` cleanly until the user actually scrolls.
  const hasScrolledReelsRef = useRef(Boolean(initialReelId));
  useEffect(() => {
    if (isOverlayMode) return;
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
  }, [activeIndex, reels, isOverlayMode]);

  // Keep in-memory viewport snapshot synced so Back from profile restores exact reel & feed order
  useEffect(() => {
    if (isOverlayMode) return;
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
  }, [reels, activeIndex, page, hasMore, followingMap, isOverlayMode]);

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

  // Switching reels: the desktop popover follows the active reel, the mobile sheet closes.
  useEffect(() => {
    if (prevActiveIndexRef.current !== activeIndex) {
      prevActiveIndexRef.current = activeIndex;
      const nextId = isMobileRef.current ? null : reels[activeIndex]?._id ?? null;
      setCommentReelId((prev) => (prev ? nextId : null));
      setReplyTo(null);
    }
  }, [activeIndex, reels]);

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
    const scroller = scrollerRef.current;
    const cancelRestore = () => window.clearTimeout(t);
    const inputs = ["touchstart", "pointerdown", "wheel"];
    inputs.forEach((type) => scroller?.addEventListener(type, cancelRestore, { passive: true, once: true }));
    return () => {
      window.clearTimeout(t);
      inputs.forEach((type) => scroller?.removeEventListener(type, cancelRestore));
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

  // Replaying the mount effect is not another visit: keep the warmed seed and list.
  const initialLoadRef = useRef<typeof loadReelsPage | null>(null);
  useEffect(() => {
    if (externalPosts) return;
    if (initialLoadRef.current === loadReelsPage) return;
    initialLoadRef.current = loadReelsPage;
    loadReelsPage(1, false);
  }, [loadReelsPage, externalPosts]);


  // Realtime sync: new video posts, likes, and comments
  useEffect(() => {
    const prependIfVideo = (incoming: Post) => {
      if (externalPosts || !incoming?._id) return;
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
  }, [user?._id, externalPosts]);

  const hasReelsList = !loading && reels.length > 0;
  const [slideHeight, setSlideHeight] = useState(800);
  useLayoutEffect(() => {
    const root = scrollerRef.current;
    if (!hasReelsList || !root) return;
    const measure = () => {
      if (root.clientHeight) setSlideHeight(root.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [hasReelsList]);

  // Keep navigation and history on the committed slide until snap finishes.
  const [snapTarget, setSnapTarget] = useState<number | null>(null);
  const [audioTarget, setAudioTarget] = useState<number | null>(null);
  const { startIndex } = useVirtualizer({
    count: hasReelsList ? reels.length : 0,
    estimatedItemHeight: slideHeight,
    fixedItemHeight: slideHeight,
    overscan: 0,
    scrollMode: "container",
    scrollContainerRef: scrollerRef,
    onNearEnd: () => externalPosts ? onExternalNearEnd?.() : loadReelsPage(page + 1, true),
    nearEndThreshold: 7 * slideHeight,
    hasMore,
    loading: loadingMore,
  });
  const previewIndex = isScrolling ? startIndex : activeIndex;
  const canPreview = isMobile && canPreloadNextVideo();
  const canPreviewRef = useRef(canPreview);
  canPreviewRef.current = canPreview;
  const incoming = canPreview && isScrolling && !commentReelId && !moreReel && overlayPhase === "open"
    ? snapTarget : null;
  const preloadIndex = isMobile && supportsVideoPreload()
    ? incoming ?? (previewIndex === activeIndex ? activeIndex + 1 : previewIndex)
    : -1;
  useEffect(() => {
    if (!useReelPool) return;
    const next = reels[preloadIndex];
    const media = next && getReelVideoMedia(next);
    const url = media?.url || next?.fileUrl;
    warmSharedVideoUrl(url ? getCompatibleVideoUrl(url) : null, !next?.fallbackAudio?.url);
  }, [useReelPool, preloadIndex, reels, activeIndex]);
  useEffect(() => {
    if (useReelPool) return () => warmSharedVideoUrl(null);
  }, [useReelPool]);

  // Appending a page must not reset a held gesture or its pending settle timer.
  useEffect(() => {
    const root = scrollerRef.current;
    if (!hasReelsList || !root) return;

    const commitActiveSlide = () => {
      if (!root.clientHeight) return;
      const nearest = Math.round(root.scrollTop / root.clientHeight);
      const idx = Math.max(0, Math.min(root.childElementCount - 1, nearest));
      const restoring = restoringScrollIndexRef.current;
      if (restoring !== null && restoring !== idx) return;
      // Repair an interrupted touch snap only after scrolling has stopped.
      const alignedTop = idx * root.clientHeight;
      if (swipe && restoring === null && Math.abs(root.scrollTop - alignedTop) > 1) {
        root.scrollTop = alignedTop;
      }
      restoringScrollIndexRef.current = null;
      setActiveIndex(idx);
    };

    let settleTimer: number | null = null;
    let dragging = false;
    let touchHeld = false;
    let alignmentFrame = 0;
    let predicted: HTMLElement | null = null;
    let swipe: { top: number; y: number; lastY: number; dy: number } | null = null;
    let cancelled = false;
    const revokeAudio = () => {
      cancelAnimationFrame(alignmentFrame);
      setAudioTarget(null);
    };
    const updateAudioTarget = () => {
      if (!canPreviewRef.current || dragging || touchHeld || cancelled || restoringScrollIndexRef.current !== null) {
        revokeAudio();
        return;
      }
      cancelAnimationFrame(alignmentFrame);
      const top = root.scrollTop;
      const height = root.clientHeight;
      // The browser can announce the destination before OR after touchend.
      // Only the released, majority-visible destination may sound during momentum.
      if (predicted?.parentElement === root) {
        setAudioTarget(getReelAudioTarget(
          top, height, root.childElementCount, activeIndexRef.current, Number(predicted.dataset.reelIndex),
        ));
        return;
      }
      const released = swipe && getReleasedReelTarget(
        swipe.top, top, swipe.dy, height, root.childElementCount, activeIndexRef.current,
      );
      if (released !== null) {
        setAudioTarget(released);
        return;
      }
      // Ambiguous gestures and non-touch scrolling still need a stable snap.
      setAudioTarget(null);
      if (!height || Math.abs(top - Math.round(top / height) * height) > 1) return;
      alignmentFrame = requestAnimationFrame(() => {
        if (root.clientHeight !== height || restoringScrollIndexRef.current !== null) return;
        setAudioTarget(getAlignedReelSnapTarget(root.scrollTop, top, height, root.childElementCount, activeIndexRef.current));
      });
    };
    const onSnapChanging = (event: Event) => {
      if (event.target !== root) return;
      predicted = (event as Event & { snapTargetBlock?: HTMLElement | null }).snapTargetBlock ?? null;
      updateAudioTarget();
    };
    const beginScroll = () => {
      setIsScrolling(true);
    };
    const endScroll = () => {
      setIsScrolling(false);
      setSnapTarget(null);
      predicted = null;
      swipe = null;
      cancelled = false;
      revokeAudio();
    };
    const scheduleSettle = () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        if (dragging || touchHeld) return;
        commitActiveSlide();
        endScroll();
      }, 100);
    };

    const updateTarget = () => {
      if (!canPreviewRef.current || restoringScrollIndexRef.current !== null) return;
      setSnapTarget(dragging ? null : getReelSnapTarget(
        root.scrollTop, root.clientHeight, root.childElementCount, activeIndexRef.current,
      ));
    };
    const onScroll = () => {
      // A viewport resize can re-snap the same idle slide without navigation.
      if (!dragging && !touchHeld && settleTimer === null &&
          restoringScrollIndexRef.current === null && root.clientHeight > 0 &&
          Math.abs(root.scrollTop - activeIndexRef.current * root.clientHeight) <= 1) return;
      beginScroll();
      updateTarget();
      updateAudioTarget();
      scheduleSettle();
    };
    const onScrollEnd = () => {
      if (dragging || touchHeld) return;
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      commitActiveSlide();
      endScroll();
    };
    const onTouchStart = (event: TouchEvent) => {
      touchHeld = true;
      cancelled = event.touches.length !== 1;
      predicted = null;
      const y = event.touches[0]?.clientY;
      swipe = !cancelled && !("onscrollsnapchanging" in root) && restoringScrollIndexRef.current === null
        ? { top: root.scrollTop, y, lastY: y, dy: 0 } : null;
      revokeAudio();
    };
    const trackSwipe = (y: number) => {
      if (!swipe || y === swipe.lastY) return;
      swipe.dy = swipe.lastY - y;
      swipe.lastY = y;
    };
    const onTouchMove = (event: TouchEvent) => {
      dragging = true;
      if (event.touches.length === 1) trackSwipe(event.touches[0].clientY);
      else swipe = null;
      revokeAudio();
      setSnapTarget(null);
      beginScroll();
    };
    const onWheel = () => {
      beginScroll();
      predicted = null;
      swipe = null;
      revokeAudio();
      scheduleSettle();
    };
    const onTouchEnd = (event: TouchEvent) => {
      touchHeld = event.touches.length > 0;
      if (touchHeld) return;
      cancelled = cancelled || event.type === "touchcancel";
      if (cancelled || !dragging || !event.changedTouches.length) swipe = null;
      if (swipe) {
        trackSwipe(event.changedTouches[0].clientY);
        if (swipe.dy * (swipe.y - swipe.lastY) <= 0) swipe = null;
      }
      dragging = false;
      updateTarget();
      updateAudioTarget();
      // Momentum scrolling that follows will keep rescheduling through onScroll;
      // a gesture that ends without scrolling settles here instead of staying stuck.
      scheduleSettle();
    };
    const clearPendingRestore = () => {
      restoringScrollIndexRef.current = null;
    };

    root.addEventListener("scroll", onScroll, { passive: true });
    root.addEventListener("scrollsnapchanging", onSnapChanging);
    root.addEventListener("scrollend", onScrollEnd, { passive: true });
    root.addEventListener("wheel", clearPendingRestore, { passive: true });
    root.addEventListener("wheel", onWheel, { passive: true });
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", clearPendingRestore, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: true });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    root.addEventListener("touchcancel", onTouchEnd, { passive: true });

    commitActiveSlide();

    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("scrollsnapchanging", onSnapChanging);
      root.removeEventListener("scrollend", onScrollEnd);
      root.removeEventListener("wheel", clearPendingRestore);
      root.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(alignmentFrame);
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", clearPendingRestore);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [hasReelsList]);

  useEffect(() => {
    if (reels.length) prefetchReelsWindow(reels, previewIndex, 3);
  }, [previewIndex, reels]);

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
      onExternalLike?.(reel._id, nextLiked);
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
  }, [requireAuth, onExternalLike]);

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

  const handleShare = useCallback((reel: ReelPost) => {
    setReelSheet({ reel, view: "share" });
  }, []);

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
        handleShare(target);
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
          onExternalDelete?.(target._id);
          setReels((prev) => prev.filter((r) => r._id !== target._id));
          showToast("Đã xóa thước phim");
        } catch {
          showToast("Không thể xóa thước phim");
        }
        break;
      case "report":
        if (!requireAuth()) return;
        setReelSheet({ reel: target, view: "report" });
        break;
      default:
        break;
    }
  };

  const activeCommentReel = commentReelId
    ? reels.find((r) => r._id === commentReelId) || null
    : null;

  const mobileCommentOpen = isMobile && Boolean(activeCommentReel);
  useBodyScrollLock(mobileCommentOpen);

  // The "Reels" title stays for the first 3 reels, fades when swiping deeper and
  // returns when swiping back. The back arrow never hides.
  // Driven by activeIndex so JS never fights touch scroll-snap.
  useEffect(() => {
    const prevIdx = prevNavIndexRef.current;
    prevNavIndexRef.current = activeIndex;
    if (activeIndex < 3 || activeIndex < prevIdx) setHeaderHidden(false);
    else if (activeIndex > prevIdx) setHeaderHidden(true);
  }, [activeIndex]);

  // Home overlay: closes the overlay. Reels page: replaces the mobile bottom bar
  // (hidden in NavigationSidebar.module.scss via data-reels-immersive).
  const immersive = isOverlayMode ? undefined : "true";
  const reelsHeader = (
    <div
      className={`${styles.overlayHeader} ${
        isOverlayMode ? "" : styles.pageHeader
      } ${headerHidden ? styles.headerHidden : ""}`}
    >
      <button
        type="button"
        className={styles.overlayBackBtn}
        onClick={isOverlayMode ? handleAnimatedBack : handlePageBack}
        aria-label={isOverlayMode && !externalPosts ? "Quay lại bảng tin" : "Quay lại"}
      >
        <ChevronLeft size={28} strokeWidth={2} />
      </button>
      {!externalPosts && <span className={styles.overlayTitle}>Reels</span>}
      {externalPosts && (
        <button
          type="button"
          className={styles.viewerCreateBtn}
          onClick={() => {
            handleAnimatedBack();
            window.dispatchEvent(new CustomEvent("ig:open-create-post"));
          }}
          aria-label="Tạo bài viết mới"
        >
          <Plus size={28} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  if (loading) {
    return (
      <ReelsLoadingSkeleton immersive={immersive}>
        {reelsHeader}
      </ReelsLoadingSkeleton>
    );
  }

  if (reels.length === 0) {
    return (
      <div className={styles.reelsPage} data-reels-immersive={immersive}>
        {reelsHeader}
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

  const overlayClipStyle: React.CSSProperties | undefined = isOverlayMode
    ? overlayPhase === "entering" || overlayPhase === "closing"
      ? {
          clipPath: buildClipInsetFromRect(originRect),
          opacity: overlayPhase === "closing" ? 0.92 : 0.96,
        }
      : {
          clipPath: overlaySettled ? "none" : "inset(0px 0px 0px 0px round 0px)",
          willChange: overlaySettled ? "auto" : undefined,
          opacity: 1,
        }
    : undefined;

  return (
    <div
      data-reels-overlay={isOverlayMode ? "true" : undefined}
      data-reels-immersive={immersive}
      style={overlayClipStyle}
      className={`${styles.reelsPage} ${
        isOverlayMode ? styles.reelsOverlayMode : ""
      } ${externalPosts ? styles.externalViewer : ""} ${
        isOverlayMode && overlayPhase === "entering"
          ? styles.reelsOverlayEntering
          : ""
      } ${
        isOverlayMode && overlayPhase === "closing"
          ? styles.reelsOverlayClosing
          : ""
      }`}
    >
      {reelsHeader}

      {retainTrack && <audio ref={sharedAudioRef} loop preload="auto" aria-hidden="true" />}
      <div ref={scrollerRef} className={styles.reelsScroller}>
        {reels.map((reel, idx) => {
          const authorId = reel.author?._id || "";
          const isOwnPost = Boolean(user?._id && authorId === user._id);
          // Keep snap targets stable, but only mount nearby players and the current owner.
          const distance = Math.abs(idx - previewIndex);
          const shouldMountCard = idx === activeIndex || distance <= 3;
          return (
            <div
              key={reel._id}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              data-reel-index={idx}
              className={styles.reelSlide}
            >
              {canMountPlayers && shouldMountCard ? (
                <ReelSlideCard
                  reel={reel}
                  isActive={idx === activeIndex && incoming === null}
                  silentPreview={idx === incoming}
                  previewAudioAllowed={idx === incoming && idx === audioTarget}
                  preloadNext={idx === preloadIndex}
                  preloadVideo={idx >= previewIndex - 1 && idx <= previewIndex + 3}
                  pausedByOverlay={mobileCommentOpen}
                  isScrolling={isScrolling}
                  isMobile={isMobile}
                  useSharedPool={useReelPool}
                  sharedAudioRef={retainTrack ? sharedAudioRef : undefined}
                  initialTime={isOverlayMode && idx === 0 ? initialTime : 0}
                  showAllMedia={Boolean(externalPosts)}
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
                    backgroundColor: "rgba(0, 0, 0, 0.38)",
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
              // Not a dialog: dialogMedia would pause the reel beside it.
              role="region"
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
                  key={activeCommentReel._id}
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
                      key={activeCommentReel._id}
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

      {reelSheet && (
        <PostActions
          initialView={reelSheet.view}
          post={reelSheet.reel as unknown as Post}
          onClose={() => setReelSheet(null)}
          onDelete={() => {}}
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
