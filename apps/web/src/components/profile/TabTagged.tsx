"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Clapperboard, ContactRound, Copy } from "lucide-react";
import styles from "./ProfileTabs.module.scss";
import { usePost } from "@/hooks/usePost";
import PostModal from "@/components/post/PostModal";
import { getTaggedPosts } from "@/services/PostService";
import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import type { Post } from "@/types/Home";
import type { User } from "@/types/User";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { getSessionUserId } from "@/utils/authSession";

type TaggedGridPost = Post & {
  posterUrl?: string;
  commentCount?: number;
  engagement?: { likes?: number; comments?: number };
};

function getLikeCount(post: TaggedGridPost): number {
  if (typeof post.totalLikes === "number") return post.totalLikes;
  if (typeof post.engagement?.likes === "number") return post.engagement.likes;
  if (Array.isArray(post.likes)) return post.likes.length;
  return 0;
}

function getCommentCount(post: TaggedGridPost): number {
  if (typeof post.totalComments === "number") return post.totalComments;
  if (typeof post.engagement?.comments === "number") {
    return post.engagement.comments;
  }
  if (typeof post.commentCount === "number") return post.commentCount;
  return 0;
}

// Last result per viewer and profile, so reopening the tab needs no skeleton.
const taggedCache = new Map<string, TaggedGridPost[]>();

export default function TabTagged({ user }: { user?: User }) {
  const {
    selectedPost,
    isModalOpen,
    handlePostClick,
    setIsModalOpen,
  } = usePost();
  const identifier = user?._id || user?.username || "";
  const cacheKey = `${getSessionUserId() || ""}:${identifier}`;
  const cached = taggedCache.get(cacheKey);
  const [posts, setPosts] = useState<TaggedGridPost[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const showSkeleton = useDelayedLoading(loading, 300);
  const [loadingPostId, setLoadingPostId] = useState<string | null>(null);

  useEffect(() => {
    if (!identifier) {
      setPosts([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    void getTaggedPosts(identifier)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.posts)) {
          taggedCache.set(cacheKey, res.posts);
          setPosts(res.posts);
        }
      })
      .catch(() => {
        // Keep whatever is already on screen.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [identifier, cacheKey]);

  const handleClick = async (postId: string) => {
    setLoadingPostId(postId);
    try {
      await handlePostClick(postId);
    } finally {
      setLoadingPostId(null);
    }
  };

  return (
    <div className="min-h-[300px]">
      {loading ? (
        showSkeleton && (
          <div className={styles.postGrid}>
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className={`${styles.postTile} ${styles.skeletonTile} ig-skeleton`} />
            ))}
          </div>
        )
      ) : posts.length === 0 ? (
        <div className="flex flex-col justify-center items-center text-center p-10">
          <div className="text-[var(--ig-secondary-text)] mb-4">
            <ContactRound size={46} />
          </div>
          <h2 className="text-ig-title font-semibold text-[var(--ig-primary-text)]">
            Ảnh có mặt bạn
          </h2>
          <p className="text-[var(--ig-secondary-text)] mt-1 max-w-sm">
            Khi mọi người gắn thẻ bạn trong ảnh hoặc video, những bài viết đó sẽ
            xuất hiện tại đây.
          </p>
        </div>
      ) : (
        <div className={styles.postGrid}>
          {posts.map((post) => {
            const isVideo = post.type === "video";
            const thumbUrl = isVideo
              ? getVideoPosterUrl(post.fileUrl, post.posterUrl)
              : post.fileUrl;
            const likesCount = getLikeCount(post);
            const commentsCount = getCommentCount(post);

            return (
              <button
                type="button"
                aria-label={`Mở bài viết được gắn thẻ: ${
                  post.caption || "Ảnh hoặc video"
                }`}
                key={post._id}
                className={`${styles.postTile} select-none cursor-pointer`}
                onClick={() => handleClick(post._id)}
              >
                {isVideo && !thumbUrl ? (
                  <video
                    src={getCompatibleVideoUrl(post.fileUrl)}
                    className="w-full h-full object-cover"
                    muted
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  <Image
                    src={thumbUrl || post.fileUrl}
                    alt={post.caption || "Bài viết được gắn thẻ"}
                    className="w-full h-full object-cover"
                    width={320}
                    height={320}
                  />
                )}
                {isVideo ? (
                  <div className="absolute top-2.5 right-2.5 z-[1] text-white drop-shadow">
                    <Clapperboard size={18} />
                  </div>
                ) : (post.media?.length ?? 0) > 1 ? (
                  <div className="absolute top-2.5 right-2.5 z-[1] text-white drop-shadow">
                    <Copy size={18} />
                  </div>
                ) : null}

                <div className={styles.tileHoverOverlay} aria-hidden="true">
                  <span className={styles.tileStat}>
                    <svg
                      viewBox="0 0 24 24"
                      width="19"
                      height="19"
                      fill="currentColor"
                    >
                      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                    </svg>
                    <span>{likesCount.toLocaleString("vi-VN")}</span>
                  </span>
                  <span className={styles.tileStat}>
                    <svg
                      viewBox="0 0 24 24"
                      width="19"
                      height="19"
                      fill="currentColor"
                    >
                      <path d="M20.656 17.008a9.993 9.993 0 1 0-3.59 3.615L22 22Z" />
                    </svg>
                    <span>{commentsCount.toLocaleString("vi-VN")}</span>
                  </span>
                </div>

                {loadingPostId === post._id && (
                  <div className="absolute inset-0 z-[3] bg-black/60 flex items-center justify-center">
                    <div className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {isModalOpen && selectedPost && (
        <PostModal post={selectedPost} onClose={() => setIsModalOpen(false)} />
      )}
    </div>
  );
}
