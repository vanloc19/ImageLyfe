"use client";

import styles from "@/components/post/PostModal.module.scss";
import { Post } from "@/types/Home";
import { CSSProperties, useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useCount } from "@/hooks/useCount";
import { GoHeart, GoHeartFill } from "react-icons/go";
import { IoBookmark, IoBookmarkOutline } from "react-icons/io5";
import { socketService } from "@/libs/SocketClient";
import {
  hydrateSavedPostIds,
  isPostSaved,
  subscribeSavedPosts,
  toggleSavePost,
} from "@/services/PostService";
import { useUser } from "@/hooks/useUser";
import { hasClientAuthSession } from "@/utils/authSession";

interface InteractionButtonProps {
  post: Post;
  style?: CSSProperties;
  onClick?: (e: React.MouseEvent<HTMLButtonElement | HTMLDivElement>) => void;
  TotalHeart?: number;
  TotalComment?: number;
  isLiked?: boolean;
  onLikeRealtime?: (postId: string, isLike: boolean) => void;
}

export default function InteractionButton({
  post,
  style,
  onClick,
  TotalHeart,
  TotalComment,
  isLiked,
  onLikeRealtime,
}: InteractionButtonProps) {
  const { format } = useCount();
  const { user } = useUser();
  const router = useRouter();
  const [liked, setLiked] = useState(Boolean(isLiked));
  const [totalLikes, setTotalLikes] = useState(TotalHeart || 0);
  const [saved, setSaved] = useState<boolean>(() => isPostSaved(post._id));

  // Hydrate saved IDs from authenticated user once available
  useEffect(() => {
    const userSaved = (user as { savedPosts?: string[] } | null)?.savedPosts;
    if (Array.isArray(userSaved)) {
      hydrateSavedPostIds(userSaved);
    }
  }, [user]);

  useEffect(() => {
    setSaved(isPostSaved(post._id));
    return subscribeSavedPosts(() => {
      setSaved(isPostSaved(post._id));
    });
  }, [post._id]);

  useEffect(() => {
    const handlePostLiked = (data: {
      postId: string;
      userId: string;
      isLike: boolean;
      totalLikes: number;
    }) => {
      if (data.postId === post._id) {
        setTotalLikes(data.totalLikes);
        if (data.userId === user?._id) setLiked(data.isLike);
      }
    };
    socketService.onPostLiked(handlePostLiked);
    return () => socketService.offPostLiked(handlePostLiked);
  }, [post._id, user?._id]);

  useEffect(() => {
    setLiked(Boolean(isLiked));
    setTotalLikes(TotalHeart || 0);
  }, [isLiked, TotalHeart]);

  const handleLike = useCallback(() => {
    if (!user?._id && !hasClientAuthSession()) {
      router.push("/accounts/login");
      return;
    }
    if (!user?._id) return;
    if (liked) {
      setLiked(false);
      setTotalLikes((prev) => Math.max(prev - 1, 0));
      onLikeRealtime?.(post._id, false);
    } else {
      setLiked(true);
      setTotalLikes((prev) => prev + 1);
      onLikeRealtime?.(post._id, true);
    }
    socketService.emitPostLike({ postId: post._id, userId: user._id });
  }, [post._id, user?._id, liked, onLikeRealtime, router]);

  const handleSave = useCallback(() => {
    if (!user?._id && !hasClientAuthSession()) {
      router.push("/accounts/login");
      return;
    }
    if (!user?._id) return;
    void toggleSavePost(post._id).catch(() => {
      // Optimistic state rolls back automatically in toggleSavePost
    });
  }, [post._id, user?._id, router]);

  return (
    <div className={styles.interactionBar} style={{ width: "100%", ...style }}>
      <div className={styles.leftButtons}>
        <button
          type="button"
          className={styles.actionButton}
          onClick={handleLike}
          aria-label={liked ? "Bỏ thích" : "Thích"}
        >
          {liked ? (
            <GoHeartFill size={24} style={{ color: "#ff3040" }} />
          ) : (
            <GoHeart size={24} />
          )}
          <span className={styles.count}>{format(totalLikes)}</span>
        </button>
        <button
          type="button"
          className={styles.actionButton}
          onClick={onClick}
          aria-label="Bình luận"
        >
          <svg
            width={24}
            height={24}
            viewBox="0 0 24 25"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M20.6561 17.4299C21.8712 15.328 22.2796 12.8556 21.8049 10.4746C21.3302 8.0936 20.0049 5.96685 18.0766 4.49166C16.1483 3.01647 13.7489 2.29374 11.3266 2.45849C8.90437 2.62324 6.62493 3.66419 4.91414 5.3869C3.20335 7.1096 2.17823 9.39621 2.0303 11.8196C1.88236 14.2429 2.62173 16.6372 4.11026 18.5552C5.5988 20.4732 7.7347 21.7837 10.1189 22.2419C12.5032 22.7001 14.9727 22.2746 17.0661 21.0449L22.0001 22.4219L20.6561 17.4299Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
          {typeof TotalComment === "number" && TotalComment > 0 && (
            <span className={styles.count}>{format(TotalComment)}</span>
          )}
        </button>
      </div>
      <button
        type="button"
        className={styles.actionButton}
        aria-label={saved ? "Bỏ lưu" : "Lưu"}
        aria-pressed={saved}
        onClick={handleSave}
      >
        {saved ? <IoBookmark size={24} /> : <IoBookmarkOutline size={24} />}
      </button>
    </div>
  );
}
