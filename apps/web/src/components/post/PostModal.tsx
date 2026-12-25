"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import styles from "./PostModal.module.scss";
import { ChevronLeft, X } from "lucide-react";
import { useTime } from "@/hooks/useTime";
import PostSetting from "./PostSettingModal";
import { deletePostById } from "@/services/PostService";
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
import AmbientGlow from "@/components/common/AmbientGlow";
import type { PostMediaItem } from "@/types/Home";
import {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "@/components/common/VideoPlayer";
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

export default function PostModal({
  post,
  onClose,
  initialVideoTime = 0,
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const previousUrl = useRef<string>("");
  const [replyTo, setReplyTo] = useState<ReplyData | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: 1366,
    h: 860,
  });

  const { format } = useCount();
  const { handleLikeRealtime, posts } = usePostContext();
  const dispatch = useAppDispatch();
  const storyGroups = useAppSelector((state) => state.story.stories);

  useEffect(() => {
    if (storyGroups.length === 0) {
      dispatch(fetchStoryHome());
    }
  }, [dispatch, storyGroups.length]);

  const currentPost = useMemo(
    () => posts.find((p) => p._id === post._id) || post,
    [posts, post],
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
  const [activeMediaItem, setActiveMediaItem] = useState<PostMediaItem | null>(
    mediaItems[0] || null,
  );
  const [activeMediaDims, setActiveMediaDims] = useState<{
    width: number;
    height: number;
  } | null>(() => {
    const firstUrl = mediaItems[0]?.url;
    return firstUrl ? postMediaDimsCache.get(firstUrl) || null : null;
  });
  const [activeVideoEl, setActiveVideoEl] = useState<HTMLVideoElement | null>(
    null,
  );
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
      setReplyTo(null);
      setShowMobileComments(false);
      postContainerRef.current?.scrollTo({ top: 0 });
    }
  }, [post._id, mediaItems]);

  useEffect(() => {
    return () => {
      if (mobileCommentTimerRef.current) {
        clearTimeout(mobileCommentTimerRef.current);
      }
    };
  }, []);

  const handleActiveIndexChange = useCallback(
    (_idx: number, item: PostMediaItem) => {
      setActiveMediaItem((prev) =>
        prev?.url === item.url && prev?.type === item.type ? prev : item,
      );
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

  // Capture base route ONCE when modal mounts, acquire video modal lock, and restore on unmount
  useEffect(() => {
    if (detail) return;
    acquireVideoModalLock();
    previousUrl.current = window.location.pathname + window.location.search;
    return () => {
      releaseVideoModalLock();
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
        onClose();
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
      try {
        await deletePostById(post._id);
        setShowSettings(false);
        if (onClose) onClose();

        const username = getSessionUsername();
        router.push(username ? `/${username}` : "/");
      } catch {
        setShowSettings(false);
        if (onClose) onClose();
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

  // Outer halo rendered in .ambientShell (outside the card's overflow: hidden) so media that
  // fills the whole media frame can still radiate glow beyond the modal card edges.
  const outerGlowSrc = activeMediaItem?.url || currentPost.fileUrl;
  const outerGlowNode =
    desktopGeometry && outerGlowSrc ? (
      <div
        className={styles.outerGlowAnchor}
        style={
          {
            width: `${desktopGeometry.mediaW}px`,
            height: `${desktopGeometry.modalH}px`,
            // Shift the anchor so it centers on the media column, not the whole card
            "--outer-glow-shift": `${Math.round(
              (desktopGeometry.totalW - desktopGeometry.mediaW) / 2,
            )}px`,
          } as React.CSSProperties
        }
        aria-hidden="true"
      >
        <AmbientGlow
          src={outerGlowSrc}
          type={activeGlowType}
          videoElement={showVideoAmbient ? activeVideoEl : null}
          variant="outerModal"
          active
        />
      </div>
    ) : null;

  const renderContent = () => {
    const mediaAspect =
      activeMediaDims && activeMediaDims.height > 0
        ? activeMediaDims.width / activeMediaDims.height
        : 1;
    const mobileAspect = Math.max(0.5625, Math.min(1.85, mediaAspect));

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
                  width={32}
                  height={32}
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
              onClick={onClose}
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
            style={
              activeMediaDims && desktopGeometry && mediaAspect < 0.85
                ? {
                    width: `min(100%, ${Math.round(desktopGeometry.modalH * mediaAspect)}px)`,
                    height: "100%",
                    borderRadius: "8px",
                    overflow: "hidden",
                  }
                : undefined
            }
          >
            <MediaCarousel
              items={mediaItems}
              alt={
                currentPost.caption || currentPost.author?.username || "Post"
              }
              objectFit={isMobileViewport ? "cover" : "contain"}
              rounded={!isMobileViewport}
              dotsPlacement="overlay"
              autoPlayVideo
              initialVideoTime={initialVideoTime}
              isModalPlayer
              showFullscreen
              videoRef={videoRef}
              onActiveIndexChange={handleActiveIndexChange}
              onActiveMediaDimensions={handleActiveMediaDimensions}
              onActiveVideoElement={setActiveVideoEl}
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
                  {format(currentPost.totalLikes)} người thích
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
              />
            )}
          </div>
        </div>
      </div>
    );
  };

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
                backgroundColor: "rgba(0, 0, 0, 0.84)",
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
        <div className={styles.ambientShell}>
          {outerGlowNode}
          {renderContent()}
        </div>
        {mobileCommentPortal}
        {showSettings && (
          <PostSetting
            onClose={() => setShowSettings(false)}
            onAction={handleSettingAction}
            profileId={post.author?.username}
          />
        )}
      </>
    );
  }

  return (
    <div
      className={styles.modalOverlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <button
        type="button"
        className={styles.closeButton}
        onClick={onClose}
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
        {outerGlowNode}
        <div
          className={styles.modalContent}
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
        <PostSetting
          onClose={() => setShowSettings(false)}
          onAction={handleSettingAction}
          profileId={post.author?.username}
        />
      )}
    </div>
  );
}
