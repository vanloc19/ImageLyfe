"use client";

import React from "react";

interface IgSlideArrowProps {
  direction: "prev" | "next";
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Official ImageLyfeWeb carousel/story navigation chevron button:
 * 24x24 frosted white circle rgba(255,255,255,0.78) + #262626 rounded chevron.
 */
export default function IgSlideArrow({
  direction,
  onClick,
  disabled = false,
  ariaLabel,
  className = "",
}: IgSlideArrowProps) {
  const isPrev = direction === "prev";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel || (isPrev ? "Quay lại" : "Tiếp theo")}
      className={`ig-slide-arrow ${className}`}
      style={{
        width: 24,
        height: 24,
        borderRadius: "9999px",
        border: 0,
        padding: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(255, 255, 255, 0.78)",
        color: "#262626",
        boxShadow: "0 2px 6px rgba(0, 0, 0, 0.28)",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.32 : 1,
        transition:
          "background-color 140ms ease, transform 120ms ease, opacity 140ms ease",
      }}
    >
      <svg
        aria-hidden="true"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        style={{
          display: "block",
          transform: isPrev ? "translateX(-0.5px)" : "translateX(0.5px)",
        }}
      >
        {isPrev ? (
          <path
            d="M15.5 4.5L8 12l7.5 7.5"
            stroke="#262626"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <path
            d="M8.5 4.5L16 12l-7.5 7.5"
            stroke="#262626"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </button>
  );
}
