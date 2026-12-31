"use client";

import { useEffect, useRef } from "react";
import { getSessionUsername } from "@/utils/authSession";
import { usePathname, useRouter } from "next/navigation";
import { pauseAllStoryVideos } from "@/utils/iosVideoPool";
import { useUser } from "./useUser";
import { captureTabSnapshot, mountTabSnapshot } from "./tabSnapshot";

export const MOBILE_TAB_LABELS = [
  "Trang chủ",
  "Reels",
  "Tin nhắn",
  "Tìm kiếm",
  "Trang cá nhân",
] as const;

const RIGHT_EDGE_PX = 48;
const LEFT_EDGE_PX = 56;
const DRAG_ACTIVATE_PX = 12;
const SNAP_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const HOME_SCROLL_KEY = "ig:home:scrollY";
const HOME_SCROLL_RESTORE_KEY = "ig:home:restoreScroll";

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

function isOverlayBlockingTabSwipe(): boolean {
  if (typeof document === "undefined") return true;
  const html = document.documentElement;
  return (
    document.body.classList.contains("modal-open") ||
    html.classList.contains("ig-mobile-comment-open") ||
    html.classList.contains("ig-post-modal-open") ||
    Boolean(document.querySelector('[data-story-modal-root="true"]')) ||
    Boolean(document.querySelector('[data-reels-overlay="true"]')) ||
    Boolean(document.querySelector('[role="dialog"]')) ||
    Boolean(document.querySelector('[data-messenger-chat-open="true"]'))
  );
}

function stopActiveMediaBeforeTabChange(): void {
  if (typeof document === "undefined") return;
  try {
    pauseAllStoryVideos();
  } catch {
    // Ignore pool cleanup errors
  }
  const mediaEls = document.querySelectorAll<HTMLMediaElement>("video, audio");
  mediaEls.forEach((media) => {
    if (media.closest('[data-call-media="true"]')) return;
    try {
      media.muted = true;
      if (!media.paused) media.pause();
    } catch {
      // Ignore detached media errors
    }
  });
}

export function saveHomeScrollForReturn(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(HOME_SCROLL_KEY, String(Math.max(0, window.scrollY || 0)));
    window.sessionStorage.setItem(HOME_SCROLL_RESTORE_KEY, "1");
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function consumeSavedHomeScroll(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const shouldRestore = window.sessionStorage.getItem(HOME_SCROLL_RESTORE_KEY);
    if (shouldRestore !== "1") return null;
    const raw = window.sessionStorage.getItem(HOME_SCROLL_KEY);
    window.sessionStorage.removeItem(HOME_SCROLL_RESTORE_KEY);
    window.sessionStorage.removeItem(HOME_SCROLL_KEY);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function getMobileOrderedTabs(username?: string | null): string[] {
  const resolvedUsername = username || getSessionUsername();
  const profileHref = resolvedUsername
    ? `/${encodeURIComponent(resolvedUsername)}`
    : "/accounts/login";
  // Exact order shown in NavigationSidebar bottom nav on mobile
  return ["/", "/reels", "/messages", "/explore", profileHref];
}

export function resolveMobileTabIndex(
  currentPath: string,
  tabs: string[],
  search: string = "",
  hasOpenChat: boolean = false
): number {
  if (!currentPath || currentPath === "/") return 0;
  if (currentPath.startsWith("/reels")) return 1;
  if (currentPath.startsWith("/messages")) {
    return search.includes("id=") || hasOpenChat ? -1 : 2;
  }
  if (currentPath.startsWith("/explore")) return 3;
  const decodedPath = decodeURIComponent(currentPath);
  const decodedProfile = decodeURIComponent(tabs[4] || "");
  if (
    decodedProfile &&
    decodedProfile !== "/accounts/login" &&
    decodedPath === decodedProfile
  ) {
    return 4;
  }
  return -1;
}

export function useMobileTabSwipe(
  containerRef: React.RefObject<HTMLElement | null>,
  previewRef?: React.RefObject<HTMLElement | null>
) {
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
  const suppressClickUntilRef = useRef<number>(0);

  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    blocked: boolean;
    edge: "right" | "left";
    tabIdx: number;
    targetIdx: number;
    targetHref: string;
    tabCount: number;
    lockedAxis: "x" | "y" | null;
    lastDx: number;
  } | null>(null);

  // Smooth entry slide when arriving at the swiped tab
  useEffect(() => {
    const el = containerRef.current;
    const previewEl = previewRef?.current;
    const dir = pendingEnterDirRef.current;
    if (previewEl) {
      previewEl.style.transition = "";
      previewEl.style.transform = "";
      previewEl.hidden = true;
    }
    if (!el || dir === 0 || typeof window === "undefined") return;
    pendingEnterDirRef.current = 0;

    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    el.style.transition = "none";
    el.style.willChange = "transform";
    el.style.transform = `translate3d(${dir * 38}px, 0, 0)`;
    void el.offsetWidth;

    let innerTimer: ReturnType<typeof setTimeout> | null = null;
    const rafId = requestAnimationFrame(() => {
      el.style.transition = `transform 220ms ${SNAP_EASING}`;
      el.style.transform = "translate3d(0, 0, 0)";
      innerTimer = setTimeout(() => {
        el.style.transition = "";
        el.style.transform = "";
        el.style.willChange = "";
      }, 235);
    });

    return () => {
      cancelAnimationFrame(rafId);
      if (innerTimer) clearTimeout(innerTimer);
      el.style.transition = "";
      el.style.transform = "";
      el.style.willChange = "";
    };
  }, [pathname, containerRef, previewRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return;

    const getTabs = () => getMobileOrderedTabs(usernameRef.current);

    const hidePreview = () => {
      const previewEl = previewRef?.current;
      if (!previewEl) return;
      previewEl.style.transition = "";
      previewEl.style.transform = "";
      previewEl.style.willChange = "";
      previewEl.hidden = true;
      delete previewEl.dataset.swipeDir;
      delete previewEl.dataset.tab;
      previewEl.querySelector("[data-tab-swipe-snapshot]")?.replaceChildren();
    };

    const showPreview = (targetIdx: number, edge: "right" | "left", offsetPx: number) => {
      const previewEl = previewRef?.current;
      if (!previewEl) return;
      const labelEl = previewEl.querySelector<HTMLElement>("[data-tab-swipe-label]");
      const nextLabel = MOBILE_TAB_LABELS[targetIdx] || "";
      if (labelEl && labelEl.textContent !== nextLabel) {
        labelEl.textContent = nextLabel;
      }
      const vw = window.innerWidth;
      const previewX = edge === "right" ? vw + offsetPx : -vw + offsetPx;
      previewEl.dataset.swipeDir = edge === "right" ? "next" : "prev";
      previewEl.hidden = false;
      const host = previewEl.querySelector<HTMLElement>("[data-tab-swipe-snapshot]");
      if (host && previewEl.dataset.tab !== String(targetIdx)) {
        previewEl.dataset.tab = String(targetIdx);
        mountTabSnapshot(targetIdx, host);
      }
      previewEl.style.transition = "none";
      previewEl.style.willChange = "transform";
      previewEl.style.transform = `translate3d(${previewX}px, 0, 0)`;
    };

    const clearTransformSoon = (delayMs = 260) => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        el.style.transition = "";
        el.style.transform = "";
        el.style.willChange = "";
        hidePreview();
        resetTimerRef.current = null;
      }, delayMs);
    };

    const snapBack = (edge?: "right" | "left") => {
      const previewEl = previewRef?.current;
      if (el.style.transform) {
        el.style.transition = `transform 240ms ${SNAP_EASING}`;
        el.style.transform = "translate3d(0, 0, 0)";
      }
      if (previewEl && !previewEl.hidden && edge) {
        const vw = window.innerWidth;
        previewEl.style.transition = `transform 240ms ${SNAP_EASING}`;
        previewEl.style.transform = `translate3d(${edge === "right" ? vw : -vw}px, 0, 0)`;
      }
      clearTransformSoon(250);
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Keep a copy of the tab being left through the bottom bar or a link.
      if (window.innerWidth > 768 || !(e.target as Element | null)?.closest?.("a[href]")) return;
      if (isOverlayBlockingTabSwipe()) return;
      const current = resolveMobileTabIndex(window.location.pathname, getTabs(), window.location.search);
      if (current !== -1) captureTabSnapshot(current, el);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth > 768 || e.touches.length !== 1) {
        touchRef.current = null;
        return;
      }

      if (isOverlayBlockingTabSwipe()) {
        touchRef.current = null;
        return;
      }

      const touch = e.touches[0];
      const vw = window.innerWidth;
      const inRightEdge = touch.clientX >= vw - RIGHT_EDGE_PX;
      const inLeftEdge = touch.clientX <= LEFT_EDGE_PX;
      if (!inRightEdge && !inLeftEdge) {
        touchRef.current = null;
        return;
      }

      const tabs = getTabs();
      const tabIdx = resolveMobileTabIndex(
        pathnameRef.current || window.location.pathname,
        tabs,
        window.location.search,
        Boolean(document.querySelector('[data-messenger-chat-open="true"]'))
      );
      if (tabIdx === -1) {
        touchRef.current = null;
        return;
      }

      const edge: "right" | "left" = inRightEdge ? "right" : "left";
      const targetIdx = edge === "right" ? tabIdx + 1 : tabIdx - 1;
      if (targetIdx < 0 || targetIdx >= tabs.length) {
        touchRef.current = null;
        return;
      }

      const target = e.target as HTMLElement | null;
      const blocked =
        Boolean(
          target?.closest(
            '.swiper, [data-story-bar="true"], [data-media-carousel="true"], [data-no-tab-swipe="true"], input, textarea, select, [contenteditable="true"], [role="slider"]'
          )
        ) || hasHorizontalScrollableAncestor(target);

      if (blocked) {
        touchRef.current = null;
        return;
      }

      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }

      const targetHref = tabs[targetIdx];
      try {
        routerRef.current.prefetch(targetHref);
      } catch {
        // Ignore prefetch errors on offline/dev
      }

      touchRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
        blocked: false,
        edge,
        tabIdx,
        targetIdx,
        targetHref,
        tabCount: tabs.length,
        lockedAxis: null,
        lastDx: 0,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const state = touchRef.current;
      if (!state || state.blocked || e.touches.length !== 1) return;

      if (isOverlayBlockingTabSwipe()) {
        state.blocked = true;
        snapBack(state.edge);
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;
      state.lastDx = dx;

      if (!state.lockedAxis) {
        if (Math.hypot(dx, dy) < DRAG_ACTIVATE_PX) return;
        const wrongDirection =
          (state.edge === "right" && dx >= 0) ||
          (state.edge === "left" && dx <= 0);
        if (wrongDirection || Math.abs(dy) >= Math.abs(dx) * 0.85) {
          state.lockedAxis = "y";
          return;
        }
        state.lockedAxis = "x";
        captureTabSnapshot(state.tabIdx, el);
        suppressClickUntilRef.current = performance.now() + 420;
      }

      if (state.lockedAxis !== "x") return;
      if (e.cancelable) e.preventDefault();

      const vw = window.innerWidth;
      const clamped =
        state.edge === "right"
          ? Math.max(-vw, Math.min(0, dx))
          : Math.min(vw, Math.max(0, dx));

      el.style.transition = "none";
      el.style.willChange = "transform";
      el.style.transform = `translate3d(${clamped}px, 0, 0)`;
      showPreview(state.targetIdx, state.edge, clamped);
    };

    const onTouchCancel = () => {
      const state = touchRef.current;
      touchRef.current = null;
      if (state?.lockedAxis === "x") {
        snapBack(state.edge);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const start = touchRef.current;
      touchRef.current = null;
      if (!start || start.blocked || e.changedTouches.length !== 1) {
        if (start?.lockedAxis === "x") snapBack(start.edge);
        return;
      }

      if (start.lockedAxis !== "x") return;

      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.startX;
      const elapsed = Math.max(1, performance.now() - start.startTime);
      const vw = window.innerWidth;

      const validDir =
        (start.edge === "right" && dx < 0) ||
        (start.edge === "left" && dx > 0);
      const absDx = Math.abs(dx);
      const velocity = absDx / elapsed;
      const commitThreshold = Math.max(68, vw * 0.2);
      const shouldCommit =
        validDir && (absDx >= commitThreshold || (elapsed < 280 && absDx >= 46 && velocity >= 0.28));

      if (!shouldCommit) {
        snapBack(start.edge);
        return;
      }

      suppressClickUntilRef.current = performance.now() + 450;

      // Save Home scroll before leaving Home so returning restores feed position
      if (start.tabIdx === 0) {
        saveHomeScrollForReturn();
      }

      // Immediately pause & mute outgoing videos/audio (Reels/Home/Story) so sound never overlaps
      stopActiveMediaBeforeTabChange();

      pendingEnterDirRef.current = start.edge === "right" ? 1 : -1;
      const exitX = start.edge === "right" ? -vw : vw;
      el.style.transition = `transform 180ms ${SNAP_EASING}`;
      el.style.transform = `translate3d(${exitX}px, 0, 0)`;

      const previewEl = previewRef?.current;
      if (previewEl && !previewEl.hidden) {
        previewEl.style.transition = `transform 180ms ${SNAP_EASING}`;
        previewEl.style.transform = "translate3d(0, 0, 0)";
      }

      clearTransformSoon(320);
      routerRef.current.push(start.targetHref);
    };

    window.addEventListener("click", onClickCapture, { capture: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener("click", onClickCapture, { capture: true });
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchCancel);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      el.style.transition = "";
      el.style.transform = "";
      el.style.willChange = "";
      hidePreview();
    };
  }, [containerRef, previewRef]);
}
