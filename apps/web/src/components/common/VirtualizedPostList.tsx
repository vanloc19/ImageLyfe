"use client";

import { useMemo } from "react";
import { useVirtualizer } from "@/hooks/useVirtualizer";

interface VirtualizedPostListProps<T extends { _id?: string | number }> {
  posts: T[];
  renderPost: (post: T, index: number) => React.ReactNode;
  itemHeight?: number;
  overscan?: number;
  onLoadMore?: () => void;
  loading?: boolean;
  hasMore?: boolean;
  renderSkeleton?: (index: number) => React.ReactNode;
}

export default function VirtualizedPostList<
  T extends { _id?: string | number }
>({
  posts,
  renderPost,
  itemHeight = 600,
  overscan = 3,
  onLoadMore,
  loading = false,
  hasMore = true,
}: VirtualizedPostListProps<T>) {
  const { containerRef, measureRef, startIndex, endIndex, offsetY, totalHeight } =
    useVirtualizer({
      count: posts.length,
      estimatedItemHeight: itemHeight,
      overscan,
      scrollMode: "window",
      onNearEnd: onLoadMore,
      nearEndThreshold: 1000,
      hasMore,
      loading,
      requireScrollAfterFetch: true,
    });

  const visibleItems = useMemo(
    () => (endIndex >= startIndex ? posts.slice(startIndex, endIndex + 1) : []),
    [posts, startIndex, endIndex]
  );

  return (
    <div
      ref={containerRef}
      style={{
        height: totalHeight,
        position: "relative",
        width: "100%",
        overflowAnchor: "none",
      }}
    >
      <div
        style={{
          transform: `translate3d(0, ${offsetY}px, 0)`,
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          willChange: "transform",
        }}
      >
        {visibleItems.map((post, i) => {
          const actualIndex = startIndex + i;
          return (
            <div
              key={post._id ?? actualIndex}
              data-v-index={actualIndex}
              ref={measureRef}
              style={{
                width: "100%",
              }}
            >
              {renderPost(post, actualIndex)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
