"use client";

import { useEffect } from "react";

let activeLocks = 0;
let savedStyles: {
  htmlOverflow: string;
  bodyOverflow: string;
  htmlOverscroll: string;
  bodyOverscroll: string;
  bodyPaddingRight: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  lockedMobileFixed: boolean;
  scrollY: number;
} | null = null;

export function acquireBodyScrollLock(): void {
  if (typeof document === "undefined") return;
  if (activeLocks === 0) {
    const html = document.documentElement;
    const body = document.body;
    const isMobileViewport = window.innerWidth <= 768;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const scrollbarW = Math.max(
      0,
      window.innerWidth - html.clientWidth
    );
    savedStyles = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPaddingRight: body.style.paddingRight,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      lockedMobileFixed: isMobileViewport,
      scrollY,
    };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";
    if (isMobileViewport) {
      // True iOS Safari scroll freeze: prevents virtual keyboard focus from scrolling the feed behind modals
      body.style.position = "fixed";
      body.style.top = `-${scrollY}px`;
      body.style.left = "0";
      body.style.right = "0";
      body.style.width = "100%";
    } else if (scrollbarW > 0 && !body.style.paddingRight) {
      body.style.paddingRight = `${scrollbarW}px`;
    }
  }
  activeLocks += 1;
}

export function releaseBodyScrollLock(): void {
  if (typeof document === "undefined" || activeLocks <= 0) return;
  activeLocks -= 1;
  if (activeLocks === 0 && savedStyles) {
    const html = document.documentElement;
    const body = document.body;
    const { lockedMobileFixed, scrollY } = savedStyles;
    html.style.overflow = savedStyles.htmlOverflow;
    body.style.overflow = savedStyles.bodyOverflow;
    html.style.overscrollBehavior = savedStyles.htmlOverscroll;
    body.style.overscrollBehavior = savedStyles.bodyOverscroll;
    body.style.paddingRight = savedStyles.bodyPaddingRight;
    body.style.position = savedStyles.bodyPosition;
    body.style.top = savedStyles.bodyTop;
    body.style.left = savedStyles.bodyLeft;
    body.style.right = savedStyles.bodyRight;
    body.style.width = savedStyles.bodyWidth;
    savedStyles = null;
    if (lockedMobileFixed && scrollY > 0) {
      window.scrollTo({ top: scrollY, behavior: "instant" as ScrollBehavior });
    }
  }
}

export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    acquireBodyScrollLock();
    return () => {
      releaseBodyScrollLock();
    };
  }, [locked]);
}
