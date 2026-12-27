"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { Plus } from "lucide-react";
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
import { primeMediaDurationsFromItems } from "@/utils/mediaDurationCache";

export default function Home() {
  const { posts, setPosts, handleLikeRealtime } = usePostContext();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const prevScrollYRef = useRef(0);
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

  // Header & mobile bottom SiderBar scroll handler - stable rAF listener using ref to avoid re-binding on scroll
  useEffect(() => {
    let rafId: number | null = null;
    let lastHidden = false;
    const emitNavVisibility = (hidden: boolean) => {
      if (hidden === lastHidden) return;
      lastHidden = hidden;
      window.dispatchEvent(
        new CustomEvent("ig:mobile-nav-visibility", { detail: { hidden } })
      );
    };
    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (document.documentElement.classList.contains("ig-mobile-comment-open")) {
          return;
        }
        const currentScrollY = window.scrollY;
        const prevY = prevScrollYRef.current;

        if (currentScrollY <= 20) {
          setShowHeader(true);
          emitNavVisibility(false);
          prevScrollYRef.current = currentScrollY;
          return;
        }

        if (Math.abs(currentScrollY - prevY) > 10) {
          const nextShow = !(currentScrollY > prevY && currentScrollY > 20);
          setShowHeader(nextShow);
          emitNavVisibility(!nextShow);
          prevScrollYRef.current = currentScrollY;
        }
      });
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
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

  const mobileCommentLocked = isMobileView && showMobileComment;
  useBodyScrollLock(mobileCommentLocked);

  // Pause all background Home feed videos while mobile comment drawer is open
  useEffect(() => {
    if (!mobileCommentLocked) return;
    acquireVideoModalLock();
    return () => {
      releaseVideoModalLock();
    };
  }, [mobileCommentLocked]);

  // Khi modal mở, body không cuộn được
  useEffect(() => {
    if (isModalOpen || mobileCommentLocked) {
      document.body.classList.add("modal-open");
    } else {
      document.body.classList.remove("modal-open");
    }
    return () => document.body.classList.remove("modal-open");
  }, [isModalOpen, mobileCommentLocked]);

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
            <ImagelyfeLogo variant="icon" iconSize={32} />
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
              loading={false}
              onLikeRealtime={handleLikeRealtime}
              onOpenPostModal={handleOpenPostModal}
              isMobileView={isMobileView}
              onOpenMobileComment={handleOpenMobileComment}
              onOpenPostSettings={postSettingModal.handleOpenPostSettings}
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
