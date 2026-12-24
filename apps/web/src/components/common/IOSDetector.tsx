"use client";

import { useEffect } from "react";

export function isIOSStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const root = document.documentElement;
  if (
    root.classList.contains("ios") &&
    root.classList.contains("pwa-standalone")
  ) {
    return true;
  }
  const ua = navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return isIOS && isStandalone;
}

export default function IOSDetector() {
  useEffect(() => {
    try {
      const ua = navigator.userAgent || "";
      const isIOS =
        /iPad|iPhone|iPod/.test(ua) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (isIOS) {
        document.documentElement.classList.add("ios");
      }

      const standaloneQuery = window.matchMedia?.("(display-mode: standalone)");
      const syncStandalone = () => {
        const isStandalone =
          Boolean(standaloneQuery?.matches) ||
          Boolean(
            (navigator as Navigator & { standalone?: boolean }).standalone,
          );
        document.documentElement.classList.toggle(
          "pwa-standalone",
          isStandalone,
        );
      };

      syncStandalone();
      standaloneQuery?.addEventListener?.("change", syncStandalone);
      return () => {
        standaloneQuery?.removeEventListener?.("change", syncStandalone);
      };
    } catch {
      // Ignore detection errors
    }
  }, []);

  return null;
}
