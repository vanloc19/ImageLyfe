"use client";

import React, { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import VideoPlayer from "@/components/common/VideoPlayer";
import AmbientGlow from "@/components/common/AmbientGlow";
import { hasClientAuthSession } from "@/utils/authSession";
import { prefetchProfileBundle } from "@/utils/profilePrefetch";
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
import { formatReelCount, getReelVideoUrl } from "./ReelHelpers";
import type { ReelPost } from "./ReelTypes";
import styles from "./ReelsView.module.scss";

export interface ReelSlideCardProps {
  reel: ReelPost;
  isActive: boolean;
  preloadVideo?: boolean;
  pausedByOverlay?: boolean;
  isScrolling?: boolean;
  isMobile: boolean;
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
  pausedByOverlay = false,
  isScrolling = false,
  isMobile,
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

  const videoUrl = getReelVideoUrl(reel);
  const caption = (reel.caption || "").trim();
  const hasLongCaption = caption.length > 72 || caption.includes("\n");
  const avatarSrc = reel.author?.profilePicture || "";
  const username = reel.author?.username || "imagelyfe";
  const fallbackTrack = reel.fallbackAudio?.url ? reel.fallbackAudio : null;

  // Pause fallback audio synchronously before the next active Reel's shared <video> calls play(),
  // avoiding iOS WebKit's "another audible media element is already playing" autoplay denial.
  useLayoutEffect(() => {
    const audio = fallbackAudioRef.current;
    return () => {
      if (audio && !audio.paused) audio.pause();
    };
  }, [isActive, isScrolling]);

  // Lightweight synced fallback audio ONLY for silent stock videos without native audio
  useEffect(() => {
    const audio = fallbackAudioRef.current;
    if (!audio || !fallbackTrack) return;

    audio.muted = isVideoMuted;
    audio.volume = 0.72;

    if (
      isActive &&
      !isScrolling &&
      !pausedByOverlay &&
      isVideoPlaying &&
      !isVideoMuted &&
      !isActiveCallMediaLocked()
    ) {
      let cancelled = false;
      let retryBound = false;
      const cleanupRetry = () => {
        if (!retryBound) return;
        window.removeEventListener("touchend", retryPlay, true);
        window.removeEventListener("click", retryPlay, true);
        retryBound = false;
      };
      const retryPlay = () => {
        if (cancelled || !audio.paused || isActiveCallMediaLocked()) return;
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
        window.addEventListener("touchend", retryPlay, {
          capture: true,
          passive: true,
        });
        window.addEventListener("click", retryPlay, {
          capture: true,
          passive: true,
        });
      });
      const unsubCallLock = subscribeActiveCallMediaLock((locked) => {
        if (locked && !audio.paused) audio.pause();
      });
      return () => {
        cancelled = true;
        unsubCallLock();
        cleanupRetry();
      };
    } else {
      audio.pause();
      if (!isActive) {
        try {
          audio.currentTime = 0;
        } catch {
          // Ignore seek errors before metadata loads
        }
      }
    }
  }, [fallbackTrack, isActive, isScrolling, pausedByOverlay, isVideoPlaying, isVideoMuted]);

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
              width={32}
              height={32}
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
          <div className={styles.videoInner}>
            <VideoPlayer
              src={videoUrl}
              posterUrl={reel.posterUrl}
              autoPlay={isActive}
              // Keep the current Reel playing through the swipe, like TikTok.
              // Pausing on scroll-start froze/tore the outgoing frame before
              // the incoming slide had presented its first frame.
              suspended={false}
              preload={isActive || preloadVideo ? "auto" : "none"}
              loop
              playsInline
              useSharedPool
              objectFit="cover"
              showProgressBar={false}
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
              onVideoElement={isMobile ? undefined : setVideoEl}
              onPlay={fallbackTrack ? () => setIsVideoPlaying(true) : undefined}
              onPause={fallbackTrack ? () => setIsVideoPlaying(false) : undefined}
              onMuteChange={fallbackTrack ? setIsVideoMuted : undefined}
            />
            {fallbackTrack && (
              <audio
                ref={fallbackAudioRef}
                src={fallbackTrack.url}
                loop
                preload={isActive ? "auto" : "none"}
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
