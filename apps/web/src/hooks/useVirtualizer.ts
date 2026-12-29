"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

export interface UseVirtualizerOptions {
  count: number;
  estimatedItemHeight: number;
  fixedItemHeight?: number;
  overscan?: number;
  scrollMode?: "window" | "container";
  scrollContainerRef?: RefObject<HTMLElement | null>;
  resetKey?: string | number;
  onNearEnd?: () => void;
  nearEndThreshold?: number;
  hasMore?: boolean;
  loading?: boolean;
  /**
   * When true, after a fetch finishes (loading transitions true -> false),
   * another near-end fetch is blocked until the user scrolls downward
   * (unless the list is still shorter than the viewport).
   * Prevents infinite auto-fetch loops while parked at the bottom.
   */
  requireScrollAfterFetch?: boolean;
}

export interface VirtualRange {
  startIndex: number;
  endIndex: number;
  offsetY: number;
  totalHeight: number;
}

const DEFAULT_SCROLL_METRICS = {
  scrollTop: 0,
  viewportHeight: 0,
  containerOffset: 0,
};

function findStartIndex(offsets: Float64Array, count: number, target: number): number {
  let lo = 0;
  let hi = count - 1;
  let ans = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] > target) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

function findEndIndex(
  offsets: Float64Array,
  count: number,
  startFrom: number,
  target: number
): number {
  let lo = startFrom;
  let hi = count - 1;
  let ans = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] >= target) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

function buildOffsets(
  count: number,
  itemHeights: Map<number, number>,
  estimatedItemHeight: number
): Float64Array | null {
  if (count <= 0) return null;
  const arr = new Float64Array(count + 1);
  let acc = 0;
  for (let i = 0; i < count; i++) {
    arr[i] = acc;
    acc += itemHeights.get(i) ?? estimatedItemHeight;
  }
  arr[count] = acc;
  return arr;
}

function computeVirtualRange(
  count: number,
  fixedItemHeight: number | undefined,
  overscan: number,
  metrics: { scrollTop: number; viewportHeight: number; containerOffset: number },
  offsets: Float64Array | null
): VirtualRange {
  if (count <= 0) {
    return { startIndex: 0, endIndex: -1, offsetY: 0, totalHeight: 0 };
  }

  const { scrollTop, viewportHeight, containerOffset } = metrics;
  const visibleStart = Math.max(0, scrollTop - containerOffset);
  const effectiveViewport = viewportHeight > 0 ? viewportHeight : 800;
  const visibleEnd = visibleStart + effectiveViewport;

  if (fixedItemHeight !== undefined && fixedItemHeight > 0) {
    const totalHeight = count * fixedItemHeight;
    const rawStart = Math.floor(visibleStart / fixedItemHeight);
    const rawEnd = Math.ceil(visibleEnd / fixedItemHeight);
    const startIndex = Math.max(0, rawStart - overscan);
    const endIndex = Math.min(count - 1, rawEnd + overscan);
    const offsetY = startIndex * fixedItemHeight;
    return { startIndex, endIndex, offsetY, totalHeight };
  }

  if (!offsets || offsets.length < count + 1) {
    return { startIndex: 0, endIndex: -1, offsetY: 0, totalHeight: 0 };
  }

  const totalHeight = offsets[count];
  const rawStart = findStartIndex(offsets, count, visibleStart);
  const startIndex = Math.max(0, rawStart - overscan);
  const rawEnd = findEndIndex(offsets, count, rawStart, visibleEnd);
  const endIndex = Math.min(count - 1, rawEnd + overscan);
  const offsetY = offsets[startIndex];

  return { startIndex, endIndex, offsetY, totalHeight };
}

/**
 * Shared rAF-throttled virtualizer supporting both window-level and
 * element-container scrolling, dynamic ResizeObserver item measurement
 * with above-viewport scroll-anchoring compensation, deterministic
 * fixed-height fast path, and loop-proof pagination triggers.
 */
export function useVirtualizer({
  count,
  estimatedItemHeight,
  fixedItemHeight,
  overscan = 3,
  scrollMode = "window",
  scrollContainerRef,
  resetKey,
  onNearEnd,
  nearEndThreshold = 800,
  hasMore = false,
  loading = false,
  requireScrollAfterFetch = true,
}: UseVirtualizerOptions) {
  const containerRef = useRef<HTMLDivElement>(null);

  // Authoritative refs avoid 60fps React re-renders while visible range is unchanged
  const itemHeightsRef = useRef<Map<number, number>>(new Map());
  const scrollMetricsRef = useRef(DEFAULT_SCROLL_METRICS);
  const offsetsRef = useRef<Float64Array | null>(
    fixedItemHeight === undefined
      ? buildOffsets(count, itemHeightsRef.current, estimatedItemHeight)
      : null
  );

  // Latest-value refs for stable rAF scroll/resize/ResizeObserver handlers
  const onNearEndRef = useRef(onNearEnd);
  onNearEndRef.current = onNearEnd;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const countRef = useRef(count);
  countRef.current = count;
  const estimatedItemHeightRef = useRef(estimatedItemHeight);
  estimatedItemHeightRef.current = estimatedItemHeight;
  const fixedItemHeightRef = useRef(fixedItemHeight);
  fixedItemHeightRef.current = fixedItemHeight;
  const overscanRef = useRef(overscan);
  overscanRef.current = overscan;
  const thresholdRef = useRef(nearEndThreshold);
  thresholdRef.current = nearEndThreshold;
  const requireScrollAfterFetchRef = useRef(requireScrollAfterFetch);
  requireScrollAfterFetchRef.current = requireScrollAfterFetch;

  const [range, setRange] = useState<VirtualRange>(() =>
    computeVirtualRange(
      count,
      fixedItemHeight,
      overscan,
      DEFAULT_SCROLL_METRICS,
      offsetsRef.current
    )
  );

  // Pagination & anti-loop guards
  const inFlightRef = useRef(false);
  const awaitingUserScrollRef = useRef(false);
  const settledScrollTopRef = useRef(0);
  const settledAtRef = useRef(0);
  const prevLoadingRef = useRef(loading);

  // Batched height updates from ResizeObserver
  const pendingHeightsRef = useRef<Map<number, number>>(new Map());
  const heightRafRef = useRef<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const indexToElRef = useRef<Map<number, HTMLElement>>(new Map());

  const syncRange = useCallback(() => {
    const next = computeVirtualRange(
      countRef.current,
      fixedItemHeightRef.current,
      overscanRef.current,
      scrollMetricsRef.current,
      offsetsRef.current
    );
    setRange((prev) =>
      prev.startIndex === next.startIndex &&
      prev.endIndex === next.endIndex &&
      Math.abs(prev.offsetY - next.offsetY) < 0.5 &&
      Math.abs(prev.totalHeight - next.totalHeight) < 0.5
        ? prev
        : next
    );
  }, []);

  const getScrollSnapshot = useCallback(() => {
    if (typeof window === "undefined") {
      return {
        scrollTop: 0,
        viewportHeight: 0,
        scrollHeight: 0,
        containerOffset: 0,
      };
    }

    if (scrollMode === "container") {
      const scroller = scrollContainerRef?.current;
      if (!scroller) {
        return {
          scrollTop: 0,
          viewportHeight: 0,
          scrollHeight: 0,
          containerOffset: 0,
        };
      }
      const listEl = containerRef.current;
      let containerOffset = 0;
      if (listEl) {
        const scrollerRect = scroller.getBoundingClientRect();
        const listRect = listEl.getBoundingClientRect();
        containerOffset = Math.max(
          0,
          listRect.top - scrollerRect.top + scroller.scrollTop
        );
      }
      return {
        scrollTop: scroller.scrollTop,
        viewportHeight: scroller.clientHeight,
        scrollHeight: scroller.scrollHeight,
        containerOffset,
      };
    }

    const listEl = containerRef.current;
    const containerOffset = listEl
      ? listEl.getBoundingClientRect().top + window.scrollY
      : 0;
    return {
      scrollTop: window.scrollY,
      viewportHeight: window.innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      containerOffset,
    };
  }, [scrollMode, scrollContainerRef]);

  const flushPendingHeights = useCallback(() => {
    heightRafRef.current = null;
    if (pendingHeightsRef.current.size === 0) return;

    const batch = new Map(pendingHeightsRef.current);
    pendingHeightsRef.current.clear();

    const snap = getScrollSnapshot();
    const currentCount = countRef.current;
    const visibleStart = Math.max(0, snap.scrollTop - snap.containerOffset);
    const prevOffsets = offsetsRef.current;
    const anchorIndex =
      prevOffsets &&
      prevOffsets.length >= currentCount + 1 &&
      currentCount > 0 &&
      visibleStart > 0
        ? findStartIndex(prevOffsets, currentCount, visibleStart)
        : 0;

    let changed = false;
    let aboveDelta = 0;

    batch.forEach((height, idx) => {
      const existing = itemHeightsRef.current.get(idx);
      const oldEffective = existing ?? estimatedItemHeightRef.current;
      if (existing === undefined || Math.abs(existing - height) > 0.5) {
        itemHeightsRef.current.set(idx, height);
        changed = true;
        // Compensate scroll only when an item strictly above the current viewport resizes
        if (idx < anchorIndex) {
          aboveDelta += height - oldEffective;
        }
      }
    });

    if (!changed) return;

    offsetsRef.current = buildOffsets(
      currentCount,
      itemHeightsRef.current,
      estimatedItemHeightRef.current
    );

    if (Math.abs(aboveDelta) > 0.5 && snap.scrollTop > 0) {
      if (scrollMode === "container") {
        const scroller = scrollContainerRef?.current;
        if (scroller) {
          const nextTop = Math.max(0, scroller.scrollTop + aboveDelta);
          scroller.scrollTop = nextTop;
          scrollMetricsRef.current = {
            scrollTop: nextTop,
            viewportHeight: snap.viewportHeight,
            containerOffset: snap.containerOffset,
          };
        }
      } else if (typeof window !== "undefined") {
        const nextTop = Math.max(0, window.scrollY + aboveDelta);
        window.scrollTo({
          top: nextTop,
          left: window.scrollX,
          behavior: "instant" as ScrollBehavior,
        });
        scrollMetricsRef.current = {
          scrollTop: nextTop,
          viewportHeight: snap.viewportHeight,
          containerOffset: snap.containerOffset,
        };
      }
    } else {
      scrollMetricsRef.current = {
        scrollTop: snap.scrollTop,
        viewportHeight: snap.viewportHeight,
        containerOffset: snap.containerOffset,
      };
    }

    syncRange();
  }, [getScrollSnapshot, scrollMode, scrollContainerRef, syncRange]);

  const scheduleHeightUpdate = useCallback(
    (index: number, height: number) => {
      if (fixedItemHeightRef.current !== undefined || height <= 0) return;
      pendingHeightsRef.current.set(index, height);
      if (heightRafRef.current === null && typeof window !== "undefined") {
        heightRafRef.current = window.requestAnimationFrame(flushPendingHeights);
      }
    },
    [flushPendingHeights]
  );

  // Reset cached measurements & pagination locks when switching item context (e.g. post._id)
  useEffect(() => {
    pendingHeightsRef.current.clear();
    if (heightRafRef.current !== null) {
      cancelAnimationFrame(heightRafRef.current);
      heightRafRef.current = null;
    }
    itemHeightsRef.current = new Map();
    offsetsRef.current =
      fixedItemHeightRef.current === undefined
        ? buildOffsets(
            countRef.current,
            itemHeightsRef.current,
            estimatedItemHeightRef.current
          )
        : null;
    inFlightRef.current = false;
    awaitingUserScrollRef.current = false;
    settledScrollTopRef.current = 0;
    settledAtRef.current = 0;

    if (scrollMode === "container" && scrollContainerRef?.current) {
      scrollContainerRef.current.scrollTop = 0;
    }

    const snap = getScrollSnapshot();
    scrollMetricsRef.current = {
      scrollTop: snap.scrollTop,
      viewportHeight: snap.viewportHeight,
      containerOffset: snap.containerOffset,
    };
    syncRange();
  }, [resetKey, scrollMode, scrollContainerRef, getScrollSnapshot, syncRange]);

  // Single shared ResizeObserver for variable-height virtualized rows
  useEffect(() => {
    if (fixedItemHeight !== undefined || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const idx = Number(el.dataset.vIndex);
        if (!Number.isFinite(idx)) continue;
        const height =
          entry.borderBoxSize?.[0]?.blockSize ??
          el.getBoundingClientRect().height;
        if (height > 0) {
          scheduleHeightUpdate(idx, height);
        }
      }
    });

    observerRef.current = observer;
    indexToElRef.current.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
      observerRef.current = null;
      if (heightRafRef.current !== null) {
        cancelAnimationFrame(heightRafRef.current);
        heightRafRef.current = null;
      }
    };
  }, [fixedItemHeight, scheduleHeightUpdate]);

  const measureRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el || fixedItemHeight !== undefined) return;
      const idx = Number(el.dataset.vIndex);
      if (!Number.isFinite(idx)) return;

      const prevEl = indexToElRef.current.get(idx);
      if (prevEl && prevEl !== el) {
        observerRef.current?.unobserve(prevEl);
      }
      indexToElRef.current.set(idx, el);
      observerRef.current?.observe(el);

      const height = el.getBoundingClientRect().height;
      if (height > 0) {
        scheduleHeightUpdate(idx, height);
      }

      return () => {
        observerRef.current?.unobserve(el);
        if (indexToElRef.current.get(idx) === el) {
          indexToElRef.current.delete(idx);
        }
      };
    },
    [fixedItemHeight, scheduleHeightUpdate]
  );

  // Track loading transitions to enforce user scroll intent before next page fetch
  useEffect(() => {
    const wasLoading = prevLoadingRef.current;
    prevLoadingRef.current = loading;

    if (wasLoading && !loading) {
      inFlightRef.current = false;
      const snap = getScrollSnapshot();
      settledScrollTopRef.current = snap.scrollTop;
      settledAtRef.current = performance.now();
      if (requireScrollAfterFetchRef.current) {
        awaitingUserScrollRef.current = true;
      }
    } else if (!loading) {
      inFlightRef.current = false;
    }
  }, [loading, getScrollSnapshot]);

  // Trigger pagination safely inside rAF with anti-loop guards
  const tryLoadMore = useCallback(
    (
      snap: {
        scrollTop: number;
        viewportHeight: number;
        scrollHeight: number;
      },
      fromUserScroll: boolean
    ) => {
      if (
        !onNearEndRef.current ||
        !hasMoreRef.current ||
        loadingRef.current ||
        inFlightRef.current ||
        countRef.current === 0
      ) {
        return;
      }

      const remaining =
        snap.scrollHeight - (snap.scrollTop + snap.viewportHeight);
      if (remaining > thresholdRef.current) return;

      const notScrollableYet = snap.scrollHeight <= snap.viewportHeight + 40;

      if (awaitingUserScrollRef.current && !notScrollableYet) {
        if (!fromUserScroll) return;
        const elapsedSinceSettle = performance.now() - settledAtRef.current;
        const scrolledDownPastSettle =
          snap.scrollTop > settledScrollTopRef.current + 4;
        // Ignore synthetic scroll events fired right as skeleton/content settles
        if (elapsedSinceSettle < 140 && !scrolledDownPastSettle) return;
        if (!scrolledDownPastSettle && elapsedSinceSettle < 300) return;
        awaitingUserScrollRef.current = false;
      }

      inFlightRef.current = true;
      onNearEndRef.current();
      window.requestAnimationFrame(() => {
        if (!loadingRef.current) {
          inFlightRef.current = false;
        }
      });
    },
    []
  );

  // Sync offsets & visible range on count, estimatedItemHeight, fixedItemHeight, or overscan changes
  useEffect(() => {
    offsetsRef.current =
      fixedItemHeight === undefined
        ? buildOffsets(count, itemHeightsRef.current, estimatedItemHeight)
        : null;

    const rafId = window.requestAnimationFrame(() => {
      const snap = getScrollSnapshot();
      scrollMetricsRef.current = {
        scrollTop: snap.scrollTop,
        viewportHeight: snap.viewportHeight,
        containerOffset: snap.containerOffset,
      };
      syncRange();
      // Only auto-check fill if viewport isn't even scrollable yet
      if (snap.scrollHeight <= snap.viewportHeight + 40) {
        tryLoadMore(snap, false);
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    count,
    estimatedItemHeight,
    fixedItemHeight,
    overscan,
    getScrollSnapshot,
    syncRange,
    tryLoadMore,
  ]);

  // A container may replace its loading skeleton only when the first page arrives.
  const hasItems = count > 0;
  useEffect(() => {
    const target: Window | HTMLElement | null =
      scrollMode === "container" ? scrollContainerRef?.current ?? null : window;
    if (!target) return;

    let scrollRafId: number | null = null;
    let pendingFromScroll = false;

    const flushScroll = () => {
      scrollRafId = null;
      const fromUserScroll = pendingFromScroll;
      pendingFromScroll = false;

      const snap = getScrollSnapshot();
      scrollMetricsRef.current = {
        scrollTop: snap.scrollTop,
        viewportHeight: snap.viewportHeight,
        containerOffset: snap.containerOffset,
      };
      syncRange();

      if (fromUserScroll) {
        if (
          awaitingUserScrollRef.current &&
          snap.scrollTop < settledScrollTopRef.current - 20
        ) {
          awaitingUserScrollRef.current = false;
        }
        tryLoadMore(snap, true);
      }
    };

    const onScroll = () => {
      pendingFromScroll = true;
      if (scrollRafId === null) {
        scrollRafId = window.requestAnimationFrame(flushScroll);
      }
    };

    const onResize = () => {
      if (scrollRafId === null) {
        scrollRafId = window.requestAnimationFrame(flushScroll);
      }
    };

    target.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    let scrollerObserver: ResizeObserver | null = null;
    if (
      scrollMode === "container" &&
      scrollContainerRef?.current &&
      typeof ResizeObserver !== "undefined"
    ) {
      scrollerObserver = new ResizeObserver(onResize);
      scrollerObserver.observe(scrollContainerRef.current);
    }

    return () => {
      target.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      scrollerObserver?.disconnect();
      if (scrollRafId !== null) {
        cancelAnimationFrame(scrollRafId);
      }
    };
  }, [
    scrollMode,
    scrollContainerRef,
    getScrollSnapshot,
    syncRange,
    tryLoadMore,
    resetKey,
    hasItems,
  ]);

  const getItemOffset = useCallback(
    (index: number) => {
      if (index <= 0 || count <= 0) return 0;
      const clamped = Math.min(index, count - 1);
      if (fixedItemHeight !== undefined) {
        return clamped * fixedItemHeight;
      }
      return offsetsRef.current
        ? offsetsRef.current[clamped]
        : clamped * estimatedItemHeight;
    },
    [count, fixedItemHeight, estimatedItemHeight]
  );

  return {
    containerRef,
    measureRef,
    getItemOffset,
    ...range,
  };
}
