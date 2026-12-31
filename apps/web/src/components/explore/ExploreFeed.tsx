"use client";

import { createPortal } from "react-dom";
import ReelsView from "@/components/reels/ReelsView";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import type { Post } from "@/types/Home";

interface ExploreFeedProps {
  posts: Post[];
  onClose: () => void;
  onNearEnd: () => void;
  onLike: (postId: string, isLike: boolean) => void;
  onDeleted: (postId: string) => void;
}

/** Mobile: full-screen vertical viewer starting at the tapped Explore post. */
export default function ExploreFeed({
  posts,
  onClose,
  onNearEnd,
  onLike,
  onDeleted,
}: ExploreFeedProps) {
  useBodyScrollLock(true);

  return createPortal(
    <ReelsView
      externalPosts={posts}
      onExternalNearEnd={onNearEnd}
      onExternalLike={onLike}
      onExternalDelete={onDeleted}
      onBack={onClose}
    />,
    document.body,
  );
}
