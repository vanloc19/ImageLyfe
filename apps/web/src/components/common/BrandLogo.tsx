import React from "react";
import styles from "./BrandLogo.module.scss";

export interface ImagelyfeLogoProps {
  variant?: "full" | "icon" | "boxed-icon" | "wordmark";
  iconSize?: number;
  fontSize?: string | number;
  gap?: number;
  boxSize?: number;
  forceTheme?: "light" | "dark";
  className?: string;
}

export function ImagelyfeFlowerSvg({
  size = 36,
  forceTheme,
  className = "",
}: {
  size?: number;
  forceTheme?: "light" | "dark";
  className?: string;
}) {
  const opacityStyle =
    forceTheme === "light"
      ? 0.82
      : forceTheme === "dark"
      ? 0.92
      : "var(--imagelyfe-petal-opacity, 0.92)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`${styles.flowerSvg} ${className}`.trim()}
    >
      <g style={{ opacity: opacityStyle }}>
        <ellipse cx="32" cy="19" rx="8" ry="14" fill="#00C2A8" />
        <ellipse
          cx="32"
          cy="19"
          rx="8"
          ry="14"
          fill="#22A3E0"
          transform="rotate(60 32 32)"
        />
        <ellipse
          cx="32"
          cy="19"
          rx="8"
          ry="14"
          fill="#3B82F6"
          transform="rotate(120 32 32)"
        />
        <ellipse
          cx="32"
          cy="19"
          rx="8"
          ry="14"
          fill="#6366F1"
          transform="rotate(180 32 32)"
        />
        <ellipse
          cx="32"
          cy="19"
          rx="8"
          ry="14"
          fill="#8B5CF6"
          transform="rotate(240 32 32)"
        />
        <ellipse
          cx="32"
          cy="19"
          rx="8"
          ry="14"
          fill="#C084FC"
          transform="rotate(300 32 32)"
        />
      </g>
    </svg>
  );
}

export default function ImagelyfeLogo({
  variant = "full",
  iconSize,
  fontSize,
  gap,
  boxSize,
  forceTheme,
  className = "",
}: ImagelyfeLogoProps) {
  const themeClass =
    forceTheme === "light"
      ? styles.forceLight
      : forceTheme === "dark"
      ? styles.forceDark
      : "";

  if (variant === "icon") {
    return (
      <span
        className={`${styles.iconOnly} ${themeClass} ${className}`.trim()}
        aria-label="Imagelyfe"
      >
        <ImagelyfeFlowerSvg size={iconSize ?? 30} forceTheme={forceTheme} />
      </span>
    );
  }

  if (variant === "boxed-icon") {
    const resolvedBox = boxSize ?? 56;
    const resolvedIcon = iconSize ?? Math.round(resolvedBox * 0.64);
    return (
      <span
        className={`${styles.boxedIcon} ${themeClass} ${className}`.trim()}
        style={{
          width: resolvedBox,
          height: resolvedBox,
          borderRadius: Math.round(resolvedBox * 0.28),
        }}
        aria-label="Imagelyfe"
      >
        <ImagelyfeFlowerSvg size={resolvedIcon} forceTheme={forceTheme} />
      </span>
    );
  }

  if (variant === "wordmark") {
    return (
      <span
        className={`${styles.fullLogo} ${themeClass} ${className}`.trim()}
        aria-label="Imagelyfe"
      >
        <span
          className={styles.wordmark}
          style={fontSize !== undefined ? { fontSize } : undefined}
        >
          Imagelyfe
        </span>
      </span>
    );
  }

  return (
    <span
      className={`${styles.fullLogo} ${themeClass} ${className}`.trim()}
      style={gap !== undefined ? { gap } : undefined}
      aria-label="Imagelyfe"
    >
      <ImagelyfeFlowerSvg size={iconSize ?? 32} forceTheme={forceTheme} />
      <span
        className={styles.wordmark}
        style={fontSize !== undefined ? { fontSize } : undefined}
      >
        Imagelyfe
      </span>
    </span>
  );
}
