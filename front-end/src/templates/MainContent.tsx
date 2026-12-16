"use client";

import { useRef } from "react";
import { usePathname } from "next/navigation";
import { useMobileTabSwipe } from "@/hooks/useMobileTabSwipe";
import styles from "./MainContent.module.scss";

export default function MainContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  useMobileTabSwipe(mainRef);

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
    <main
      ref={mainRef}
      className={
        dataPage ? `${styles.main} ${styles.collapsed}` : styles.main
      }
      data-page={dataPage}
    >
      {children}
    </main>
  );
}
