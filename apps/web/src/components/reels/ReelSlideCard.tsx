"use client";

import React, { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import storyStyles from "@/components/story/StoryModal.module.scss";
import Image from "next/image";
import VideoPlayer from "@/components/common/VideoPlayer";
import MediaCarousel, { getPostMediaItems } from "@/components/common/MediaCarousel";
import AmbientGlow from "@/components/common/AmbientGlow";
import { hasClientAuthSession } from "@/utils/authSession";
import { prefetchProfileBundle } from "@/utils/profilePrefetch";
import { subscribeMediaGestureUnlock } from "@/utils/iosVideoPool";
import {
  isActiveCallMediaLocked,
  subscribeActiveCallMediaLock,
} from "@/utils/callMediaLock";
import {
  IgBookmarkIcon,
  IgCommentIcon,
  IgHeartIcon,
  IgMoreIcon,
  IgMusicNoteIcon,
  IgRepostIcon,
  IgShareIcon,
  IgVerifiedIcon,
} from "./ReelsIcons";
import { getVideoPosterUrl } from "@/utils/mediaUrl";
import { formatReelCount, getReelVideoMedia } from "./ReelHelpers";
import type { ReelPost } from "./ReelTypes";
import { useLandscapeMedia } from "@/hooks/useLandscapeMedia";
import styles from "./ReelsView.module.scss";

export interface ReelSlideCardProps {
  reel: ReelPost;
  isActive: boolean;
  preloadVideo?: boolean;
  preloadNext?: boolean;
  pausedByOverlay?: boolean;
  isScrolling?: boolean;
  silentPreview?: boolean;
  previewAudioAllowed?: boolean;
  isMobile: boolean;
  useSharedPool?: boolean;
  sharedAudioRef?: React.RefObject<HTMLAudioElement | null>;
  initialTime?: number;
  /** Show every media item of a mixed post (Explore viewer). */
  showAllMedia?: boolean;
  isOwnPost: boolean;
  isSaved: boolean;
  isReposted: boolean;
  isFollowing: boolean;
  followPending: boolean;
  onLike: (reel: ReelPost) => void;
  onOpenComments: (reel: ReelPost) => void;
  onRepost: (reel: ReelPost) => void;
  onShare: (reel: ReelPost) => void;
  onSave: (reel: ReelPost) => void;
  onOpenMore: (reel: ReelPost) => void;
  onFollow: (reel: ReelPost) => void;
  onAuthorClick: (username: string) => void;
}

export const ReelSlideCard = memo(function ReelSlideCard({
  reel,
  isActive,
  preloadVideo = false,
  preloadNext = false,
  pausedByOverlay = false,
  isScrolling = false,
  silentPreview = false,
  previewAudioAllowed = false,
  isMobile,
  useSharedPool = true,
  sharedAudioRef,
  initialTime = 0,
  showAllMedia = false,
  isOwnPost,
  isSaved,
  isReposted,
  isFollowing,
  followPending,
  onLike,
  onOpenComments,
  onRepost,
  onShare,
  onSave,
  onOpenMore,
  onFollow,
  onAuthorClick,
}: ReelSlideCardProps) {
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);

  const videoMedia = getReelVideoMedia(reel);
  const mediaItems = getPostMediaItems(reel);
  const useCarousel =
    (showAllMedia && mediaItems.length > 1) || !(videoMedia || reel.type === "video");
  const [mediaRatios, setMediaRatios] = useState<Record<number, number>>({});
  const videoUrl = videoMedia?.url || reel.fileUrl;
  const posterUrl = getVideoPosterUrl(videoUrl, videoMedia?.posterUrl || reel.posterUrl);
  // Width/height of the video. The poster answers first; the video's own metadata wins.
  const [videoRatio, setVideoRatio] = useState(0);
  const nearViewport = isActive || preloadNext || preloadVideo;
  useEffect(() => {
    if (useCarousel || !nearViewport || !posterUrl) return;
    const probe = new window.Image();
    probe.onload = () => {
      if (probe.naturalHeight > 0) {
        setVideoRatio((prev) => prev || probe.naturalWidth / probe.naturalHeight);
      }
    };
    probe.src = posterUrl;
    return () => {
      probe.onload = null;
    };
  }, [useCarousel, nearViewport, posterUrl]);
  // Only near-9:16 video fills the card; anything wider is shown whole with edge glows.
  const isWideVideo = !useCarousel && videoRatio > 0.65;
  const caption = (reel.caption || "").trim();
  const hasLongCaption = caption.length > 72 || caption.includes("\n");
  const avatarSrc = reel.author?.profilePicture || "";
  const username = reel.author?.username || "imagelyfe";
  const fallbackTrack = reel.fallbackAudio?.url ? reel.fallbackAudio : null;

  const ownsPlayback = isActive || silentPreview;
  const ownsAudio = (isActive && !isScrolling) || previewAudioAllowed;
  const runTrack = (isActive && !isScrolling) || silentPreview;

  // Use the same confirmed destination for native and separate audio. Layout
  // cleanup silences the old track before the next card can start its own.
  useLayoutEffect(() => {
    const audio = sharedAudioRef?.current ?? fallbackAudioRef.current;
    if (!audio || !fallbackTrack || (sharedAudioRef && !ownsPlayback)) return;
    if (sharedAudioRef) {
      audio.dataset.reelAudioOwner = reel._id;
      if (audio.getAttribute("src") !== fallbackTrack.url) {
        audio.pause();
        audio.src = fallbackTrack.url;
        audio.load();
      }
    }
    audio.muted = isVideoMuted || (!sharedAudioRef && !ownsAudio);
    return () => {
      if (sharedAudioRef && audio.dataset.reelAudioOwner === reel._id) {
        // Pause is sufficient; cycling mute on a retained source can stick natively.
        audio.pause();
        delete audio.dataset.reelAudioOwner;
      }
    };
  }, [fallbackTrack, isVideoMuted, ownsAudio, ownsPlayback, reel._id, sharedAudioRef]);

  useLayoutEffect(() => {
    const audio = sharedAudioRef?.current ?? fallbackAudioRef.current;
    if (!audio || !fallbackTrack || (sharedAudioRef && audio.dataset.reelAudioOwner !== reel._id)) return;
    audio.volume = 0.72;

    if (
      runTrack &&
      !pausedByOverlay &&
      isVideoPlaying &&
      !isVideoMuted &&
      !isActiveCallMediaLocked()
    ) {
      let cancelled = false;
      let retryBound = false;
      let unsubscribeRetry = () => {};
      const cleanupRetry = () => {
        unsubscribeRetry();
        retryBound = false;
      };
      const retryPlay = () => {
        if (cancelled || !audio.paused || isActiveCallMediaLocked()) return;
        if (sharedAudioRef && audio.dataset.reelAudioOwner !== reel._id) return;
        audio
          .play()
          .then(() => {
            cleanupRetry();
          })
          .catch(() => {});
      };
      audio.play().catch(() => {
        // Effect may have cleaned up while play() was pending; never re-arm on a stale card.
        if (cancelled || retryBound) return;
        retryBound = true;
        unsubscribeRetry = subscribeMediaGestureUnlock(retryPlay);
      });
      const unsubCallLock = subscribeActiveCallMediaLock((locked) => {
        if (locked && !audio.paused) audio.pause();
      });
      return () => {
        cancelled = true;
        if (!sharedAudioRef || audio.dataset.reelAudioOwner === reel._id) {
          if (!audio.paused) audio.pause();
        }
        unsubCallLock();
        cleanupRetry();
      };
    } else {
      audio.pause();
      if (!ownsPlayback) {
        try {
          audio.currentTime = 0;
        } catch {
          // Ignore seek errors before metadata loads
        }
      }
    }
  }, [fallbackTrack, ownsPlayback, runTrack, pausedByOverlay, isVideoPlaying, isVideoMuted, reel._id, sharedAudioRef]);

  const handleDoubleClick = () => {
    if (!hasClientAuthSession()) {
      onLike(reel);
      return;
    }
    setShowHeartBurst(false);
    requestAnimationFrame(() => setShowHeartBurst(true));
    if (!reel.isLike) {
      onLike(reel);
    }
  };

  const renderAuthorAndCaption = (variant: "desktop" | "mobile") => (
    <>
      <div className={styles.authorRow}>
        <button
          type="button"
          className={styles.avatarBtn}
          onPointerEnter={() => prefetchProfileBundle(username)}
          onTouchStart={() => prefetchProfileBundle(username)}
          onClick={() => onAuthorClick(username)}
          aria-label={`Xem trang cá nhân ${username}`}
        >
          {avatarSrc ? (
            <Image
              src={avatarSrc}
              alt={username}
              width={36}
              height={36}
              unoptimized={
                avatarSrc.startsWith("data:") || avatarSrc.startsWith("blob:")
              }
              className={styles.avatarImg}
            />
          ) : null}
        </button>

        <button
          type="button"
          className={styles.usernameBtn}
          onPointerEnter={() => prefetchProfileBundle(username)}
          onTouchStart={() => prefetchProfileBundle(username)}
          onClick={() => onAuthorClick(username)}
        >
          <span>{username}</span>
          {reel.author?.checkMark && <IgVerifiedIcon size={14} />}
        </button>

        {!isOwnPost && (
          <button
            type="button"
            disabled={followPending}
            className={
              variant === "mobile"
                ? styles.mobileFollowPill
                : `${styles.followTextBtn} ${isFollowing ? styles.followingTextBtn : ""}`
            }
            onClick={() => onFollow(reel)}
          >
            {isFollowing ? "Đang theo dõi" : "Theo dõi"}
          </button>
        )}
      </div>

      {caption && (
        <div className={styles.captionWrap}>
          <div
            className={
              !captionExpanded && hasLongCaption
                ? styles.captionClamped
                : undefined
            }
          >
            {caption}
          </div>
          {hasLongCaption && (
            <button
              type="button"
              className={styles.captionToggleBtn}
              onClick={() => setCaptionExpanded((prev) => !prev)}
            >
              {captionExpanded ? "Ẩn bớt" : "Xem thêm"}
            </button>
          )}
        </div>
      )}

      <div className={styles.audioRow}>
        <IgMusicNoteIcon size={12} />
        <span>
          {fallbackTrack
            ? `${fallbackTrack.title} · ${fallbackTrack.author}`
            : `Âm thanh gốc · ${username}`}
        </span>
      </div>
    </>
  );

  const videoInnerRef = useRef<HTMLDivElement>(null);
  useLandscapeMedia(videoInnerRef, useCarousel ? "" : videoUrl, useCarousel ? undefined : posterUrl);

  // Revoke local playback on ownership loss, not when a preview becomes active.
  useLayoutEffect(() => {
    if (useSharedPool) return;
    const video = videoEl;
    if (!video) return;
    const stopVideo = () => {
      try {
        if (!video.paused) video.pause();
        video.muted = true;
      } catch {
        // Ignore detached media errors
      }
    };
    if (!ownsPlayback) stopVideo();
    return stopVideo;
  }, [useSharedPool, ownsPlayback, videoEl]);

  return (
    <div className={styles.reelStage} data-reel-id={reel._id}>
      <div className={styles.desktopMetaCol}>
        {renderAuthorAndCaption("desktop")}
      </div>

      <div className={styles.videoCard}>
        {!isMobile && (
          <AmbientGlow
            src={videoUrl}
            type="video"
            videoElement={videoEl}
            variant="reels"
            active={isActive}
          />
        )}
        <div className={styles.videoFrame} onDoubleClick={handleDoubleClick}>
          <div
            ref={videoInnerRef}
            className={`${styles.videoInner} ${isWideVideo ? styles.videoInnerContain : ""}`}
          >
            {!useCarousel ? (
              <VideoPlayer
                src={videoUrl}
                posterUrl={posterUrl}
                initialTime={initialTime}
                autoPlay={ownsPlayback}
                routeEmbeddedAudio={isMobile && !fallbackTrack}
                suspended={false}
                silentPreview={silentPreview && !previewAudioAllowed}
                forcePaused={pausedByOverlay || (isScrolling && !silentPreview)}
                preload={isActive || (preloadNext && !useSharedPool) ? "auto" : "none"}
                preloadPreview={preloadVideo}
                loop
                muted={!useSharedPool && !ownsPlayback ? true : undefined}
                playsInline
                useSharedPool={useSharedPool}
                isModalPlayer={!useSharedPool}
                objectFit="cover"
                showProgressBar={false}
                onLoadedMetadata={(e) => {
                  const { videoWidth, videoHeight } = e.currentTarget;
                  if (videoWidth > 0 && videoHeight > 0) setVideoRatio(videoWidth / videoHeight);
                }}
                containerStyle={
                  isMobile
                    ? {
                        width: "100%",
                        height: "100%",
                        minHeight: "100%",
                        borderRadius: 0,
                      }
                    : undefined
                }
                style={
                  isMobile
                    ? {
                        width: "100%",
                        height: "100%",
                        minHeight: "100%",
                        objectFit: "cover",
                        borderRadius: 0,
                      }
                    : undefined
                }
                onVideoElement={isMobile && useSharedPool ? undefined : setVideoEl}
                onPlay={fallbackTrack ? () => setIsVideoPlaying(true) : undefined}
                onPause={fallbackTrack ? () => setIsVideoPlaying(false) : undefined}
                onMuteChange={fallbackTrack ? setIsVideoMuted : undefined}
              />
            ) : (
              <div className={styles.viewerCarousel}>
                <MediaCarousel
                  postId={reel._id}
                  items={mediaItems}
                  alt={caption || username}
                  mediaRatios={mediaRatios}
                  isMobile={isMobile}
                  objectFit="contain"
                  showCounter
                  autoPlayVideo={isActive && !isScrolling}
                  forcePaused={pausedByOverlay || !isActive || isScrolling}
                  showProgressBar={false}
                  onMediaDimensions={(index, { width, height }) => {
                    if (width <= 0 || height <= 0) return;
                    const ratio = width / height;
                    setMediaRatios((prev) =>
                      prev[index] === ratio ? prev : { ...prev, [index]: ratio },
                    );
                  }}
                />
              </div>
            )}
            {isWideVideo && posterUrl && (
              <div
                aria-hidden="true"
                className={`${storyStyles.innerAmbientStage} ${styles.wideGlow}`}
                style={{ aspectRatio: String(videoRatio) }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img data-glow src={posterUrl} alt="" draggable={false} className={storyStyles.innerAmbientTop} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img data-glow src={posterUrl} alt="" draggable={false} className={storyStyles.innerAmbientBottom} />
              </div>
            )}
            {fallbackTrack && !sharedAudioRef && (
              <audio
                ref={fallbackAudioRef}
                src={fallbackTrack.url}
                loop
                preload={ownsPlayback || preloadNext ? "auto" : "none"}
                aria-hidden="true"
              />
            )}
          </div>

          {showHeartBurst && (
            <div
              className={styles.doubleTapHeart}
              onAnimationEnd={() => setShowHeartBurst(false)}
            >
              <IgHeartIcon filled size={86} />
            </div>
          )}

          <div className={styles.mobileMetaOverlay}>
            {renderAuthorAndCaption("mobile")}
          </div>
        </div>
      </div>

      <div className={styles.actionRail} aria-label="Tương tác thước phim">
        <button
          type="button"
          className={styles.actionBtn}
          onClick={() => onLike(reel)}
          aria-label={reel.isLike ? "Bỏ thích" : "Thích"}
          aria-pressed={Boolean(reel.isLike)}
        >
          <IgHeartIcon filled={Boolean(reel.isLike)} size={24} />
          <span className={styles.actionCount}>
            {reel.totalLikes > 0
              ? formatReelCount(reel.totalLikes)
              : "Lượt thích"}
          </span>
        </button>

        <button
          type="button"
          className={styles.actionBtn}
          onClick={() => onOpenComments(reel)}
          aria-label="Bình luận"
        >
          <IgCommentIcon size={24} />
          <span className={styles.actionCount}>
            {formatReelCount(reel.totalComments || 0)}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.actionBtn} ${styles.desktopOnlyAction}`}
          onClick={() => onRepost(reel)}
          aria-label={isReposted ? "Hủy đăng lại" : "Đăng lại"}
          aria-pressed={isReposted}
        >
          <IgRepostIcon active={isReposted} size={24} />
          <span className={styles.actionCount}>{isReposted ? 1 : 0}</span>
        </button>

        <button
          type="button"
          className={`${styles.actionBtn} ${styles.desktopOnlyAction}`}
          onClick={() => onShare(reel)}
          aria-label="Chia sẻ"
        >
          <IgShareIcon size={24} />
        </button>

        <button
          type="button"
          className={styles.actionBtn}
          onClick={() => onSave(reel)}
          aria-label={isSaved ? "Bỏ lưu" : "Lưu"}
          aria-pressed={isSaved}
        >
          <IgBookmarkIcon filled={isSaved} size={24} />
        </button>

        <button
          type="button"
          className={styles.actionBtn}
          onClick={() => onOpenMore(reel)}
          aria-label="Tùy chọn khác"
        >
          <IgMoreIcon size={24} />
        </button>

        <button
          type="button"
          className={styles.audioSquareBtn}
          onClick={() => onAuthorClick(username)}
          aria-label={`Âm thanh gốc của ${username}`}
        >
          {avatarSrc ? (
            <Image
              src={avatarSrc}
              alt={username}
              width={28}
              height={28}
              unoptimized={
                avatarSrc.startsWith("data:") || avatarSrc.startsWith("blob:")
              }
            />
          ) : null}
        </button>
      </div>
    </div>
  );
});
