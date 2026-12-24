import Image from "next/image";
import Link from "next/link";
import type {
  PublicPostSeoData,
  PublicFeedPreviewItem,
} from "@/libs/PostSeo";
import { SITE_NAME } from "@/libs/Seo";
import { getCompatibleVideoUrl, getOptimizedImageUrl } from "@/utils/mediaUrl";
import { PublicContentGrid } from "./PublicContentGrid";
import { CommentList } from "./ReelWatchView";
import styles from "./WatchView.module.scss";

function formatCount(value: number): string {
  return Number(value || 0).toLocaleString("vi-VN");
}

function formatDate(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export interface PostWatchViewProps {
  post: PublicPostSeoData;
  related: PublicFeedPreviewItem[];
  canonicalPath: string;
}

export function PostWatchView({ post, related, canonicalPath }: PostWatchViewProps) {
  const displayName = post.author.fullName || post.author.username;
  const media = post.images.length > 0 ? post.images : post.thumbnailUrl ? [post.thumbnailUrl] : [];

  return (
    <div className={styles.watchPage}>
      <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
        <Link href="/">Trang chủ</Link>
        <span aria-hidden="true">/</span>
        <Link href="/posts">Bài viết</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">@{post.author.username}</span>
      </nav>

      <article className={styles.watchArticle} aria-labelledby="post-watch-title">
        <div className={styles.postStage}>
          <div className={styles.mediaColumn}>
            {post.type === "video" && (post.videoUrl || post.fileUrl) ? (
              <video
                className={styles.video}
                controls
                playsInline
                preload="metadata"
                poster={post.thumbnailUrl ? getOptimizedImageUrl(post.thumbnailUrl, 720, "thumb") : undefined}
                src={getCompatibleVideoUrl(post.videoUrl || post.fileUrl)}
              >
                Trình duyệt của bạn không hỗ trợ phát video.
              </video>
            ) : media.length > 0 ? (
              <div className={styles.imageStack}>
                {media.slice(0, 6).map((url, idx) => (
                  <Image
                    key={`${url}-${idx}`}
                    src={url}
                    alt={`${post.caption || `Bài viết của @${post.author.username}`} — ảnh ${idx + 1}`}
                    width={800}
                    height={800}
                    unoptimized
                    className={styles.postImage}
                  />
                ))}
              </div>
            ) : (
              <div className={styles.videoFallback} aria-hidden="true" />
            )}
          </div>

          <div className={styles.infoColumn}>
            <div className={styles.authorRow}>
              {post.author.profilePicture ? (
                <Image
                  src={post.author.profilePicture}
                  alt={displayName}
                  width={40}
                  height={40}
                  unoptimized
                  className={styles.avatar}
                />
              ) : (
                <span className={styles.avatarFallback} aria-hidden="true" />
              )}
              <div className={styles.authorMeta}>
                <Link
                  href={`/${encodeURIComponent(post.author.username)}`}
                  className={styles.authorLink}
                >
                  {displayName} (@{post.author.username})
                </Link>
                {post.author.checkMark ? (
                  <span className={styles.verifiedBadge}>Đã xác minh</span>
                ) : null}
              </div>
            </div>

            <h1 id="post-watch-title" className={styles.title}>
              {post.caption || `Bài viết của ${displayName}`}
            </h1>
            <p className={styles.stats}>
              {formatCount(post.likesCount)} lượt thích • {formatCount(post.commentsCount)} bình luận
            </p>
            {post.createdAt ? (
              <p className={styles.date}>Đăng ngày {formatDate(post.createdAt)}</p>
            ) : null}

            <section className={styles.commentsBlock} aria-label="Bình luận nổi bật">
              <h2 className={styles.sectionHeading}>Bình luận</h2>
              {post.comments && post.comments.length > 0 ? (
                <CommentList comments={post.comments} />
              ) : (
                <p className={styles.muted}>
                  Chưa có bình luận nào được hiển thị. Đăng nhập để xem toàn bộ hội thoại.
                </p>
              )}
            </section>

            <div className={styles.ctaLinks}>
              <Link
                href={`/${encodeURIComponent(post.author.username)}`}
                className={styles.ctaButton}
              >
                Xem trang cá nhân @{post.author.username}
              </Link>
              <Link href="/posts" className={styles.ctaButton}>
                Xem thêm bài viết công khai
              </Link>
            </div>
          </div>
        </div>
      </article>

      {related.length > 0 ? (
        <PublicContentGrid
          title="Bài viết liên quan"
          intro={`Nội dung công khai khác trên ${SITE_NAME}.`}
          items={related}
          compact
        />
      ) : null}
      <p className={styles.canonicalHint}>
        Trang gốc: <Link href={canonicalPath}>{canonicalPath}</Link>
      </p>
    </div>
  );
}
