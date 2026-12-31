import React, { useEffect, useState } from "react";
import Image from "next/image";
import { useStory } from "@/contexts/StoryContext";
import StoryRing from "./StoryRing";
import styles from "./StoryAvatar.module.scss";

interface AuthorType {
  _id: string;
  username: string;
  profilePicture?: string;
  checkMark?: boolean;
}

interface StoryAvatarProps {
  author: AuthorType;
  hasStories?: boolean;
  size?: "small" | "medium" | "large";
  showUsername?: boolean;
  className?: string;
  initialIndex?: number;
  hasViewed?: boolean;
  onClick?: () => void | Promise<void>;
  onPrefetch?: () => void;
  priority?: boolean;
  variant?: "default" | "messenger";
}

const StoryAvatar: React.FC<StoryAvatarProps> = ({
  author,
  hasStories = true,
  size = "medium",
  showUsername = false,
  className = "",
  initialIndex = 0,
  hasViewed,
  onClick,
  onPrefetch,
  priority = false,
  variant = "default",
}) => {
  const avatarSrc =
    typeof author?.profilePicture === "string" &&
    author.profilePicture.trim() &&
    author.profilePicture.trim() !== "/api/placeholder/60/60"
      ? author.profilePicture.trim()
      : null;

  const [imgLoaded, setImgLoaded] = useState(() => !avatarSrc);
  const [imgFailed, setImgFailed] = useState(() => !avatarSrc);

  useEffect(() => {
    setImgLoaded(!avatarSrc);
    setImgFailed(!avatarSrc);
  }, [avatarSrc]);

  const fallbackInitial = (author?.username || "?")
    .trim()
    .slice(0, 1)
    .toUpperCase() || "?";

  const { openStory, isAuthorViewed, prefetchStoryAuthors } = useStory();
  const isCurrentlyViewed = author?._id
    ? isAuthorViewed(author._id, hasViewed)
    : false;

  const sizeConfig = {
    small: {
      // Box = photo (36px mobile, 32px desktop) + 4px ring on each side.
      box: "w-[var(--story-avatar-box,44px)] h-[var(--story-avatar-box,44px)] sm:w-[var(--story-avatar-box,40px)] sm:h-[var(--story-avatar-box,40px)]",
      px: 36,
      ringSize: "small" as const,
      ringClass: "",
    },
    medium: {
      box: "w-[82px] h-[82px] sm:w-[4.125rem] sm:h-[4.125rem]",
      px: 84,
      ringSize: "medium" as const,
      ringClass: "",
    },
    large: {
      box: "w-20 h-20",
      px: 80,
      ringSize: "large" as const,
      ringClass: "",
    },
    messenger: {
      box: "w-full h-full",
      px: 56,
      ringSize: "small" as const,
      ringClass: hasStories
        ? `${styles.messengerRing} ${styles.messengerRingOutset}`
        : styles.messengerRing,
    },
  };

  const handleClick = async (e: React.MouseEvent) => {
    if (onClick) {
      e.stopPropagation();
      await onClick();
      return;
    }
    if (!hasStories || !author?._id) return;
    e.stopPropagation();
    await openStory(author, initialIndex);
  };

  const usedSize = variant === "messenger" ? "messenger" : size;
  const cfg = sizeConfig[usedSize];

  return (
    <div
      className={`flex flex-col items-center cursor-pointer touch-manipulation select-none ${className}`}
      onClick={handleClick}
      onPointerEnter={(e) => {
        if (onPrefetch) onPrefetch();
        else if (e.pointerType === "mouse" && hasStories && author?._id) {
          prefetchStoryAuthors([author], 1);
        }
      }}
      onTouchStart={onPrefetch}
      style={variant === "messenger" ? { width: "100%", height: "100%" } : undefined}
    >
      <div className={`relative flex items-center justify-center ${cfg.box}`}>
        <StoryRing
          hasStories={hasStories}
          isViewed={isCurrentlyViewed}
          size={cfg.ringSize}
          className={cfg.ringClass}
        >
          <div className="relative w-full h-full rounded-full overflow-hidden bg-[var(--ig-secondary-background)] flex items-center justify-center">
            {!imgLoaded && avatarSrc && !imgFailed && (
              <span
                data-avatar-skeleton="true"
                aria-hidden="true"
                className="ig-skeleton absolute inset-0 z-[2] rounded-full pointer-events-none"
              />
            )}
            {avatarSrc && !imgFailed ? (
              <Image
                ref={(img) => {
                  if (img && img.complete && img.naturalWidth > 0 && !imgLoaded) {
                    setImgLoaded(true);
                  }
                }}
                src={avatarSrc}
                alt={author.username || "Người dùng"}
                width={cfg.px}
                height={cfg.px}
                onLoad={() => setImgLoaded(true)}
                onError={() => {
                  setImgFailed(true);
                  setImgLoaded(true);
                }}
                className="w-full h-full object-cover object-[50%_20%] rounded-full"
                priority={priority}
                loading={priority ? undefined : "lazy"}
              />
            ) : (
              <span
                data-avatar-fallback="true"
                className="w-full h-full flex items-center justify-center rounded-full bg-[var(--ig-secondary-background)] text-[var(--ig-primary-text)] font-semibold select-none"
                style={{ fontSize: Math.max(12, Math.round(cfg.px * 0.36)) }}
                aria-hidden="true"
              >
                {fallbackInitial}
              </span>
            )}
          </div>
        </StoryRing>
      </div>

      {showUsername && variant !== "messenger" && (
        <div className="flex items-center justify-center space-x-1 max-w-[86px] sm:max-w-[4.25rem] w-full mt-1.5 sm:mt-1">
          <span className="text-[var(--ig-primary-text)] text-[12px] leading-[15px] tracking-[-0.005em] sm:text-ig-meta sm:leading-[0.9375rem] truncate text-center">
            {author.username || "Người dùng"}
          </span>
          {author.checkMark && (
            <svg
              aria-label="Đã xác minh"
              fill="rgb(0, 149, 246)"
              height="12"
              role="img"
              viewBox="0 0 40 40"
              width="12"
              className="w-[0.75rem] h-[0.75rem] flex-shrink-0"
            >
              <title>Đã xác minh</title>
              <path
                d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                fillRule="evenodd"
              />
            </svg>
          )}
        </div>
      )}
    </div>
  );
};

export default StoryAvatar;
