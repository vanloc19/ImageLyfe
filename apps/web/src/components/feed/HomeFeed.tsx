"use client";

import { Post } from "@/types/Home";
import Image from "next/image";
import { useState, useRef, useEffect, useMemo, useCallback, memo } from "react";
import styles from "./HomeFeed.module.scss";
import InteractionButton from "./InteractionButton";
import CommentInput from "@/components/post/CommentInput";
import ProfileOwnerOnly from "@/components/profile/ProfileOwnerOnly";
import ShortenCaption from "@/components/common/ShortenCaption";
import Comment from "@/components/post/CommentList";
import { useTime } from "@/hooks/useTime";
import { useCount } from "@/hooks/useCount";
import { BiDotsHorizontalRounded } from "react-icons/bi";
import { useStory } from "@/contexts/StoryContext";
import StoryAvatar from "@/components/story/StoryAvatar";
import MediaCarousel, { getPostMediaItems } from "@/components/common/MediaCarousel";
import PostMusic from "@/components/post/PostMusic";
import AmbientGlow from "@/components/common/AmbientGlow";
import type { PostMediaItem } from "@/types/Home";
import { socketService } from "@/libs/SocketClient";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import VideoPlayer from "@/components/common/VideoPlayer";
import { getOptimizedImageUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStoryHome } from "@/store/story";
import { getAccessToken } from "@/utils/authSession";
import { getSessionFeedSeed } from "@/utils/fastCache";
import { prefetchProfileBundle } from "@/utils/profilePrefetch";
import {
  canPreloadNextVideo,
} from "@/utils/iosVideoPool";
import PostTaggedOverlay from "@/components/post/PostTaggedOverlay";

type AuthorType = Post["author"];

interface HomeUiProps {
  loading: boolean;
  posts: Post[];
  onVisiblePost?: (id: string) => void;
  onLikeRealtime: (postId: string, isLike: boolean) => void;
  onOpenPostModal?: (
    post: Post,
    videoTime?: number,
    slideIndex?: number,
    posterUrl?: string,
  ) => void;
}

// Unified ImageLyfe-style Skeleton Post
const SkeletonPost = memo(() => (
  <div
    data-home-skeleton="true"
    className={`${styles.postItemResponsiveBg} border-0 sm:border sm:border-[var(--ig-separator)] sm:rounded-md`}
  >
    {/* Header skeleton */}
    <div className="flex items-center gap-3 p-3 justify-between">
      <div className="w-[44px] h-[44px] sm:w-[40px] sm:h-[40px] ig-skeleton rounded-full flex-shrink-0" />
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="w-24 h-3.5 ig-skeleton rounded" />
          <div className="w-16 h-3 ig-skeleton rounded" />
        </div>
      </div>
      <div className="w-6 h-6 ig-skeleton rounded-full" />
    </div>

    {/* Media skeleton */}
    <div
      className={`${styles.mediaContainerResponsiveBg} relative w-full aspect-square`}
    >
      <div
        className="w-full h-full ig-skeleton"
        style={{ borderRadius: "8px" }}
      />
    </div>

    {/* Interaction buttons skeleton */}
    <div
      className={`flex items-center justify-between px-3 py-3 ${styles.InteractionButtonContainer}`}
    >
      <div className="flex items-center gap-4">
        <div className="w-6 h-6 ig-skeleton rounded" />
        <div className="w-6 h-6 ig-skeleton rounded" />
        <div className="w-6 h-6 ig-skeleton rounded" />
      </div>
      <div className="w-6 h-6 ig-skeleton rounded" />
    </div>

    {/* Likes skeleton */}
    <div className={`px-3 pb-2 ${styles.commentInput}`}>
      <div className="w-24 h-3.5 ig-skeleton rounded" />
    </div>

    {/* Caption skeleton */}
    <div className="px-3 pb-2">
      <div className="flex items-start gap-2">
        <div className="w-16 h-3.5 ig-skeleton rounded" />
        <div className="flex-1 space-y-1.5">
          <div className="w-full h-3.5 ig-skeleton rounded" />
          <div className="w-3/4 h-3.5 ig-skeleton rounded" />
        </div>
      </div>
    </div>

    {/* Comments link skeleton */}
    <div className={`px-3 pt-1 pb-2 ${styles.commentInput}`}>
      <div className="w-36 h-3 ig-skeleton rounded" />
    </div>

    {/* Comment input skeleton */}
    <div className={`px-3 pb-3 ${styles.commentInput}`}>
      <div className="w-full h-10 ig-skeleton rounded-md" />
    </div>
  </div>
));

SkeletonPost.displayName = "SkeletonPost";

// Persist measured video aspect ratios across virtualizer unmount/remount to prevent scroll-yank
const videoAspectCache = new Map<string, number>();
// Persist per-slide aspect ratios for multi-media carousels so mixed landscape/portrait posts keep a locked height
const postMediaRatiosCache = new Map<string, Record<number, number>>();

const PostItem = memo(
  ({
    post,
    hasStories,
    hasViewedStories,
    onOpenComments,
    onOpenPostSettings,
    onAvatarClick,
    onUserClick,
    visiblePosts,
    videoRefs,
    activeSlideRefs,
    postRefs,
    fromNow,
    format,
    handleLikeRealtime,
    isMobileView,
    shouldPreloadVideo,
    backgroundPaused,
    onOpenVideoReels,
  }: {
    post: Post;
    hasStories: boolean;
    hasViewedStories: boolean;
    onOpenComments: (post: Post, e: React.MouseEvent) => void;
    onOpenPostSettings: (post: Post, e: React.MouseEvent) => void;
    onAvatarClick: (author: AuthorType) => void;
    onUserClick: (username: string) => void;
    visiblePosts: string[];
    videoRefs: React.MutableRefObject<{
      [key: string]: HTMLVideoElement | null;
    }>;
    activeSlideRefs: React.MutableRefObject<{
      [key: string]: number;
    }>;
    postRefs: React.MutableRefObject<{ [key: string]: HTMLDivElement | null }>;
    fromNow: (date: string) => string;
    format: (num: number) => string;
    handleLikeRealtime: (postId: string, isLike: boolean) => void;
    isMobileView?: boolean;
    shouldPreloadVideo?: boolean;
    backgroundPaused?: boolean;
    onOpenVideoReels?: (
      post: Post,
      videoUrl: string,
      posterUrl?: string,
      currentTime?: number,
      originRect?: { top: number; left: number; width: number; height: number },
    ) => void;
  }) => {
    const isVisible = visiblePosts.includes(post._id);
    const mediaItems = useMemo(
      () =>
        getPostMediaItems({
          fileUrl: post.fileUrl,
          type: post.type,
          media: post.media,
        }),
      [post.fileUrl, post.type, post.media],
    );
    const isMultiMedia = mediaItems.length > 1;
    const mediaProbeKey = useMemo(
      () =>
        mediaItems
          .map((m) => `${m.type}:${m.posterUrl || ""}:${m.url}`)
          .join("|"),
      [mediaItems],
    );
    const [activeMedia, setActiveMedia] = useState<PostMediaItem | null>(
      mediaItems[0] || null,
    );
    const [activeVideoEl, setActiveVideoEl] = useState<HTMLVideoElement | null>(
      null,
    );
    const aspectCacheKey = post._id || post.fileUrl;
    const [videoAspect, setVideoAspect] = useState<number | null>(
      () => videoAspectCache.get(aspectCacheKey) ?? null,
    );
    const [mediaRatios, setMediaRatios] = useState<Record<number, number>>(
      () => ({ ...(postMediaRatiosCache.get(aspectCacheKey) || {}) }),
    );

    const recordSlideRatio = useCallback(
      (idx: number, width: number, height: number) => {
        if (width <= 0 || height <= 0) return;
        const ratio = width / height;
        const cached = postMediaRatiosCache.get(aspectCacheKey) || {};
        const prevRatio = cached[idx];
        if (prevRatio !== undefined && Math.abs(prevRatio - ratio) < 0.005) {
          return;
        }
        const next = { ...cached, [idx]: ratio };
        postMediaRatiosCache.set(aspectCacheKey, next);
        setMediaRatios((prev) => {
          const cur = prev[idx];
          if (cur !== undefined && Math.abs(cur - ratio) < 0.005) return prev;
          return { ...prev, [idx]: ratio };
        });
      },
      [aspectCacheKey],
    );

    useEffect(() => {
      setVideoAspect(videoAspectCache.get(aspectCacheKey) ?? null);
      setMediaRatios({ ...(postMediaRatiosCache.get(aspectCacheKey) || {}) });
      activeSlideRefs.current[post._id] = 0;
    }, [aspectCacheKey, activeSlideRefs, post._id]);

    const handleCarouselIndexChange = useCallback(
      (idx: number, item: PostMediaItem) => {
        activeSlideRefs.current[post._id] = idx;
        setActiveMedia((prev) =>
          prev?.url === item.url && prev?.type === item.type ? prev : item,
        );
      },
      [activeSlideRefs, post._id],
    );

    const handleCarouselVideoElement = useCallback(
      (el: HTMLVideoElement | null) => {
        setActiveVideoEl(el);
        videoRefs.current[post._id] = el;
      },
      [videoRefs, post._id],
    );

    // Probe all slides for multi-media posts so mixed landscape/portrait carousels reserve the tallest frame upfront
    useEffect(() => {
      if (!isMultiMedia || typeof window === "undefined") return;
      let cancelled = false;
      const probes: HTMLImageElement[] = [];
      mediaItems.forEach((item, idx) => {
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
          recordSlideRatio(idx, probe.naturalWidth, probe.naturalHeight);
          if (idx === 0) {
            const ratio = probe.naturalWidth / probe.naturalHeight;
            videoAspectCache.set(aspectCacheKey, ratio);
            setVideoAspect((prev) =>
              prev !== null && Math.abs(prev - ratio) < 0.005 ? prev : ratio,
            );
          }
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
    }, [isMultiMedia, mediaProbeKey, mediaItems, aspectCacheKey, recordSlideRatio]);

    // Probe single-media image or video poster dimensions immediately so Feed frames size naturally without forced parent cropping
    useEffect(() => {
      if (isMultiMedia || videoAspect !== null) return;
      const probeUrl =
        post.type === "video"
          ? getVideoPosterUrl(post.fileUrl, post.posterUrl)
          : getOptimizedImageUrl(mediaItems[0]?.url || post.fileUrl);
      if (!probeUrl || typeof window === "undefined") return;
      let cancelled = false;
      const probe = new window.Image();
      probe.onload = () => {
        if (cancelled) return;
        if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
          const ratio = probe.naturalWidth / probe.naturalHeight;
          videoAspectCache.set(aspectCacheKey, ratio);
          setVideoAspect((prev) =>
            prev !== null && Math.abs(prev - ratio) < 0.005 ? prev : ratio,
          );
        }
      };
      probe.src = probeUrl;
      return () => {
        cancelled = true;
      };
    }, [
      isMultiMedia,
      post.type,
      post.fileUrl,
      post.posterUrl,
      mediaItems,
      aspectCacheKey,
      videoAspect,
    ]);

    // Ensure natural aspect ratio is always captured and cached even if metadata loaded before event binding
    useEffect(() => {
      if (!activeVideoEl) return;
      const syncAspect = () => {
        if (activeVideoEl.videoWidth > 0 && activeVideoEl.videoHeight > 0) {
          const ratio = activeVideoEl.videoWidth / activeVideoEl.videoHeight;
          if (!isMultiMedia) {
            videoAspectCache.set(aspectCacheKey, ratio);
            setVideoAspect((prev) =>
              prev !== null && Math.abs(prev - ratio) < 0.005 ? prev : ratio,
            );
          }
        }
      };
      syncAspect();
      activeVideoEl.addEventListener("loadedmetadata", syncAspect);
      activeVideoEl.addEventListener("resize", syncAspect);
      return () => {
        activeVideoEl.removeEventListener("loadedmetadata", syncAspect);
        activeVideoEl.removeEventListener("resize", syncAspect);
      };
    }, [activeVideoEl, aspectCacheKey, isMultiMedia]);

    const glowSrc = activeMedia?.url || post.fileUrl;
    const glowType: "image" | "video" =
      activeMedia?.type || (post.type === "video" ? "video" : "image");

    // Natural aspect ratio using the exact same framing formula as Feed videos
    const naturalMediaAspect =
      videoAspect !== null ? Math.max(0.45, Math.min(2.4, videoAspect)) : null;

    const desktopDisplayAspect =
      naturalMediaAspect !== null
        ? naturalMediaAspect < 1
          ? Math.max(0.65, naturalMediaAspect)
          : naturalMediaAspect
        : 0.65;

    // Multi-media carousel: lock frame height to the tallest slide so switching between landscape and portrait never jumps.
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
    const clampedMinCarouselRatio =
      minCarouselRatio !== null
        ? Math.max(0.45, Math.min(2.4, minCarouselRatio))
        : null;
    // Clamp mobile carousel min aspect-ratio to match 100vw * 1.45 ceiling directly so WebKit never
    // computes slide height from an unclamped aspect-ratio while clipping the viewport with max-height.
    const MOBILE_CAROUSEL_MIN_ASPECT = 1 / 1.45;
    const carouselAspect = isMobileView
      ? clampedMinCarouselRatio !== null
        ? Math.max(MOBILE_CAROUSEL_MIN_ASPECT, clampedMinCarouselRatio)
        : naturalMediaAspect
          ? Math.max(MOBILE_CAROUSEL_MIN_ASPECT, naturalMediaAspect)
          : 1
      : clampedMinCarouselRatio !== null
        ? clampedMinCarouselRatio < 1
          ? Math.max(0.65, clampedMinCarouselRatio)
          : clampedMinCarouselRatio
        : desktopDisplayAspect;

    const buildVideoMatchFrameStyle = (): React.CSSProperties | undefined => {
      if (isMobileView) {
        if (!naturalMediaAspect) return undefined;
        return naturalMediaAspect < 1
          ? ({
              width: "100%",
              "--mobile-video-aspect": "0.5625",
            } as React.CSSProperties)
          : ({
              width: "100%",
              aspectRatio: String(naturalMediaAspect),
              "--mobile-video-aspect": String(naturalMediaAspect),
            } as React.CSSProperties);
      }
      return {
        width: `min(100%, calc(min(88svh, var(--home-video-max-h, 740px)) * ${desktopDisplayAspect}))`,
        aspectRatio: String(desktopDisplayAspect),
        ...(naturalMediaAspect !== null
          ? {
              "--mobile-video-aspect": String(naturalMediaAspect),
            }
          : {}),
      } as React.CSSProperties;
    };

    return (
      <div
        ref={(el) => {
          postRefs.current[post._id] = el;
        }}
        data-post-id={post._id}
        data-post-card
        className={`${styles.postItemResponsiveBg} relative border-0 sm:border sm:border-[var(--ig-separator)] sm:rounded-md`}
      >
        <div className="relative z-[1] flex items-center gap-2.5 sm:gap-3 px-3 py-2 sm:p-3 justify-between">
          {/* Avatar */}
          <div
            onClick={() =>
              hasStories
                ? onAvatarClick(post.author)
                : onUserClick(post.author.username)
            }
            // Fixed slot (photo + story ring) so headers line up with or without a story.
            className="cursor-pointer w-[44px] h-[44px] sm:w-[40px] sm:h-[40px] flex items-center justify-center flex-shrink-0"
          >
            {hasStories ? (
              <StoryAvatar
                author={post.author}
                hasStories={true}
                hasViewed={hasViewedStories}
                size="small"
                onClick={() => onAvatarClick(post.author)}
              />
            ) : (
              <div className="relative w-[36px] h-[36px] sm:w-[32px] sm:h-[32px] rounded-full overflow-hidden bg-[var(--ig-secondary-background)]">
                <Image
                  src={post.author.profilePicture}
                  alt={post.author.username}
                  width={36}
                  height={36}
                  className="rounded-full object-cover object-[50%_20%] w-[36px] h-[36px] sm:w-[32px] sm:h-[32px]"
                />
              </div>
            )}
          </div>

          {/* Username & time */}
          <div className="flex flex-1 flex-col text-[var(--ig-primary-text)] min-w-0">
            <div className={`flex items-center gap-2 font-semibold text-ig-body leading-ig-body text-[var(--ig-primary-text)] ${styles.headerUsername}`}>
              <span
                className="hover:underline cursor-pointer flex items-center gap-1.5"
                onPointerEnter={() =>
                  prefetchProfileBundle(post.author.username)
                }
                onTouchStart={() => prefetchProfileBundle(post.author.username)}
                onClick={(e) => {
                  e.stopPropagation();
                  onUserClick(post.author.username);
                }}
              >
                {post.author.username}

                {post.author.checkMark && (
                  <svg
                    aria-label="Đã xác minh"
                    fill="rgb(0, 149, 246)"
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
                )}
              </span>
            </div>

            <span className={`text-ig-meta leading-ig-meta text-[var(--ig-secondary-text)] flex items-center ${styles.headerTime}`}>
              {fromNow(post.createdAt)}
            </span>
            {post.music && <PostMusic music={post.music} paused={backgroundPaused} />}
          </div>

          <button
            type="button"
            onClick={(e) => onOpenPostSettings(post, e)}
            className={`p-1 text-[var(--ig-primary-text)] hover:bg-[var(--ig-hover-overlay)] rounded-full transition-colors ${styles.dotsButton}`}
            aria-label="Tùy chọn bài viết"
          >
            <BiDotsHorizontalRounded size={24} />
          </button>
        </div>

        <div
          className={`${styles.mediaContainerResponsiveBg} relative w-full select-none`}
          onContextMenu={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
        >
          {/* Cinema Ambient Mode real-color glow — Desktop VIDEO & IMAGE posts */}
          {!isMobileView && glowSrc && (
            <AmbientGlow
              src={glowSrc}
              type={glowType}
              videoElement={glowType === "video" ? activeVideoEl : null}
              variant="feed"
              active={isVisible}
            />
          )}

          {mediaItems.length > 1 ? (
            <div className="relative z-[1] w-full flex items-center justify-center bg-transparent">
              <div className="relative w-full bg-transparent">
                <div
                  className="w-full [&>div>div:first-child]:[aspect-ratio:var(--carousel-aspect)] [&>div>div:first-child]:[max-height:var(--carousel-max-h)]"
                  style={
                    {
                      "--carousel-aspect": String(carouselAspect),
                      "--carousel-max-h": isMobileView
                        ? "min(calc(100vw * 1.45), 620px)"
                        : "min(88svh, var(--home-video-max-h, 740px))",
                    } as React.CSSProperties
                  }
                >
                  <MediaCarousel
                    postId={post._id}
                    items={mediaItems}
                    alt={post.caption || post.author.username}
                    mediaRatios={mediaRatios}
                    isMobile={Boolean(isMobileView)}
                    objectFit={!isMobileView || hasMixedCarouselAspect ? "contain" : "cover"}
                    rounded
                    dotsPlacement="below"
                    showCounter={Boolean(isMobileView)}
                    autoPlayVideo={isVisible && !backgroundPaused}
                    forcePaused={Boolean(backgroundPaused)}
                    showProgressBar={!isMobileView}
                    onVideoClick={
                      isMobileView && onOpenVideoReels
                        ? (item, _idx, time, originRect) => {
                            onOpenVideoReels(
                              post,
                              item.url,
                              item.posterUrl || getVideoPosterUrl(item.url),
                              time,
                              originRect,
                            );
                          }
                        : undefined
                    }
                    onMediaDimensions={(idx, { width, height }) => {
                      recordSlideRatio(idx, width, height);
                    }}
                    onActiveIndexChange={handleCarouselIndexChange}
                    onActiveVideoElement={handleCarouselVideoElement}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="relative z-[1] w-full flex items-center justify-center bg-transparent">
              <div
                className={`relative rounded-ig-media overflow-hidden ${styles.homeVideoFrame} w-full bg-transparent`}
                style={buildVideoMatchFrameStyle()}
              >
                {post.type === "image" ? (
                  <Image
                    src={getOptimizedImageUrl(activeMedia?.url || post.fileUrl)}
                    alt={post.caption || post.author.username}
                    fill
                    unoptimized={
                      post.fileUrl.startsWith("data:") ||
                      post.fileUrl.startsWith("blob:")
                    }
                    className="object-cover"
                    style={{ borderRadius: "6px" }}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        const ratio = img.naturalWidth / img.naturalHeight;
                        videoAspectCache.set(aspectCacheKey, ratio);
                        setVideoAspect((prev) =>
                          prev !== null && Math.abs(prev - ratio) < 0.005
                            ? prev
                            : ratio,
                        );
                      }
                    }}
                  />
                ) : post.type === "video" ? (
                  <VideoPlayer
                    ref={(el) => {
                      videoRefs.current[post._id] = el;
                    }}
                    postId={post._id}
                    src={post.fileUrl}
                    posterUrl={post.posterUrl || getVideoPosterUrl(post.fileUrl)}
                    autoPlay={isVisible && !backgroundPaused}
                    routeEmbeddedAudio={isMobileView}
                    suspended={Boolean(backgroundPaused)}
                    forcePaused={Boolean(backgroundPaused)}
                    preload={!backgroundPaused && (isVisible || (shouldPreloadVideo && !canPreloadNextVideo())) ? "auto" : "none"}
                    loop
                    muted={backgroundPaused ? true : undefined}
                    playsInline
                    useSharedPool
                    showProgressBar={!isMobileView}
                    objectFit="cover"
                    onClick={
                      isMobileView && onOpenVideoReels
                        ? (e) => {
                            e.stopPropagation();
                            const video = videoRefs.current[post._id];
                            const time =
                              video && Number.isFinite(video.currentTime)
                                ? video.currentTime
                                : 0;
                            const rect = e.currentTarget.getBoundingClientRect();
                            if (video && !video.paused) video.pause();
                            onOpenVideoReels(
                              post,
                              post.fileUrl,
                              post.posterUrl || getVideoPosterUrl(post.fileUrl),
                              time,
                              {
                                top: rect.top,
                                left: rect.left,
                                width: rect.width,
                                height: rect.height,
                              },
                            );
                          }
                        : undefined
                    }
                    onVideoElement={setActiveVideoEl}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        const ratio = v.videoWidth / v.videoHeight;
                        videoAspectCache.set(aspectCacheKey, ratio);
                        setVideoAspect((prev) =>
                          prev !== null && Math.abs(prev - ratio) < 0.005
                            ? prev
                            : ratio,
                        );
                      }
                    }}
                  />
                ) : null}
              </div>
            </div>
          )}
          <PostTaggedOverlay
            taggedUsers={post.taggedUsers}
            onSelectUser={onUserClick}
          />
        </div>

        <div
          className={`relative z-[1] flex items-center justify-between px-3 py-3 ${styles.InteractionButtonContainer}`}
        >
          <InteractionButton
            post={post}
            style={{
              padding: "0",
              borderTop: "none",
            }}
            onClick={(
              e: React.MouseEvent<HTMLButtonElement | HTMLDivElement>,
            ) => onOpenComments(post, e)}
            TotalHeart={post.totalLikes}
            TotalComment={post.totalComments}
            isLiked={post.isLike}
            onLikeRealtime={handleLikeRealtime}
          />
        </div>

        <div
          className={`relative z-[1] px-3 pb-2 font-semibold text-[var(--ig-primary-text)] ${styles.commentInput}`}
        >
          {post.hideLikes ? (
            <ProfileOwnerOnly profileId={post.author.username} fallback={<>Lượt thích</>}>
              {format(post.totalLikes)} lượt thích
            </ProfileOwnerOnly>
          ) : (
            <>{format(post.totalLikes)} lượt thích</>
          )}
        </div>

        <div className={`relative z-[1] px-3 pb-2 text-[var(--ig-primary-text)] ${styles.captionRow}`}>
          <span
            onClick={(e) => {
              e.stopPropagation();
              onUserClick(post.author.username);
            }}
            className="font-semibold mr-2 text-[var(--ig-primary-text)] cursor-pointer hover:underline inline-flex items-center gap-1 align-middle"
          >
            {post.author.username}
            {post.author.checkMark && (
              <svg
                aria-label="Đã xác minh"
                fill="rgb(0, 149, 246)"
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
          </span>
          <ShortenCaption text={post.caption} maxLines={2} className="w-full" />
        </div>
        <button
          type="button"
          className={`px-3 pt-1 pb-2 text-ig-body text-[var(--ig-secondary-text)] cursor-pointer hover:underline ${styles.commentInput} ${styles.commentsLink}`}
          onClick={(e) => onOpenComments(post, e)}
        >
          {post.totalComments > 0
            ? `Xem tất cả ${format(post.totalComments)} bình luận`
            : "Thêm bình luận"}
        </button>

        <div className={styles.commentInput}>
          <CommentInput post={post} />
        </div>
      </div>
    );
  },
);

PostItem.displayName = "PostItem";

export default function HomeUi({
  loading,
  posts,
  onVisiblePost,
  onLikeRealtime,
  onOpenPostModal,
  isMobileView,
  onOpenMobileComment,
  onOpenPostSettings,
  onOpenVideoReels,
  backgroundPaused,
}: HomeUiProps & {
  isMobileView?: boolean;
  backgroundPaused?: boolean;
  onOpenMobileComment?: (
    post: Post,
    videoTime?: number,
    slideIndex?: number,
  ) => void;
  onOpenPostSettings?: (post: Post, e: React.MouseEvent) => void;
  onOpenVideoReels?: (
    post: Post,
    videoUrl: string,
    posterUrl?: string,
    currentTime?: number,
    originRect?: { top: number; left: number; width: number; height: number },
  ) => void;
}) {
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [showComments, setShowComments] = useState(false);
  const [commentsAnimationClass, setCommentsAnimationClass] = useState("");
  const [overlayAnimationClass, setOverlayAnimationClass] = useState("");
  const videoRefs = useRef<{ [key: string]: HTMLVideoElement | null }>({});
  const activeSlideRefs = useRef<{ [key: string]: number }>({});
  const postRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const [visiblePosts, setVisiblePosts] = useState<string[]>([]);
  const { fromNow } = useTime();
  const { format } = useCount();
  const handleUserClick = useHandleUserClick();
  const { openStory } = useStory();
  const dispatch = useAppDispatch();
  const storyGroups = useAppSelector((state) => state.story.stories);
  const storyLoading = useAppSelector((state) => state.story.loading);

  useEffect(() => {
    if (storyGroups.length === 0 && !storyLoading && getAccessToken()) {
      dispatch(
        fetchStoryHome({
          page: 1,
          limit: 10,
          seed: getSessionFeedSeed("story"),
        })
      );
    }
  }, [dispatch, storyGroups.length, storyLoading]);

  const storyLookup = useMemo(() => {
    const map = new Map<string, { allViewed: boolean }>();
    for (const group of storyGroups) {
      if (!group.stories || group.stories.length === 0) continue;
      const entry = { allViewed: Boolean(group.allViewed) };
      if (group.author?._id) map.set(`id:${group.author._id}`, entry);
      if (group.author?.username) map.set(`u:${group.author.username}`, entry);
    }
    return map;
  }, [storyGroups]);

  const handleAvatarClick = async (author: AuthorType) => {
    await openStory(
      author,
      0,
      storyGroups.map((g) => g.author)
    );
  };

  const postIdsKey = useMemo(() => posts.map((p) => p._id).join(","), [posts]);
  const visibilityRatioRef = useRef<Map<string, number>>(new Map());

  // Intersection Observer cho autoplay video — chọn duy nhất 1 bài dominant nhất trên viewport
  // để tránh 2 video tranh chấp sharedVideo trên mobile iOS
  useEffect(() => {
    const ratioMap = visibilityRatioRef.current;
    ratioMap.clear();

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const postId = entry.target.getAttribute("data-post-id");
          if (!postId) return;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            ratioMap.set(postId, entry.intersectionRatio);
          } else {
            ratioMap.delete(postId);
          }
        });

        let bestId: string | null = null;
        let bestRatio = 0;
        ratioMap.forEach((ratio, id) => {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestId = id;
          }
        });

        setVisiblePosts((prev) => {
          if (!bestId) return prev.length === 0 ? prev : [];
          if (prev.length === 1 && prev[0] === bestId) return prev;
          return [bestId];
        });
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );

    Object.keys(postRefs.current).forEach((postId) => {
      const postElement = postRefs.current[postId];
      if (postElement) {
        observer.observe(postElement);
      }
    });

    return () => {
      observer.disconnect();
    };
  }, [postIdsKey]);

  const visiblePostId = visiblePosts[0];
  useEffect(() => {
    if (visiblePostId) onVisiblePost?.(visiblePostId);
  }, [visiblePostId, onVisiblePost]);

  // Socket rooms cho realtime updates
  useEffect(() => {
    const ids = postIdsKey ? postIdsKey.split(",").filter(Boolean) : [];
    if (ids.length > 0) {
      ids.forEach((id) => {
        socketService.joinPostRoom(id);
      });

      return () => {
        ids.forEach((id) => {
          socketService.leavePostRoom(id);
        });
      };
    }
  }, [postIdsKey]);

  const handleOpenComments = (post: Post, e: React.MouseEvent) => {
    e.stopPropagation();
    const activeSlideIndex = activeSlideRefs.current[post._id] ?? 0;
    const activeVideo = videoRefs.current[post._id];
    const activeVideoTime =
      activeVideo && Number.isFinite(activeVideo.currentTime)
        ? activeVideo.currentTime
        : 0;

    if (!isMobileView && onOpenPostModal) {
      let framePoster: string | undefined;
      if (activeVideo && activeVideo.readyState >= 2 && activeVideo.videoWidth > 0) {
        try {
          const maxW = 480;
          const scale = Math.min(1, maxW / activeVideo.videoWidth);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(activeVideo.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(activeVideo.videoHeight * scale));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(activeVideo, 0, 0, canvas.width, canvas.height);
            framePoster = canvas.toDataURL("image/jpeg", 0.78);
          }
        } catch {
          // Ignore tainted-canvas errors; fall back to stored posterUrl
        }
      }
      onOpenPostModal(post, activeVideoTime, activeSlideIndex, framePoster);
      return;
    }

    if (isMobileView && onOpenMobileComment) {
      onOpenMobileComment(post, activeVideoTime, activeSlideIndex);
      return;
    }

    setSelectedPost(post);
    setShowComments(true);
    setOverlayAnimationClass("");
    setCommentsAnimationClass("");
    setTimeout(() => {
      setOverlayAnimationClass("fadeIn");
      setCommentsAnimationClass("slideIn");
    }, 10);
  };

  const handleCloseComments = () => {
    if (isMobileView) {
      setOverlayAnimationClass("fadeOut");
      setCommentsAnimationClass("slideOut");

      setTimeout(() => {
        setShowComments(false);
        setSelectedPost(null);
        setOverlayAnimationClass("");
        setCommentsAnimationClass("");
      }, 400);
    } else {
      setShowComments(false);
      setSelectedPost(null);
    }
  };

  const handleOverlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleCloseComments();
  };

  if (loading) {
    return (
      <div
        className={`${styles.homeContainerResponsiveBg} max-w-xl mx-auto space-y-8 font-sans`}
        style={{ color: "var(--ig-primary-text)" }}
      >
        {[...Array(3)].map((_, index) => (
          <SkeletonPost key={`skeleton-${index}`} />
        ))}
      </div>
    );
  }

  const activeVisibleIdx =
    visiblePosts.length > 0
      ? posts.findIndex((p) => visiblePosts.includes(p._id))
      : 0;
  const baseIdx = activeVisibleIdx >= 0 ? activeVisibleIdx : 0;

  return (
    <div
      className={`${styles.homeContainerResponsiveBg} max-w-xl mx-auto font-sans`}
      style={{ color: "#fff" }}
    >
      {posts.map((post, postIndex) => {
        const matchedStory =
          (post.author?._id
            ? storyLookup.get(`id:${post.author._id}`)
            : undefined) ||
          (post.author?.username
            ? storyLookup.get(`u:${post.author.username}`)
            : undefined);
        const authorHasStories = Boolean(post.hasStories || matchedStory);
        const authorHasViewed = matchedStory
          ? matchedStory.allViewed
          : Boolean(post.hasViewedStories);
        // Preserve local previews on devices that do not use the feed standby.
        const isMultiMedia = Array.isArray(post.media) && post.media.length > 1;
        const shouldPreloadVideo =
          postIndex === baseIdx ||
          (isMultiMedia && postIndex === baseIdx + 1);

        return (
          <div key={post._id} className="mb-0 md:mb-8">
            <PostItem
              post={post}
              hasStories={authorHasStories}
              hasViewedStories={authorHasViewed}
              onOpenComments={handleOpenComments}
              onOpenPostSettings={
                onOpenPostSettings
                  ? (p, e) => onOpenPostSettings(p, e)
                  : () => {}
              }
              onAvatarClick={handleAvatarClick}
              onUserClick={handleUserClick}
              visiblePosts={visiblePosts}
              videoRefs={videoRefs}
              activeSlideRefs={activeSlideRefs}
              postRefs={postRefs}
              fromNow={fromNow}
              format={format}
              handleLikeRealtime={onLikeRealtime}
              isMobileView={isMobileView}
              shouldPreloadVideo={shouldPreloadVideo}
              backgroundPaused={backgroundPaused}
              onOpenVideoReels={onOpenVideoReels}
            />
          </div>
        );
      })}

      {!isMobileView && showComments && selectedPost && (
        <>
          <div
            className={`${styles.mobileOverlay} ${styles[overlayAnimationClass]}`}
            onClick={handleOverlayClick}
          />
          <Comment
            post={selectedPost}
            onClose={handleCloseComments}
            animationClass={commentsAnimationClass}
          />
        </>
      )}
    </div>
  );
}
