"use client";

import type { ReactNode } from "react";
import styles from "./ReelsView.module.scss";

export function ReelsLoadingSkeleton({
  immersive,
  children,
}: {
  immersive?: "true";
  children?: ReactNode;
}) {
  return (
    <div
      className={styles.reelsPage}
      aria-label="Đang tải thước phim"
      data-reels-immersive={immersive}
    >
      {children}
      <div className={styles.reelSlide}>
        <div className={styles.reelStage}>
          <div className={styles.desktopMetaCol}>
            <div className={styles.authorRow}>
              <div className="w-8 h-8 rounded-full ig-skeleton flex-shrink-0" />
              <div className="w-24 h-3.5 rounded ig-skeleton" />
              <div className="w-16 h-3.5 rounded ig-skeleton" />
            </div>
            <div className="w-full h-3.5 rounded ig-skeleton" />
            <div className="w-3/4 h-3.5 rounded ig-skeleton" />
            <div className="w-36 h-3 rounded ig-skeleton" />
          </div>

          <div className={styles.videoCard}>
            <div className={styles.videoFrame}>
              <div className="w-full h-full ig-skeleton" />
              <div className={styles.mobileMetaOverlay}>
                <div className={styles.authorRow}>
                  <div className="w-8 h-8 rounded-full ig-skeleton flex-shrink-0" />
                  <div className="w-24 h-3.5 rounded ig-skeleton" />
                  <div className="w-16 h-6 rounded-md ig-skeleton" />
                </div>
                <div className="w-5/6 h-3.5 rounded ig-skeleton" />
                <div className="w-2/3 h-3 rounded ig-skeleton" />
              </div>
            </div>
          </div>

          <div className={styles.actionRail}>
            <div className="flex flex-col items-center gap-1.5">
              <div className="w-7 h-7 rounded-full ig-skeleton" />
              <div className="w-8 h-2.5 rounded ig-skeleton" />
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <div className="w-7 h-7 rounded-full ig-skeleton" />
              <div className="w-6 h-2.5 rounded ig-skeleton" />
            </div>
            <div
              className={`${styles.desktopOnlyAction} flex-col items-center gap-1.5`}
            >
              <div className="w-7 h-7 rounded-full ig-skeleton" />
              <div className="w-5 h-2.5 rounded ig-skeleton" />
            </div>
            <div
              className={`${styles.desktopOnlyAction} flex-col items-center`}
            >
              <div className="w-7 h-7 rounded-full ig-skeleton" />
            </div>
            <div className="w-7 h-7 rounded-full ig-skeleton" />
            <div className="w-7 h-7 rounded-full ig-skeleton" />
            <div className="w-7 h-7 rounded-md ig-skeleton mt-1" />
          </div>
        </div>
      </div>
    </div>
  );
}
