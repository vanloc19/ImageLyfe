"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { Plus } from "lucide-react";
import type { ReelPost } from "@/components/reels/ReelTypes";
import HomeUi from "./HomeFeed";
import styles from "./HomeClient.module.scss";
import { getHomePosts } from "@/services/HomeService";
import { useNavItems } from "@/hooks/useNavItems";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";
import StoryUserHome from "@/components/story/StoryBar";
import { usePostContext } from "@/contexts/PostContext";
import Suggestions from "./Suggestions";
import VirtualizedPostList from "@/components/common/VirtualizedPostList";
import { Post } from "@/types/Home";
import PostModal from "@/components/post/PostModal";
import { createPortal } from "react-dom";
import Comment from "@/components/post/CommentList";
import { usePostSettingModal } from "@/hooks/usePostSettingModal";
import { usePostEvents } from "@/components/post/postEvents";
import SlidePanel from "@/components/common/SlidePanel"; // Import SlidePanel
import Notification from "@/components/notification/NotificationPanel"; // Import Notification component
import ImagelyfeLogo from "@/components/common/BrandLogo";
import {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "@/components/common/VideoPlayer";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import {
  dedupeRequest,
  getSessionFeedSeed,
  readSWR,
  resetSessionFeedSeed,
  writeSWR,
} from "@/utils/fastCache";
import { getAccessToken, subscribeAuthSession } from "@/utils/authSession";
import { prefetchHomePostsWindow } from "@/utils/mediaPrefetch";
import { getCompatibleVideoUrl } from "@/utils/mediaUrl";
import { canPreloadNextVideo, findNextSingleVideoPost, holdSharedVideoForHandoff, warmSharedVideoUrl } from "@/utils/iosVideoPool";
import { primeMediaDurationsFromItems } from "@/utils/mediaDurationCache";
import { consumeSavedHomeScroll } from "@/hooks/useMobileTabSwipe";

import { setFeedResume } from "@/components/common/videoPlayerCoordinator";

const ReelsView = dynamic(() => import("@/components/reels/ReelsView"), {
  ssr: false,
});

export default function Home() {
  const { posts, setPosts, handleLikeRealtime } = usePostContext();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const prevScrollYRef = useRef(0);
  const restoredScrollRef = useRef(false);
  const [showHeader, setShowHeader] = useState(true);

  // Pagination states
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const limit = 15; // Tăng lên vì virtualization handle được nhiều hơn

  const pageRef = useRef(page);
  pageRef.current = page;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadingMoreRef = useRef(loadingMore);
  loadingMoreRef.current = loadingMore;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const postsRef = useRef(posts);
  postsRef.current = posts;

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentVideoTime, setCurrentVideoTime] = useState(0);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [currentPosterUrl, setCurrentPosterUrl] = useState<string | undefined>(
    undefined,
  );
  const modalContainerRef = useRef<HTMLDivElement>(null);

  // --- Mobile view and comment modal states ---
  const [isMobileView, setIsMobileView] = useState(false);
  const [showMobileComment, setShowMobileComment] = useState(false);
  const [selectedPostForMobileComment, setSelectedPostForMobileComment] =
    useState<Post | null>(null);
  const [, setMobileVideoTime] = useState<number>(0);
  const [mobileCommentAnimationClass, setMobileCommentAnimationClass] =
    useState("");
  const [mobileOverlayAnimationClass, setMobileOverlayAnimationClass] =
    useState("");
  const [videoReelsOverlay, setVideoReelsOverlay] = useState<{
    reel: ReelPost;
    initialTime: number;
    originRect: { top: number; left: number; width: number; height: number } | null;
    postId: string;
  } | null>(null);

  // Function to handle notification click
  const handleNotificationClick = () => {
    setIsNotificationsOpen(true);
  };

  const actionStates = {
    "Thông báo": {
      isOpen: isNotificationsOpen,
      setIsOpen: setIsNotificationsOpen,
      customAction: handleNotificationClick,
    },
  };

  // Header & mobile bottom SiderBar scroll handler:
  // - Always show near top (scrollY <= 20)
  // - Scrolling down hides header & bottom nav
  // - On mobile touch: if the user holds the screen while scrolling up (duration >= 260ms
  //   or pauses > 100ms before releasing), header & bottom nav stay HIDDEN both during the
  //   drag AND after releasing (even with scroll momentum).
  // - Only a quick flick up without holding long (< 260ms, no pause, velocity >= 0.3 px/ms)
  //   reveals header & bottom nav.
  useEffect(() => {
    let rafId: number | null = null;
    let lastHidden = false;
    let isTouching = false;
    let touchStartTime = 0;
    let lastTouchTime = 0;
    let lastTouchY = 0;
    let lastTouchSampleTime = 0;
    let lastTouchVelocityY = 0; // px/ms, positive = finger moving down (scrolling up)
    let touchMovedDown = false;
    let pausedWhileHolding = false;
    let allowShowOnCurrentScroll = false;

    const emitNavVisibility = (hidden: boolean) => {
      if (hidden === lastHidden) return;
      lastHidden = hidden;
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", { detail: { hidden } })
      );
    };

    const setVisibility = (show: boolean) => {
      setShowHeader(show);
      emitNavVisibility(!show);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || document.body.classList.contains("modal-open")) return;
      const now = performance.now();
      isTouching = true;
      touchStartTime = now;
      lastTouchTime = now;
      lastTouchY = e.touches[0].clientY;
      lastTouchSampleTime = now;
      lastTouchVelocityY = 0;
      touchMovedDown = false;
      pausedWhileHolding = false;
      allowShowOnCurrentScroll = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!isTouching || e.touches.length !== 1) return;
      const now = performance.now();
      const y = e.touches[0].clientY;
      const dy = y - lastTouchY;
      const dt = Math.max(1, now - lastTouchSampleTime);
      if (dt > 100) {
        pausedWhileHolding = true;
      }
      if (Math.abs(dy) >= 2) {
        const instVel = dy / dt;
        lastTouchVelocityY = lastTouchVelocityY * 0.35 + instVel * 0.65;
        if (dy > 2) touchMovedDown = true;
        lastTouchY = y;
        lastTouchSampleTime = now;
      }
      lastTouchTime = now;
    };

    const onTouchEnd = () => {
      if (!isTouching) return;
      const now = performance.now();
      const touchDuration = now - touchStartTime;
      const staleMs = now - lastTouchSampleTime;
      const isQuickFlickUp =
        touchMovedDown &&
        !pausedWhileHolding &&
        touchDuration < 260 &&
        staleMs <= 100 &&
        lastTouchVelocityY >= 0.3;

      isTouching = false;
      lastTouchTime = now;
      lastTouchVelocityY = 0;
      // Hold & scroll up (or release after holding) NEVER reveals header/bottom nav
      allowShowOnCurrentScroll = isQuickFlickUp;
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        // A fixed body reports scrollY = 0 until the overlay restores the feed.
        if (
          document.body.classList.contains("modal-open") ||
          document.documentElement.classList.contains("ig-mobile-comment-open")
        ) {
          return;
        }
        const currentScrollY = window.scrollY;
        const prevY = prevScrollYRef.current;
        const delta = currentScrollY - prevY;

        if (currentScrollY <= 20) {
          setVisibility(true);
          prevScrollYRef.current = currentScrollY;
          return;
        }

        if (Math.abs(delta) <= 10) return;

        // Scrolling down -> hide header & bottom nav
        if (delta > 0) {
          allowShowOnCurrentScroll = false;
          setVisibility(false);
          prevScrollYRef.current = currentScrollY;
          return;
        }

        // Scrolling back up (delta < -10):
        const now = performance.now();
        const isMobileTouch =
          window.innerWidth <= 768 && (isTouching || now - lastTouchTime < 1600);

        if (isMobileTouch && (isTouching || !allowShowOnCurrentScroll)) {
          prevScrollYRef.current = currentScrollY;
          return;
        }

        setVisibility(true);
        prevScrollYRef.current = currentScrollY;
      });
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("scroll", handleScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", { detail: { hidden: false } })
      );
    };
  }, []);

  const navItems = useNavItems(actionStates);
  const notificationItem = navItems.find((item) => item.label === "Thông báo");
  const hasUnreadNotifications = useUnreadNotifications();

  // Load posts đầu tiên (mỗi lần F5 tạo seed mới để cập nhật bài mới; chuyển trang trong SPA giữ nguyên cache + ETag 304)
  const homeSeedRef = useRef<number>(0);
  const initialFetchingRef = useRef(false);
  useEffect(() => {
    const startInitialFetch = () => {
      if (initialFetchingRef.current) return;
      if (!getAccessToken()) return;
      initialFetchingRef.current = true;

      const seed = getSessionFeedSeed("home");
      homeSeedRef.current = seed;
      const sessionCacheKey = `home:page1:${seed}`;

      const cachedSession = readSWR<{ posts: Post[]; hasMore: boolean }>(
        sessionCacheKey,
        120_000
      );
      const cachedLatest =
        cachedSession ||
        readSWR<{ posts: Post[]; hasMore: boolean }>("home:latest", 600_000);

      let hadInstantData = postsRef.current.length > 0;
      if (!hadInstantData && cachedLatest?.data?.posts?.length) {
        setPosts(cachedLatest.data.posts);
        setHasMore(Boolean(cachedLatest.data.hasMore));
        setPage(1);
        setLoading(false);
        hadInstantData = true;
        prefetchHomePostsWindow(cachedLatest.data.posts, 0, 8);
      } else if (hadInstantData) {
        setLoading(false);
        prefetchHomePostsWindow(postsRef.current, 0, 8);
      }

      if (cachedSession?.isFresh && hadInstantData) {
        initialFetchingRef.current = false;
        return;
      }

      async function fetchPosts() {
        try {
          if (!hadInstantData) setLoading(true);
          const response = await dedupeRequest(
            `req:home:1:${seed}`,
            () => getHomePosts(1, limit, seed)
          );
          const fetchedPosts: Post[] = Array.isArray(response?.posts)
            ? response.posts
            : [];
          setPosts(fetchedPosts);
          setHasMore(Boolean(response?.hasMore));
          setPage(1);
          if (fetchedPosts.length > 0) {
            primeMediaDurationsFromItems(fetchedPosts);
            writeSWR(
              sessionCacheKey,
              { posts: fetchedPosts, hasMore: Boolean(response?.hasMore) },
              { persist: false }
            );
            writeSWR(
              "home:latest",
              {
                posts: fetchedPosts.slice(0, 12),
                hasMore: Boolean(response?.hasMore),
              },
              { persist: true }
            );
            prefetchHomePostsWindow(fetchedPosts, 0, 8);
          }
        } catch (err) {
          if (!hadInstantData && postsRef.current.length === 0) {
            setError((err as Error).message);
          }
        } finally {
          initialFetchingRef.current = false;
          setLoading(false);
        }
      }
      void fetchPosts();
    };

    startInitialFetch();
    const unsubscribe = subscribeAuthSession(startInitialFetch);
    return () => {
      unsubscribe();
    };
  }, [setPosts, limit]);

  // Optimized load more with synchronous ref lock (consistent session seed)
  const loadMorePosts = useCallback(async () => {
    if (!hasMoreRef.current || loadingMoreRef.current || loadingRef.current) {
      return;
    }

    loadingMoreRef.current = true;
    try {
      setLoadingMore(true);
      const nextPage = pageRef.current + 1;
      const seed = homeSeedRef.current;
      const response = await dedupeRequest(
        `req:home:${nextPage}:${seed}`,
        () => getHomePosts(nextPage, limit, seed)
      );

      const existingIds = new Set(postsRef.current.map((post) => post._id));
      const newPosts: Post[] = (response.posts || []).filter(
        (post: { _id: string }) => !existingIds.has(post._id)
      );

      if (newPosts.length > 0) {
        setPosts((prev) => [...prev, ...newPosts]);
        setPage(nextPage);
        pageRef.current = nextPage;
        prefetchHomePostsWindow(newPosts, 0, 6);
      }

      setHasMore(response.hasMore);
      hasMoreRef.current = Boolean(response.hasMore);
    } catch {
      // ignore load-more failure
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [limit, setPosts]);

  // Callback mở modal, truyền xuống HomeUi
  // Restore saved Home scroll position when returning from a swiped tab (not on F5 reload)
  useEffect(() => {
    if (loading || posts.length === 0 || restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const savedY = consumeSavedHomeScroll();
    if (savedY && savedY > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: "instant" as ScrollBehavior });
      });
    }
  }, [loading, posts.length]);

  const handleOpenPostModal = (
    post: Post,
    videoTime = 0,
    slideIndex = 0,
    posterUrl?: string,
  ) => {
    setSelectedPost(post);
    setCurrentVideoTime(videoTime);
    setCurrentSlideIndex(slideIndex);
    setCurrentPosterUrl(posterUrl);
    setIsModalOpen(true);
  };
  const handleClosePostModal = () => {
    setIsModalOpen(false);
    setSelectedPost(null);
    setCurrentVideoTime(0);
    setCurrentSlideIndex(0);
    setCurrentPosterUrl(undefined);
  };

  // Callback xóa bài viết
  const handlePostDeleted = async () => {
    try {
      setLoading(true);
      const nextSeed = resetSessionFeedSeed("home");
      homeSeedRef.current = nextSeed;
      const response = await getHomePosts(1, limit, nextSeed);
      setPosts(response.posts);
      setHasMore(response.hasMore);
      setPage(1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // Memoized posts để tránh re-render không cần thiết
  const memoizedPosts = useMemo(() => posts, [posts]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileView(window.innerWidth <= 768);
    };
    if (typeof window !== "undefined") {
      handleResize();
      window.addEventListener("resize", handleResize);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", handleResize);
      }
    };
  }, []);

  const mobileCommentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mobileCommentScrollYRef = useRef<number>(0);

  const handleOpenMobileComment = (post: Post, videoTime?: number) => {
    if (mobileCommentTimerRef.current) {
      clearTimeout(mobileCommentTimerRef.current);
      mobileCommentTimerRef.current = null;
    }
    mobileCommentScrollYRef.current = window.scrollY;
    setSelectedPostForMobileComment(post);
    setMobileVideoTime(videoTime || 0);
    setShowMobileComment(true);
    setMobileOverlayAnimationClass("");
    setMobileCommentAnimationClass("");

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setMobileOverlayAnimationClass("fadeIn");
        setMobileCommentAnimationClass("slideIn");
      });
    });
  };

  const handleCloseMobileComment = () => {
    if (mobileCommentTimerRef.current) {
      clearTimeout(mobileCommentTimerRef.current);
      mobileCommentTimerRef.current = null;
    }
    setMobileOverlayAnimationClass("fadeOut");
    setMobileCommentAnimationClass("slideOut");

    mobileCommentTimerRef.current = setTimeout(() => {
      setShowMobileComment(false);
      setSelectedPostForMobileComment(null);
      setMobileVideoTime(0);
      setMobileOverlayAnimationClass("");
      setMobileCommentAnimationClass("");
      mobileCommentTimerRef.current = null;
      // Restore exact feed scroll position if mobile keyboard shifted Safari's layout viewport
      if (Math.abs(window.scrollY - mobileCommentScrollYRef.current) > 8) {
        window.scrollTo({ top: mobileCommentScrollYRef.current, behavior: "instant" as ScrollBehavior });
      }
    }, 310);
  };

  useEffect(() => {
    return () => {
      if (mobileCommentTimerRef.current) {
        clearTimeout(mobileCommentTimerRef.current);
      }
    };
  }, []);

  // Handle click outside để đóng comments
  const handleMobileOverlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleCloseMobileComment();
  };

  const postSettingModal = usePostSettingModal(handlePostDeleted);
  usePostEvents(
    (postId, changes) =>
      setPosts((prev) => prev.map((p) => (p._id === postId ? { ...p, ...changes } : p))),
    (authorId) => setPosts((prev) => prev.filter((p) => p.author?._id !== authorId)),
  );

  const handleOpenVideoReels = useCallback(
    (
      post: Post,
      videoUrl: string,
      posterUrl?: string,
      currentTime = 0,
      originRect?: { top: number; left: number; width: number; height: number },
    ) => {
      const reelSeed: ReelPost = {
        ...post,
        type: "video",
        fileUrl: videoUrl,
        posterUrl: posterUrl || post.posterUrl,
        media: undefined,
      };
      holdSharedVideoForHandoff(getCompatibleVideoUrl(videoUrl));
      setVideoReelsOverlay({
        reel: reelSeed,
        initialTime: currentTime,
        originRect: originRect || null,
        postId: post._id,
      });
    },
    [],
  );

  const handleCloseVideoReels = useCallback((resumeAt?: number) => {
    const closingPostId = videoReelsOverlay?.postId;
    if (videoReelsOverlay?.reel.fileUrl) {
      setFeedResume({
        postId: videoReelsOverlay.postId,
        src: videoReelsOverlay.reel.fileUrl,
        currentTime: resumeAt ?? videoReelsOverlay.initialTime,
      });
    }
    setVideoReelsOverlay(null);
    // Resume the underlying Home post video directly (never evicted from shared pool)
    if (closingPostId) {
      requestAnimationFrame(() => {
        const video = document.querySelector<HTMLVideoElement>(
          `[data-post-id="${closingPostId}"] video`,
        );
        if (video && video.paused) {
          void video.play().catch(() => {});
        }
      });
    }
  }, [videoReelsOverlay]);

  const mobileCommentLocked = isMobileView && showMobileComment;
  const videoReelsLocked = isMobileView && Boolean(videoReelsOverlay);
  const [visiblePostId, setVisiblePostId] = useState<string>();
  useEffect(() => () => warmSharedVideoUrl(null), []);
  useEffect(() => {
    if (loading || !isMobileView || videoReelsLocked || mobileCommentLocked || !canPreloadNextVideo()) {
      warmSharedVideoUrl(null);
      return;
    }
    // Virtualized rows only see their own post; choose one candidate from the full feed.
    const index = Math.max(0, posts.findIndex((post) => post._id === visiblePostId));
    const next = findNextSingleVideoPost(posts, index);
    warmSharedVideoUrl(next ? getCompatibleVideoUrl(next.fileUrl) : null, true);
  }, [isMobileView, loading, mobileCommentLocked, posts, videoReelsLocked, visiblePostId]);
  useBodyScrollLock(mobileCommentLocked || videoReelsLocked);

  // Pause background Home feed videos ONLY while mobile comment drawer is open.
  // Do NOT acquire the global modal lock for videoReelsOverlay — the overlay plays
  // its own non-pooled <video> so Home's shared pool video stays intact and never turns black!
  useEffect(() => {
    if (!mobileCommentLocked) return;
    acquireVideoModalLock();
    return () => {
      releaseVideoModalLock();
    };
  }, [mobileCommentLocked]);

  // Khi modal mở, body không cuộn được
  useEffect(() => {
    if (isModalOpen || mobileCommentLocked || videoReelsLocked) {
      document.body.classList.add("modal-open");
    } else {
      document.body.classList.remove("modal-open");
    }
    return () => document.body.classList.remove("modal-open");
  }, [isModalOpen, mobileCommentLocked, videoReelsLocked]);

  if (error) return <div>Lỗi: {error}</div>;

  // Sửa renderPost để truyền callback mở PostSetting
  return (
    <div className={styles.container}>
      <div className={`${styles.header} ${!showHeader ? styles.hidden : ""}`}>
        <div className={styles.headerContent}>
          <button
            type="button"
            className={styles.mobileHeaderBtn}
            onClick={() => window.dispatchEvent(new CustomEvent("ig:open-create-post"))}
            aria-label="Tạo bài viết mới"
          >
            <Plus size={25} strokeWidth={2.1} />
          </button>

          <div className={styles.logoCenter} aria-label="Imagelyfe">
            <ImagelyfeLogo variant="wordmark" fontSize="1.65rem" />
          </div>

          <div className="flex justify-end">
            {notificationItem && (
              <button
                type="button"
                className={styles.mobileHeaderBtn}
                onClick={handleNotificationClick}
                title={notificationItem.label}
                aria-label={notificationItem.label}
                aria-expanded={isNotificationsOpen}
              >
                <span style={{ position: "relative", display: "inline-flex" }}>
                  {isNotificationsOpen
                    ? notificationItem.ActiveIcon
                    : notificationItem.icon}
                  {hasUnreadNotifications && !isNotificationsOpen && (
                    <span
                      aria-label="Có thông báo mới"
                      style={{
                        position: "absolute",
                        top: -1,
                        right: -2,
                        width: 9,
                        height: 9,
                        borderRadius: "50%",
                        backgroundColor: "#ff3040",
                        border: "1.5px solid var(--ig-primary-background, #0c1014)",
                        pointerEvents: "none",
                      }}
                    />
                  )}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      <StoryUserHome />

      {/* Virtualized Posts */}
      {loading ? (
        <HomeUi
          loading={true}
          posts={[]}
          onLikeRealtime={handleLikeRealtime}
          isMobileView={isMobileView}
        />
      ) : (
        <VirtualizedPostList
          posts={memoizedPosts}
          renderPost={(post: Post) => (
            <HomeUi
              posts={[post]}
              onVisiblePost={setVisiblePostId}
              loading={false}
              onLikeRealtime={handleLikeRealtime}
              onOpenPostModal={handleOpenPostModal}
              isMobileView={isMobileView}
              backgroundPaused={videoReelsLocked}
              onOpenMobileComment={handleOpenMobileComment}
              onOpenPostSettings={postSettingModal.handleOpenPostSettings}
              onOpenVideoReels={handleOpenVideoReels}
            />
          )}
          // itemHeight={600}
          overscan={3}
          onLoadMore={loadMorePosts}
          loading={loadingMore}
          hasMore={hasMore}
        />
      )}

      {loadingMore && (
        <div className="flex justify-center items-center py-6">
          <div className="w-6 h-6 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin"></div>
        </div>
      )}

      {/* End of posts indicator */}
      {!hasMore && posts.length > 0 && (
        <div style={{ textAlign: "center", padding: "20px", color: "#666" }}>
          Đã hiển thị tất cả bài viết
        </div>
      )}

      <Suggestions />
      <div ref={modalContainerRef} />

      {/* Desktop PostModal (portals directly to document.body like PostUploadModal) */}
      {isModalOpen && selectedPost && !isMobileView && (
        <PostModal
          post={selectedPost}
          onClose={handleClosePostModal}
          initialSlideIndex={currentSlideIndex}
          initialVideoTime={currentVideoTime}
          initialPosterUrl={currentPosterUrl}
        />
      )}

      {/* Mobile Comment Modal - single fixed sheet + light dim backdrop */}
      {typeof window !== "undefined" &&
        isMobileView &&
        showMobileComment &&
        selectedPostForMobileComment &&
        createPortal(
          <>
            <div
              className={`${styles.mobileOverlay} ${styles[mobileOverlayAnimationClass]}`}
              onClick={handleMobileOverlayClick}
              style={{
                position: "fixed",
                inset: 0,
                height: "100lvh",
                backgroundColor: "rgba(0, 0, 0, 0.38)",
                zIndex: 9999,
                opacity: mobileOverlayAnimationClass === "fadeIn" ? 1 : 0,
                transition: "opacity 0.25s ease-in-out",
              }}
            />
            <Comment
              post={selectedPostForMobileComment}
              onClose={handleCloseMobileComment}
              animationClass={mobileCommentAnimationClass}
            />
          </>,
          document.body
        )}

      {/* Mobile Reels-style fullscreen overlay when tapping a VIDEO in Home feed */}
      {typeof window !== "undefined" &&
        isMobileView &&
        videoReelsOverlay &&
        createPortal(
          <ReelsView
            initialReelId={videoReelsOverlay.reel._id}
            initialReel={videoReelsOverlay.reel}
            initialTime={videoReelsOverlay.initialTime}
            originRect={videoReelsOverlay.originRect}
            onBack={handleCloseVideoReels}
          />,
          document.body
        )}

      {/* PostSetting Modal (hiển thị ở cha, cùng cấp với các modal khác) */}
      {postSettingModal.renderModal()}

      {/* Notification Panel */}
      <SlidePanel
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        type="notification"
      >
        <Notification onClose={() => setIsNotificationsOpen(false)} />
      </SlidePanel>
    </div>
  );
}
