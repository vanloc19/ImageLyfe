import { useState, useEffect } from "react";
import styles from "./StoryRing.module.scss";

interface StoryRingProps {
  hasStories: boolean;
  isViewed?: boolean;
  size?: "small" | "medium" | "large";
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

const SIZE_CLASS_MAP = {
  small: styles.sizeSmall,
  medium: styles.sizeMedium,
  large: styles.sizeLarge,
} as const;

export default function StoryRing({
  hasStories,
  isViewed = false,
  size = "medium",
  children,
  onClick,
  className = "",
}: StoryRingProps) {
  const [internalViewed, setInternalViewed] = useState(isViewed);

  useEffect(() => {
    setInternalViewed(isViewed);
  }, [isViewed]);

  const handleClick = () => {
    if (hasStories && !internalViewed) {
      setInternalViewed(true);
    }
    onClick?.();
  };

  if (!hasStories) {
    return (
      <div
        className={`relative flex items-center justify-center rounded-full w-full h-full ${className}`}
        onClick={handleClick}
      >
        {children}
      </div>
    );
  }

  return (
    <div
      className={`${styles.ringOuter} ${SIZE_CLASS_MAP[size]} ${
        internalViewed ? styles.ringViewed : styles.ringGradient
      } ${className}`}
      onClick={handleClick}
    >
      <div className={styles.ringGap}>{children}</div>
    </div>
  );
}
