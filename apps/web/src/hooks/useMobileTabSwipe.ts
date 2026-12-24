"use client";

import { useEffect, useRef } from "react";
import { getSessionUsername } from "@/utils/authSession";
import { usePathname, useRouter } from "next/navigation";
import { useUser } from "./useUser";

function hasHorizontalScrollableAncestor(el: HTMLElement | null): boolean {
  let node: HTMLElement | null = el;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const canScrollX =
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      node.scrollWidth > node.clientWidth + 4;
    if (canScrollX) return true;
    node = node.parentElement;
  }
  return false;
}

export function useMobileTabSwipe(containerRef: React.RefObject<HTMLElement | null>) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useUser();

  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const routerRef = useRef(router);
  routerRef.current = router;
  const usernameRef = useRef(user?.username);
  usernameRef.current = user?.username;

  const pendingEnterDirRef = useRef<number>(0);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    blocked: boolean;
    tabIdx: number;
    tabCount: number;
    lockedAxis: "x" | "y" | null;
    lastDx: number;
  } | null>(null);

  // Smooth entry transition when landing on the swiped tab
  useEffect(() => {
    const el = containerRef.current;
    const dir = pendingEnterDirRef.current;
    if (!el || dir === 0 || typeof window === "undefined") return;
    pendingEnterDirRef.current = 0;

    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    el.style.transition = "none";
    el.style.willChange = "transform";
    el.style.transform = `translate3d(${dir * 42}px, 0, 0)`;
    void el.offsetWidth;

    let innerTimer: ReturnType<typeof setTimeout> | null = null;
    const rafId = requestAnimationFrame(() => {
      el.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translate3d(0, 0, 0)";
      innerTimer = setTimeout(() => {
        el.style.transition = "";
        el.style.transform = "";
        el.style.willChange = "";
      }, 250);
    });

    return () => {
      cancelAnimationFrame(rafId);
      if (innerTimer) clearTimeout(innerTimer);
      el.style.transition = "";
      el.style.transform = "";
      el.style.willChange = "";
    };
  }, [pathname, containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return;

    const getOrderedTabs = () => {
      const username = usernameRef.current || getSessionUsername();
      const profileHref = username ? `/${encodeURIComponent(username)}` : "/accounts/login";
      return ["/", "/reels", "/messages", "/explore", profileHref];
    };

    const getCurrentTabIndex = (tabs: string[]): number => {
      const currentPath = pathnameRef.current || window.location.pathname;
      if (!currentPath || currentPath === "/") return 0;
      if (currentPath.startsWith("/reels")) return -1;
      if (currentPath.startsWith("/messages")) {
        const hasOpenChat =
          window.location.search.includes("id=") ||
          Boolean(document.querySelector('[data-messenger-chat-open="true"]'));
        return hasOpenChat ? -1 : 2;
      }
      if (currentPath.startsWith("/explore")) return 3;
      const decodedPath = decodeURIComponent(currentPath);
      const decodedProfile = decodeURIComponent(tabs[4] || "");
      if (decodedProfile && decodedProfile !== "/accounts/login" && decodedPath === decodedProfile) {
        return 4;
      }
      return -1;
    };

    const clearTransformSoon = (delayMs = 260) => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        el.style.transition = "";
        el.style.transform = "";
        el.style.willChange = "";
        resetTimerRef.current = null;
      }, delayMs);
    };

    const snapBack = () => {
      if (!el.style.transform) return;
      el.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translate3d(0, 0, 0)";
      clearTransformSoon(250);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth > 768 || e.touches.length !== 1) {
        touchRef.current = null;
        return;
      }
      const tabs = getOrderedTabs();
      const tabIdx = getCurrentTabIndex(tabs);
      if (tabIdx === -1) {
        touchRef.current = null;
        return;
      }

      const touch = e.touches[0];
      const target = e.target as HTMLElement | null;
      const edgeMargin = 18;
      const nearEdge =
        touch.clientX <= edgeMargin || touch.clientX >= window.innerWidth - edgeMargin;
      // Do not intercept horizontal swipes started inside Home post cards
      const insideHomePost = tabIdx === 0 && Boolean(target?.closest("[data-post-id]"));

      const blocked =
        nearEdge ||
        insideHomePost ||
        document.body.classList.contains("modal-open") ||
        Boolean(document.querySelector('[role="dialog"]')) ||
        Boolean(
          target?.closest(
            '.swiper, [data-no-tab-swipe="true"], input, textarea, select, [contenteditable="true"]'
          )
        ) ||
        hasHorizontalScrollableAncestor(target);

      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }

      touchRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
        blocked,
        tabIdx,
        tabCount: tabs.length,
        lockedAxis: null,
        lastDx: 0,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const state = touchRef.current;
      if (!state || state.blocked || e.touches.length !== 1) return;

      const touch = e.touches[0];
      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;
      state.lastDx = dx;

      if (!state.lockedAxis) {
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx) * 1.1) {
          state.lockedAxis = "y";
          return;
        }
        state.lockedAxis = "x";
      }

      if (state.lockedAxis !== "x") return;
      if (e.cancelable) e.preventDefault();

      const hasPrev = state.tabIdx > 0;
      const hasNext = state.tabIdx < state.tabCount - 1;
      const atBoundary = (dx > 0 && !hasPrev) || (dx < 0 && !hasNext);
      const rawOffset = atBoundary ? dx * 0.2 : dx * 0.88;
      const maxOffset = window.innerWidth * 0.85;
      const clamped = Math.max(-maxOffset, Math.min(maxOffset, rawOffset));

      el.style.transition = "none";
      el.style.willChange = "transform";
      el.style.transform = `translate3d(${clamped}px, 0, 0)`;
    };

    const onTouchCancel = () => {
      touchRef.current = null;
      snapBack();
    };

    const onTouchEnd = (e: TouchEvent) => {
      const start = touchRef.current;
      touchRef.current = null;
      if (!start || start.blocked || e.changedTouches.length !== 1) {
        snapBack();
        return;
      }

      if (start.lockedAxis === "y") {
        snapBack();
        return;
      }

      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.startX;
      const dy = touch.clientY - start.startY;
      const elapsed = performance.now() - start.startTime;

      const commitThreshold = Math.max(64, window.innerWidth * 0.18);
      const matchedInteractiveDrag =
        start.lockedAxis === "x" &&
        (Math.abs(dx) >= commitThreshold || (elapsed < 260 && Math.abs(dx) >= 42));
      const matchedFastSwipe =
        start.lockedAxis === null &&
        elapsed <= 600 &&
        Math.abs(dx) >= 64 &&
        Math.abs(dx) >= Math.abs(dy) * 1.45;

      if (!matchedInteractiveDrag && !matchedFastSwipe) {
        snapBack();
        return;
      }

      const tabs = getOrderedTabs();
      const idx = getCurrentTabIndex(tabs);
      if (idx === -1) {
        snapBack();
        return;
      }

      const nextIdx = dx < 0 ? idx + 1 : idx - 1;
      if (nextIdx < 0 || nextIdx >= tabs.length) {
        snapBack();
        return;
      }

      pendingEnterDirRef.current = dx < 0 ? 1 : -1;
      if (start.lockedAxis === "x") {
        const exitShift = dx < 0 ? -window.innerWidth * 0.28 : window.innerWidth * 0.28;
        el.style.transition = "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = `translate3d(${exitShift}px, 0, 0)`;
        clearTransformSoon(380);
      }
      routerRef.current.push(tabs[nextIdx]);
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchCancel);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      el.style.transition = "";
      el.style.transform = "";
      el.style.willChange = "";
    };
  }, [containerRef]);
}
