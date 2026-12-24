import { useState, useEffect } from "react";
import styles from "@/components/story/StoryRing.module.scss";

interface StoryRingProfileProps {
  hasStories: boolean;
  isViewed?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export default function StoryRingProfile({
  hasStories,
  isViewed = false,
  children,
  onClick,
  className = "",
}: StoryRingProfileProps) {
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
      className={`${styles.ringOuter} ${styles.sizeProfile} ${
        internalViewed ? styles.ringViewed : styles.ringGradient
      } ${className}`}
      onClick={handleClick}
    >
      <div className={styles.ringGap}>{children}</div>
    </div>
  );
}
