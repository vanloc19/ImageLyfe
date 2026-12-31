"use client";

import { useRef } from "react";
import { usePathname } from "next/navigation";
import { useMobileTabSwipe } from "@/hooks/useMobileTabSwipe";
import TabLivePreview from "@/components/common/TabLivePreview";
import styles from "./MainContent.module.scss";

export default function MainContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  useMobileTabSwipe(mainRef, previewRef);

  const dataPage = pathname?.startsWith("/setting")
    ? "setting"
    : pathname?.startsWith("/messages")
    ? "messages"
    : pathname?.startsWith("/post/")
    ? "post"
    : pathname?.startsWith("/reels")
    ? "reels"
    : pathname?.startsWith("/explore") || pathname?.startsWith("/posts")
    ? "explore"
    : pathname && pathname !== "/"
    ? "profile"
    : undefined;

  return (
    <>
      <main
        ref={mainRef}
        className={
          dataPage ? `${styles.main} ${styles.collapsed}` : styles.main
        }
        data-page={dataPage}
      >
        {children}
      </main>
      <div
        ref={previewRef}
        hidden
        aria-hidden="true"
        data-tab-swipe-preview="true"
        className={styles.swipePreview}
      >
        <div data-tab-swipe-snapshot className={styles.swipePreviewSnapshot} />
        <TabLivePreview className={styles.swipePreviewSnapshot} />
        <div className={styles.swipePreviewHeader}>
          <span data-tab-swipe-label className={styles.swipePreviewLabel} />
        </div>
        <div className={styles.swipePreviewBody}>
          <div className={styles.swipePreviewPulse} />
        </div>
      </div>
    </>
  );
}
