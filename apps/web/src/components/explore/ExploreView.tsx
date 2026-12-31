"use client";

import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { GoHeartFill } from "react-icons/go";
import { FaComment } from "react-icons/fa";
import { getExplorePosts } from "@/services/PostService";
import { getPostMediaItems } from "@/components/common/MediaCarousel";
import { getOptimizedImageUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { useCount } from "@/hooks/useCount";
import { useVirtualizer } from "@/hooks/useVirtualizer";
import {
  searchUsersApi,
  type SearchUserItem,
} from "@/services/UserService";
import { useUser } from "@/hooks/useUser";
import { resetSessionFeedSeed } from "@/utils/fastCache";
import PostModal from "@/components/post/PostModal";
import ExploreFeed from "./ExploreFeed";
import { takeWarmExplore } from "@/utils/exploreWarm";
import type { Post } from "@/types/Home";
import styles from "./ExploreView.module.scss";

const PAGE_LIMIT = 24;

function ExploreCarouselBadge() {
  return (
    <svg
      aria-label="Bài viết nhiều ảnh"
      fill="currentColor"
      height="18"
      role="img"
      viewBox="0 0 48 48"
      width="18"
    >
      <title>Bài viết nhiều ảnh</title>
      <path d="M34.8 29.7V11c0-2.9-2.3-5.2-5.2-5.2H11c-2.9 0-5.2 2.3-5.2 5.2v18.7c0 2.9 2.3 5.2 5.2 5.2h18.7c2.8-.1 5.1-2.4 5.1-5.2zM39.2 15v16.1c0 4.5-3.7 8.2-8.2 8.2H14.9c-.6 0-.9.7-.5 1.1 1 1.1 2.4 1.8 4.1 1.8h13.4c5.7 0 10.3-4.6 10.3-10.3V18.5c0-1.6-.7-3.1-1.8-4.1-.5-.4-1.2 0-1.2.6z" />
    </svg>
  );
}

function ExploreReelsBadge() {
  return (
    <svg
      aria-label="Thước phim"
      fill="currentColor"
      height="18"
      role="img"
      viewBox="0 0 24 24"
      width="18"
    >
      <title>Thước phim</title>
      <path d="m12.823 1 2.974 5.002h-5.58l-2.65-4.971c.206-.013.419-.022.642-.027L8.55 1Zm2.327 0h.298c3.06 0 4.468.754 5.64 1.887a6.007 6.007 0 0 1 1.596 2.82l.07.295h-4.629L15.15 1Zm-9.667.377L7.95 6.002H1.244a6.01 6.01 0 0 1 3.942-4.53Zm9.735 12.834-4.545-2.624a.909.909 0 0 0-1.356.668l-.008.12v5.248a.91.91 0 0 0 1.255.84l.109-.053 4.545-2.624a.909.909 0 0 0 .1-1.507l-.1-.068-4.545-2.624Zm-14.2-6.209h21.964l.015.36.003.189v6.899c0 3.061-.755 4.469-1.888 5.64-1.151 1.114-2.5 1.856-5.33 1.909l-.334.003H8.551c-3.06 0-4.467-.755-5.64-1.889-1.114-1.15-1.854-2.498-1.908-5.33L1 15.45V8.551l.003-.189Z" />
    </svg>
  );
}

interface ExploreTileProps {
  post: Post;
  index: number;
  onSelect: (index: number) => void;
  formatCount: (n: number) => string;
}

const ExploreTile = memo(
  ({ post, index, onSelect, formatCount }: ExploreTileProps) => {
    const mediaItems = getPostMediaItems(post);
    const first = mediaItems[0];
    const isVideo = first?.type === "video" || post.type === "video";
    const isMulti = mediaItems.length > 1;
    const rawMediaUrl = first?.url || post.fileUrl || "";
    const posterUrl = isVideo
      ? getVideoPosterUrl(rawMediaUrl, first?.posterUrl || post.posterUrl) || ""
      : getOptimizedImageUrl(rawMediaUrl, undefined, "thumb");
    const thumbUrl = isVideo ? posterUrl || rawMediaUrl : rawMediaUrl;

    return (
      <article
        data-explore-id={post._id}
        onClick={() => onSelect(index)}
        className={styles.tile}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(index);
          }
        }}
      >
        {isVideo && !posterUrl ? (
          <video
            src={rawMediaUrl}
            preload="metadata"
            muted
            playsInline
            className={styles.tileMedia}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbUrl}
            alt={post.caption || post.author?.username || "Khám phá"}
            loading={index < 8 ? "eager" : "lazy"}
            decoding="async"
            draggable={false}
            className={styles.tileMedia}
          />
        )}

        {isVideo ? (
          <span className={styles.typeBadge}>
            <ExploreReelsBadge />
          </span>
        ) : isMulti ? (
          <span className={styles.typeBadge}>
            <ExploreCarouselBadge />
          </span>
        ) : null}

        <div className={styles.hoverOverlay}>
          <span className={styles.statItem}>
            <GoHeartFill size={18} />
            <span>{formatCount(post.totalLikes || 0)}</span>
          </span>
          <span className={styles.statItem}>
            <FaComment size={17} />
            <span>{formatCount(post.totalComments || 0)}</span>
          </span>
        </div>
      </article>
    );
  },
);

ExploreTile.displayName = "ExploreTile";

function getGridMetrics(innerWidth: number, viewportW: number) {
  const cols = viewportW <= 1024 ? 3 : 4;
  const gap = viewportW <= 640 ? 2 : 4;
  const effectiveWidth =
    innerWidth > 0 ? innerWidth : Math.min(viewportW - 32, 1120);
  const tileWidth = Math.max(80, (effectiveWidth - gap * (cols - 1)) / cols);
  const rowHeight = tileWidth * (4 / 3) + gap;
  return { cols, gap, rowHeight };
}

export default function ExploreUi() {
  const router = useRouter();
  const { user: currentUser } = useUser();
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchUsers, setSearchUsers] = useState<SearchUserItem[]>([]);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const searchLoadingMoreRef = useRef(false);

  const [posts, setPosts] = useState<Post[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [feedStartIndex, setFeedStartIndex] = useState<number | null>(null);
  const [layoutSize, setLayoutSize] = useState({
    innerWidth: 0,
    viewportW: 1280,
  });

  const exploreInnerRef = useRef<HTMLDivElement>(null);
  const exploreSeedRef = useRef<number>(resetSessionFeedSeed("explore"));
  const isFetchingRef = useRef(false);
  const pageRef = useRef(page);
  pageRef.current = page;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const initialLoadingRef = useRef(initialLoading);
  initialLoadingRef.current = initialLoading;

  const { format } = useCount();

  const showingSearchResults = searchFocused || searchQuery.trim().length > 0;

  useEffect(() => {
    if (!currentUser?._id || !showingSearchResults) return;
    const controller = new AbortController();
    let cancelled = false;
    const q = searchQuery.trim();
    const timer = setTimeout(
      () => {
        setSearchLoading(true);
        searchLoadingMoreRef.current = false;
        void searchUsersApi(q, 1, 20, controller.signal)
          .then((res) => {
            if (cancelled) return;
            setSearchUsers(res.users);
            setSearchPage(res.page);
            setSearchHasMore(res.hasMore);
          })
          .catch(() => {
            if (!cancelled && !controller.signal.aborted) {
              setSearchUsers([]);
              setSearchHasMore(false);
            }
          })
          .finally(() => {
            if (!cancelled) setSearchLoading(false);
          });
      },
      q ? 180 : 0,
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [currentUser?._id, showingSearchResults, searchQuery]);

  const loadMoreSearchUsers = useCallback(async () => {
    if (searchLoading || !searchHasMore || searchLoadingMoreRef.current) return;
    searchLoadingMoreRef.current = true;
    setSearchLoadingMore(true);
    const nextPage = searchPage + 1;
    try {
      const res = await searchUsersApi(searchQuery.trim(), nextPage, 20);
      setSearchUsers((prev) => {
        const seen = new Set(prev.map((u) => u._id));
        const merged = [...prev];
        for (const item of res.users) {
          if (!seen.has(item._id)) {
            seen.add(item._id);
            merged.push(item);
          }
        }
        return merged;
      });
      setSearchPage(res.page);
      setSearchHasMore(res.hasMore);
    } catch {
      setSearchHasMore(false);
    } finally {
      searchLoadingMoreRef.current = false;
      setSearchLoadingMore(false);
    }
  }, [searchLoading, searchHasMore, searchPage, searchQuery]);

  useEffect(() => {
    if (!showingSearchResults) return;
    const onWindowScroll = () => {
      if (
        document.documentElement.scrollHeight -
          window.scrollY -
          window.innerHeight <
        220
      ) {
        void loadMoreSearchUsers();
      }
    };
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    return () => window.removeEventListener("scroll", onWindowScroll);
  }, [showingSearchResults, loadMoreSearchUsers]);

  // Measure grid container & viewport width cleanly for exact 4:5 row virtualization
  useLayoutEffect(() => {
    const el = exploreInnerRef.current;
    if (!el) return;

    const updateSize = () => {
      const nextInner = el.clientWidth;
      const nextViewport = window.innerWidth;
      setLayoutSize((prev) =>
        prev.innerWidth === nextInner && prev.viewportW === nextViewport
          ? prev
          : { innerWidth: nextInner, viewportW: nextViewport },
      );
    };

    updateSize();
    window.addEventListener("resize", updateSize, { passive: true });
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateSize)
        : null;
    observer?.observe(el);

    return () => {
      window.removeEventListener("resize", updateSize);
      observer?.disconnect();
    };
  }, []);

  const loadPage = useCallback(async (pageNum: number, replace = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    try {
      if (replace) {
        setInitialLoading(true);
        initialLoadingRef.current = true;
      } else {
        setLoadingMore(true);
      }

      const warm = replace && pageNum === 1 ? takeWarmExplore() : null;
      if (warm) exploreSeedRef.current = warm.seed;
      const data =
        warm?.data ??
        (await getExplorePosts(pageNum, PAGE_LIMIT, exploreSeedRef.current));
      const list: Post[] = Array.isArray(data?.posts) ? data.posts : [];

      setPosts((prev) => {
        const seen = new Set(replace ? [] : prev.map((p) => p._id));
        const next: Post[] = [];
        for (const item of list) {
          if (!seen.has(item._id)) {
            seen.add(item._id);
            next.push(item);
          }
        }
        if (replace) return next;
        return next.length > 0 ? [...prev, ...next] : prev;
      });
      const nextHasMore = Boolean(data?.hasMore) && list.length > 0;
      setHasMore(nextHasMore);
      hasMoreRef.current = nextHasMore;
      setPage(pageNum);
      pageRef.current = pageNum;
    } catch {
      setHasMore(false);
      hasMoreRef.current = false;
    } finally {
      isFetchingRef.current = false;
      setInitialLoading(false);
      initialLoadingRef.current = false;
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadPage(1, true);
  }, [loadPage]);

  const loadNextPage = useCallback(() => {
    if (
      isFetchingRef.current ||
      !hasMoreRef.current ||
      initialLoadingRef.current
    ) {
      return;
    }
    loadPage(pageRef.current + 1, false);
  }, [loadPage]);

  const { cols, gap, rowHeight } = useMemo(
    () => getGridMetrics(layoutSize.innerWidth, layoutSize.viewportW),
    [layoutSize.innerWidth, layoutSize.viewportW],
  );

  const rowCount = useMemo(
    () => Math.ceil(posts.length / cols),
    [posts.length, cols],
  );

  const {
    containerRef,
    startIndex: startRow,
    endIndex: endRow,
    offsetY,
    totalHeight,
  } = useVirtualizer({
    count: rowCount,
    estimatedItemHeight: rowHeight,
    fixedItemHeight: rowHeight,
    overscan: 2,
    scrollMode: "window",
    onNearEnd: loadNextPage,
    nearEndThreshold: 650,
    hasMore,
    loading: loadingMore,
    requireScrollAfterFetch: true,
  });

  const exactTotalHeight = Math.max(0, totalHeight - (rowCount > 0 ? gap : 0));

  const visibleStartIdx = startRow * cols;
  const visibleEndIdx =
    endRow >= startRow ? Math.min(posts.length, (endRow + 1) * cols) : 0;

  const visiblePosts = useMemo(
    () =>
      visibleEndIdx > visibleStartIdx
        ? posts.slice(visibleStartIdx, visibleEndIdx)
        : [],
    [posts, visibleStartIdx, visibleEndIdx],
  );

  const handleSelectTile = useCallback((idx: number) => {
    if (window.innerWidth <= 768) {
      window.history.pushState({ exploreFeed: true }, "");
      setFeedStartIndex(idx);
      return;
    }
    setSelectedIndex(idx);
  }, []);

  // Browser/gesture back closes the mobile feed instead of leaving Explore
  useEffect(() => {
    if (feedStartIndex === null) return;
    const onPopState = () => setFeedStartIndex(null);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [feedStartIndex]);

  const feedPosts = useMemo(
    () => (feedStartIndex === null ? [] : posts.slice(feedStartIndex)),
    [posts, feedStartIndex],
  );

  const handleFeedLike = useCallback((postId: string, isLike: boolean) => {
    setPosts((prev) =>
      prev.map((p) =>
        p._id === postId
          ? { ...p, isLike, totalLikes: Math.max((p.totalLikes || 0) + (isLike ? 1 : -1), 0) }
          : p,
      ),
    );
  }, []);

  const handleFeedDeleted = useCallback((postId: string) => {
    setPosts((prev) => prev.filter((p) => p._id !== postId));
  }, []);

  const activePost =
    selectedIndex !== null && posts[selectedIndex]
      ? posts[selectedIndex]
      : null;

  // Preload adjacent posts' thumbnails so < / > modal navigation is 100% instantaneous with zero flicker
  useEffect(() => {
    if (selectedIndex === null || typeof window === "undefined") return;
    const neighbors = [posts[selectedIndex - 1], posts[selectedIndex + 1]];
    for (const np of neighbors) {
      if (!np) continue;
      const items = getPostMediaItems(np);
      const first = items[0];
      const url =
        first?.type === "video" || np.type === "video"
          ? getVideoPosterUrl(first?.url || np.fileUrl, first?.posterUrl || np.posterUrl)
          : first?.url || np.fileUrl;
      if (url) {
        const img = new window.Image();
        img.src = url;
      }
    }
  }, [selectedIndex, posts]);

  return (
    <section
      className={styles.explorePage}
      aria-label="Khám phá tất cả bài viết"
    >
      {/* Mobile ImageLyfeSearch Bar integrated above Explore grid */}
      <div className={styles.mobileSearchWrap}>
        <div className={styles.mobileSearchPill}>
          <Search
            size={16}
            className="text-[var(--ig-secondary-text)] flex-shrink-0"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm"
            aria-label="Tìm kiếm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)] p-0.5"
              aria-label="Xóa tìm kiếm"
            >
              <X size={15} />
            </button>
          )}
        </div>
        {(searchFocused || searchQuery) && (
          <button
            type="button"
            className={styles.mobileSearchCancel}
            onClick={() => {
              setSearchQuery("");
              setSearchFocused(false);
            }}
          >
            Hủy
          </button>
        )}
      </div>

      {showingSearchResults && (
        <div className={styles.mobileSearchResults}>
          {searchLoading && searchUsers.length === 0 ? (
            <p className="text-ig-body text-[var(--ig-secondary-text)] text-center py-8">
              Đang tải danh sách...
            </p>
          ) : searchUsers.length > 0 ? (
            <>
              {searchUsers.map((u) => (
                <div
                  key={u._id}
                  className={styles.mobileSearchRow}
                  onClick={() =>
                    router.push(`/${encodeURIComponent(u.username)}`)
                  }
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-11 h-11 rounded-full overflow-hidden bg-[var(--ig-secondary-background)] flex-shrink-0">
                      {u.profilePicture ? (
                        <Image
                          src={u.profilePicture}
                          alt={u.username}
                          width={44}
                          height={44}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-ig-body font-semibold text-[var(--ig-primary-text)]">
                          {u.username.charAt(0).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-ig-body font-semibold text-[var(--ig-primary-text)] truncate leading-ig-body flex items-center gap-1">
                        <span className="truncate">{u.username}</span>
                        {u.checkMark && (
                          <svg
                            aria-label="Đã xác minh"
                            fill="#0095F6"
                            height="12"
                            role="img"
                            viewBox="0 0 40 40"
                            width="12"
                            className="flex-shrink-0"
                          >
                            <title>Đã xác minh</title>
                            <path
                              d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                              fillRule="evenodd"
                            />
                          </svg>
                        )}
                      </p>
                      <p className="text-ig-meta text-[var(--ig-secondary-text)] truncate leading-ig-meta">
                        {u.fullName || u.username}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      router.push(`/messages?id=${encodeURIComponent(u._id)}`);
                    }}
                    className="text-ig-meta font-semibold px-3 py-1.5 rounded-lg bg-[var(--ig-secondary-button-background)] text-[var(--ig-secondary-button-text)] flex-shrink-0"
                  >
                    Nhắn tin
                  </button>
                </div>
              ))}
              {searchLoadingMore && (
                <p className="text-ig-meta text-[var(--ig-secondary-text)] text-center py-3">
                  Đang tải thêm...
                </p>
              )}
            </>
          ) : (
            <p className="text-ig-body text-[var(--ig-secondary-text)] text-center py-8">
              Không tìm thấy tài khoản phù hợp
            </p>
          )}
        </div>
      )}

      <div
        ref={exploreInnerRef}
        className={styles.exploreInner}
        style={showingSearchResults ? { display: "none" } : undefined}
      >
        {initialLoading && posts.length === 0 ? (
          <div className={styles.grid}>
            {Array.from({ length: 16 }).map((_, i) => (
              <div key={i} className={`${styles.skeletonTile} ig-skeleton`} />
            ))}
          </div>
        ) : (
          <div
            ref={containerRef}
            style={{
              height: exactTotalHeight,
              position: "relative",
              width: "100%",
              overflowAnchor: "none",
            }}
          >
            <div
              className={styles.grid}
              style={{
                transform: `translate3d(0, ${offsetY}px, 0)`,
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                willChange: "transform",
              }}
            >
              {visiblePosts.map((post, i) => {
                const actualIndex = visibleStartIdx + i;
                return (
                  <ExploreTile
                    key={`${post._id}-${actualIndex}`}
                    post={post}
                    index={actualIndex}
                    onSelect={handleSelectTile}
                    formatCount={format}
                  />
                );
              })}
            </div>
          </div>
        )}

        {loadingMore && (
          <div className={`${styles.grid} mt-1`}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className={`${styles.skeletonTile} ig-skeleton`} />
            ))}
          </div>
        )}
      </div>

      {activePost && selectedIndex !== null && (
        <PostModal
          post={activePost}
          onClose={() => setSelectedIndex(null)}
          hasPrevPost={selectedIndex > 0}
          hasNextPost={selectedIndex < posts.length - 1}
          onPrevPost={() =>
            setSelectedIndex((idx) => (idx !== null && idx > 0 ? idx - 1 : idx))
          }
          onNextPost={() =>
            setSelectedIndex((idx) =>
              idx !== null && idx < posts.length - 1 ? idx + 1 : idx,
            )
          }
        />
      )}
      {feedStartIndex !== null && feedPosts.length > 0 && (
        <ExploreFeed
          posts={feedPosts}
          onClose={() => window.history.back()}
          onNearEnd={loadNextPage}
          onLike={handleFeedLike}
          onDeleted={handleFeedDeleted}
        />
      )}
    </section>
  );
}
