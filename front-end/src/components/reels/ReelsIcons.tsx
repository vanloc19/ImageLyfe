"use client";

import React from "react";

export function IgHeartIcon({ filled = false, size = 24 }: { filled?: boolean; size?: number }) {
  if (filled) {
    return (
      <svg aria-label="Bỏ thích" fill="#ff3040" height={size} role="img" viewBox="0 0 48 48" width={size}>
        <path d="M34.6 3.1c-4.5 0-7.9 1.8-10.6 5.6-2.7-3.7-6.1-5.5-10.6-5.5C6 3.1 0 9.6 0 17.6c0 7.3 5.4 12 10.6 16.5.6.5 1.3 1.1 1.9 1.7l2.3 2c4.4 3.9 6.6 5.9 7.6 6.5.5.3 1.1.5 1.6.5s1.1-.2 1.6-.5c1-.6 2.8-2.2 7.8-6.8l2-1.8c.7-.6 1.3-1.2 2-1.7C42.7 29.6 48 25 48 17.6c0-8-6-14.5-13.4-14.5z" />
      </svg>
    );
  }
  return (
    <svg aria-label="Thích" fill="currentColor" height={size} role="img" viewBox="0 0 24 24" width={size}>
      <path d="M16.792 3.904A4.989 4.989 0 0 1 21.5 9.122c0 3.072-2.652 4.959-5.197 7.222-2.512 2.243-3.865 3.469-4.303 3.752-.477-.309-2.143-1.823-4.303-3.752C5.141 14.072 2.5 12.167 2.5 9.122a4.989 4.989 0 0 1 4.708-5.218 4.21 4.21 0 0 1 3.675 1.941c.84 1.175.98 1.763 1.12 1.763s.278-.588 1.11-1.766a4.17 4.17 0 0 1 3.679-1.938m0-2a6.04 6.04 0 0 0-4.797 2.127 6.052 6.052 0 0 0-4.787-2.127A6.985 6.985 0 0 0 .5 9.122c0 3.61 2.55 5.827 5.015 7.97.283.246.569.494.853.747l1.027.918a44.998 44.998 0 0 0 3.518 3.018 2 2 0 0 0 2.174 0 45.263 45.263 0 0 0 3.626-3.115l.922-.824c.293-.26.59-.519.885-.774 2.334-2.025 4.98-4.32 4.98-7.94a6.985 6.985 0 0 0-6.708-7.218Z" />
    </svg>
  );
}

export function IgCommentIcon({ size = 24 }: { size?: number }) {
  return (
    <svg aria-label="Bình luận" fill="none" height={size} role="img" viewBox="0 0 24 24" width={size}>
      <path
        d="M20.656 17.008a9.993 9.993 0 1 0-3.59 3.615L22 22Z"
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function IgRepostIcon({ active = false, size = 24 }: { active?: boolean; size?: number }) {
  return (
    <svg
      aria-label="Đăng lại"
      fill="none"
      height={size}
      role="img"
      viewBox="0 0 24 24"
      width={size}
      style={active ? { color: "#1cd14f" } : undefined}
    >
      <path
        d="M19.998 9.497a1 1 0 0 0-1 1v4.228a3.274 3.274 0 0 1-3.27 3.27h-5.313l1.791-1.787a1 1 0 0 0-1.412-1.416L7.29 18.287a1.004 1.004 0 0 0-.294.707v.001c0 .023.012.042.013.065a.923.923 0 0 0 .281.643l3.502 3.504a1 1 0 0 0 1.414-1.414l-1.797-1.798h5.318a5.276 5.276 0 0 0 5.27-5.27v-4.228a1 1 0 0 0-1-1Zm-6.41-3.496-1.795 1.795a1 1 0 1 0 1.414 1.414l3.5-3.5a1.003 1.003 0 0 0 0-1.417l-3.5-3.5a1 1 0 0 0-1.414 1.414l1.794 1.794H8.27A5.277 5.277 0 0 0 3 9.271V13.5a1 1 0 0 0 2 0V9.271a3.275 3.275 0 0 1 3.271-3.27Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function IgShareIcon({ size = 24 }: { size?: number }) {
  return (
    <svg aria-label="Chia sẻ" fill="none" height={size} role="img" viewBox="0 0 24 24" width={size}>
      <line
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="2"
        x1="22"
        x2="9.218"
        y1="3"
        y2="10.083"
      />
      <polygon
        fill="none"
        points="11.698 20.334 22 3.001 2 3.001 9.218 10.084 11.698 20.334"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function IgBookmarkIcon({ filled = false, size = 24 }: { filled?: boolean; size?: number }) {
  return (
    <svg aria-label={filled ? "Bỏ lưu" : "Lưu"} fill={filled ? "currentColor" : "none"} height={size} role="img" viewBox="0 0 24 24" width={size}>
      <polygon
        fill={filled ? "currentColor" : "none"}
        points="20 21 12 13.44 4 21 4 3 20 3 20 21"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export function IgMoreIcon({ size = 24 }: { size?: number }) {
  return (
    <svg aria-label="Tùy chọn khác" fill="currentColor" height={size} role="img" viewBox="0 0 24 24" width={size}>
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="6" cy="12" r="1.5" />
      <circle cx="18" cy="12" r="1.5" />
    </svg>
  );
}

export function IgVerifiedIcon({ size = 14 }: { size?: number }) {
  return (
    <svg aria-label="Đã xác minh" fill="rgb(0, 149, 246)" height={size} role="img" viewBox="0 0 40 40" width={size}>
      <path
        d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
        fillRule="evenodd"
      />
    </svg>
  );
}

export function IgChevronUpIcon({ size = 20 }: { size?: number }) {
  return (
    <svg fill="none" height={size} viewBox="0 0 24 24" width={size} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="18 15 12 9 6 15" />
    </svg>
  );
}

export function IgChevronDownIcon({ size = 20 }: { size?: number }) {
  return (
    <svg fill="none" height={size} viewBox="0 0 24 24" width={size} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export function IgMusicNoteIcon({ size = 13 }: { size?: number }) {
  return (
    <svg fill="currentColor" height={size} viewBox="0 0 24 24" width={size}>
      <path d="M9 18a3 3 0 1 1-2-2.83V6.3a1 1 0 0 1 .76-.97l11-2.75A1 1 0 0 1 20 3.55V15a3 3 0 1 1-2-2.83V5.83l-9 2.25V18Z" />
    </svg>
  );
}
