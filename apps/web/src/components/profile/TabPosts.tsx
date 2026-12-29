import styles from "./ProfileTabs.module.scss";
import { usePost } from "@/hooks/usePost";
import Image from "next/image";
import { Camera, Clapperboard, Copy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { User } from "@/types/User";
import PostModal from "@/components/post/PostModal";
import { useUploads, enqueue, backgroundUpload, type UploadJob } from '@/upload/engine';
import { postProgress } from '@/upload/policy';
import { getVideoPosterUrl, getCompatibleVideoUrl, getOptimizedImageUrl } from "@/utils/mediaUrl";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { POST_CREATED_EVENT } from "@/contexts/PostContext";
import { socketService } from "@/libs/SocketClient";
import type { Post } from "@/types/Home";
import { readSWR, writeSWR } from "@/utils/fastCache";
import {
  fetchAndCacheProfilePosts,
  getProfilePostsCacheKey,
  PROFILE_POSTS_TTL_MS,
} from "@/utils/profilePrefetch";

type GridPost = {
  clientRequestId?: string;
  _id: string;
  fileUrl: string;
  posterUrl?: string;
  type?: "image" | "video";
  caption?: string;
  media?: { url: string; type?: "image" | "video" }[];
  totalLikes?: number;
  likes?: number | unknown[];
  totalComments?: number;
  commentCount?: number;
  engagement?: {
    likes?: number;
    comments?: number;
  };
};

function getGridLikeCount(post: GridPost): number {
  if (typeof post.totalLikes === "number") return post.totalLikes;
  if (typeof post.engagement?.likes === "number") return post.engagement.likes;
  if (typeof post.likes === "number") return post.likes;
  if (Array.isArray(post.likes)) return post.likes.length;
  return 0;
}

function getGridCommentCount(post: GridPost): number {
  if (typeof post.totalComments === "number") return post.totalComments;
  if (typeof post.engagement?.comments === "number") {
    return post.engagement.comments;
  }
  if (typeof post.commentCount === "number") return post.commentCount;
  return 0;
}

function formatGridStat(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")}M`;
  }
  if (value >= 10_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")}K`;
  }
  return value.toLocaleString("vi-VN");
}

const PostSkeleton = () => <div className={`${styles.postTile} ig-skeleton`} />;

function readCachedUserPosts(
  user: User,
): { data: GridPost[]; isFresh: boolean } | undefined {
  const keys = [user?.username, user?._id].filter(Boolean) as string[];
  for (const k of keys) {
    const hit = readSWR<GridPost[]>(
      getProfilePostsCacheKey(k),
      PROFILE_POSTS_TTL_MS,
    );
    if (hit && Array.isArray(hit.data)) {
      return { data: hit.data, isFresh: hit.isFresh };
    }
  }
  return undefined;
}

function PendingTile({job}: {job: UploadJob}) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!job.preview) return;
    const url = URL.createObjectURL(job.preview);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [job.preview]);
  const retry = () => { if (job.error) backgroundUpload('post', [enqueue(job)], undefined, [job.id]); };
  return <div className={styles.postTile} role={job.error ? 'button' : 'status'} tabIndex={job.error ? 0 : undefined}
    onClick={retry} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') retry(); }}
    aria-label={job.error || 'Bài viết của bạn đang tải lên'}>
    {src && <Image src={src} alt="" fill unoptimized style={{objectFit:'cover',filter:'blur(6px) brightness(0.56)'}} />}
    <span className={`absolute inset-0 flex items-center justify-center text-white text-center ${job.error ? '' : 'ig-skeleton-vertical'}`}>
      {job.error ? <span className={styles.pendingLabel}>{job.error} Chạm để thử lại.</span> : (
        <span className={styles.pendingPercent}>{postProgress(job)}</span>
      )}
    </span>
  </div>;
}

export default function TabPosts({ user }: { user: User }) {
  const jobs = useUploads(state => state.jobs);
  const cacheKey = user?.username || user?._id || "";
  const cachedPostsHit = cacheKey ? readCachedUserPosts(user) : undefined;

  const {
    selectedPost,
    isModalOpen,
    handlePostClick,
    setIsModalOpen,
    setSelectedPost,
  } = usePost();
  const [posts, setPosts] = useState<GridPost[]>(cachedPostsHit?.data || []);
  const [isLoading, setIsLoading] = useState(!cachedPostsHit);
  const [loadingPostId, setLoadingPostId] = useState<string | null>(null);
  const showSkeleton = useDelayedLoading(isLoading && posts.length === 0, 180);

  // A profile read can finish after a create ACK or deletion. Keep those changes scoped to this profile.
  const changes = useMemo(() => {
    const updates = new Map<string, GridPost | null>();
    function reconcilePosts(rows: GridPost[]) {
      if (!updates.size) return rows;
      const added = Array.from(updates.values()).filter((p): p is GridPost => !!p).reverse();
      const next = [...added, ...rows.filter(p => !updates.has(p._id))];
      return next;
    }
    return { updates, reconcilePosts, profile: user._id || cacheKey };
  }, [cacheKey, user._id]);
  useEffect(() => {
    if (isLoading || !changes.updates.size) return;
    for (const key of [cacheKey, user._id]) {
      if (key) writeSWR(getProfilePostsCacheKey(key), posts);
    }
    window.dispatchEvent(new CustomEvent('ig-profile-post-count', {
      detail: { profile: changes.profile, count: posts.length },
    }));
  }, [posts, changes, cacheKey, user._id, isLoading]);
  const expectedCount = user?.posts?.length ?? 0;
  const pending = jobs.filter(job => job.ownerId === user?._id && job.purpose === 'post' &&
    !posts.some(post => post.clientRequestId === job.id));

  useEffect(() => {
    let cancelled = false;
    const existing = cacheKey ? readCachedUserPosts(user) : undefined;
    if (existing) {
      setPosts(existing.data);
      setIsLoading(false);
      if (existing.isFresh) return;
    } else {
      setIsLoading(true);
    }

    const fetchPosts = async () => {
      try {
        const list = await fetchAndCacheProfilePosts<GridPost>({
          userId: user._id,
          username: user.username,
        });
        if (!cancelled) {
          setPosts(changes.reconcilePosts(list));
        }
      } catch {
        // handled silently
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    if (user?._id || user?.username) {
      fetchPosts();
    } else {
      setIsLoading(false);
    }

    return () => {
      cancelled = true;
    };
  }, [cacheKey, user, changes]);

  // Realtime prepend newly created posts belonging to this profile without page reload
  useEffect(() => {
    const maybePrepend = (incoming?: Post) => {
      if (!incoming?._id) return;
      const authorId =
        typeof incoming.author === "object"
          ? incoming.author?._id
          : String(incoming.author || "");
      const authorUsername =
        typeof incoming.author === "object" ? incoming.author?.username : "";

      const belongsHere =
        (user?._id && authorId && String(authorId) === String(user._id)) ||
        (user?.username &&
          authorUsername &&
          authorUsername.toLowerCase() === user.username.toLowerCase());
      if (!belongsHere) return;

      const gridItem: GridPost = {
        _id: incoming._id,
        fileUrl: incoming.fileUrl,
        clientRequestId: (incoming as GridPost).clientRequestId,
        posterUrl: incoming.posterUrl || incoming.media?.[0]?.posterUrl,
        type: incoming.type === "video" ? "video" : "image",
        caption: incoming.caption,
        media: incoming.media,
      };
      if (changes.updates.has(gridItem._id)) return;
      changes.updates.set(gridItem._id, gridItem);
      setPosts(changes.reconcilePosts);
    };
    const onDeleted = (evt: Event) => {
      const id = (evt as CustomEvent<string>).detail;
      changes.updates.set(id, null);
      setPosts(changes.reconcilePosts);
    };

    const onLocalCreated = (evt: Event) => {
      maybePrepend((evt as CustomEvent<Post>).detail);
    };
    const onSocketCreated = (data: { post: Record<string, unknown> }) => {
      maybePrepend(data?.post as unknown as Post);
    };

    window.addEventListener(POST_CREATED_EVENT, onLocalCreated);
    window.addEventListener('ig-post-deleted', onDeleted);
    socketService.onPostCreated(onSocketCreated);
    return () => {
      window.removeEventListener(POST_CREATED_EVENT, onLocalCreated);
      window.removeEventListener('ig-post-deleted', onDeleted);
      socketService.offPostCreated(onSocketCreated);
    };
  }, [changes, user?._id, user?.username]);

  const handleClick = async (postId: string) => {
    setLoadingPostId(postId);
    await handlePostClick(postId);
    setLoadingPostId(null);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedPost(null);
  };

  return (
    <div className="min-h-[300px]">
      {isLoading && !pending.length ? (
        showSkeleton && expectedCount > 0 ? (
          <div className={styles.postGrid}>
            {Array.from({ length: Math.min(expectedCount, 9) }).map(
              (_, index) => (
                <PostSkeleton key={index} />
              ),
            )}
          </div>
        ) : expectedCount === 0 ? (
          <div className="flex flex-col justify-center items-center text-center p-10">
            <div className="text-[var(--ig-secondary-text)] mb-4">
              <Camera size={50} />
            </div>
            <h2 className="text-ig-title font-semibold text-[var(--ig-primary-text)]">
              Chưa có bài viết
            </h2>
            <p className="text-[var(--ig-secondary-text)]">
              Khi người dùng chia sẻ ảnh hoặc video, bài viết sẽ hiển thị tại
              đây
            </p>
          </div>
        ) : null
      ) : posts.length === 0 && !pending.length ? (
        <div className="flex flex-col justify-center items-center text-center p-10">
          <div className="text-[var(--ig-secondary-text)] mb-4">
            <Camera size={50} />
          </div>
          <h2 className="text-ig-title font-semibold text-[var(--ig-primary-text)]">
            Chưa có bài viết
          </h2>
          <p className="text-[var(--ig-secondary-text)]">
            Khi người dùng chia sẻ ảnh hoặc video, bài viết sẽ hiển thị tại đây
          </p>
        </div>
      ) : (
        <div className={styles.postGrid}>
          {pending.map(job => <PendingTile key={job.id} job={job} />)}
          {posts.map((post) => {
            const isVideo = post.type === "video";
            const thumbUrl = isVideo
              ? getVideoPosterUrl(post.fileUrl, post.posterUrl)
              : post.fileUrl;
            const likesCount = getGridLikeCount(post);
            const commentsCount = getGridCommentCount(post);

            return (
              <button
                type="button"
                aria-label={`Mở bài viết: ${post.caption || "Ảnh hoặc video"}`}
                key={post._id}
                className={`${styles.postTile} select-none`}
                onContextMenu={(event) => event.preventDefault()}
                onDragStart={(event) => event.preventDefault()}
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
                    src={getOptimizedImageUrl(thumbUrl || post.fileUrl, undefined, 'thumb')}
                    alt={post.caption || "Post"}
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
                  <div
                    className="absolute top-2.5 right-2.5 z-[1] text-white drop-shadow"
                    aria-label={`${post.media?.length} ảnh`}
                  >
                    <Copy size={18} />
                  </div>
                ) : null}

                {/* ImageLyfehover overlay showing likes & comments */}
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
                    <span>{formatGridStat(likesCount)}</span>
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
                    <span>{formatGridStat(commentsCount)}</span>
                  </span>
                </div>

                {loadingPostId === post._id && (
                  <div className="absolute inset-0 z-[3] bg-black/60 flex items-center justify-center">
                    <div className="w-7 h-7 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {isModalOpen && selectedPost && (
        <PostModal post={selectedPost} onClose={handleCloseModal} />
      )}
    </div>
  );
}
