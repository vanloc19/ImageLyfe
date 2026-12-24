import React from "react";
import ImagelyfeLogo from "./BrandLogo";

const Loading = () => {
  return (
    <div
      role="status"
      aria-label="Đang tải Imagelyfe"
      aria-busy="true"
      className="fixed inset-0 flex flex-col items-center justify-center"
      style={{
        zIndex: 10000,
        height: "100dvh",
        backgroundColor: "var(--ig-primary-background)",
        color: "var(--ig-primary-text)",
      }}
    >
      <div
        className="mb-8"
        aria-hidden="true"
        style={{ filter: "brightness(1.15) saturate(1.12) drop-shadow(0 0 18px rgb(139 92 246 / 0.28))" }}
      >
        <ImagelyfeLogo variant="icon" iconSize={48} />
      </div>

      <div className="absolute bottom-16 flex flex-col items-center gap-2" aria-hidden="true">
        <span className="text-ig-meta tracking-wide" style={{ color: "var(--ig-secondary-text)" }}>from</span>
        <ImagelyfeLogo variant="wordmark" fontSize="1.85rem" />
      </div>
    </div>
  );
};

export default Loading;
