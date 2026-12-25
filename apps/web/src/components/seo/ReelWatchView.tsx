import Image from "next/image";
import Link from "next/link";
import type {
  PublicPostComment,
  PublicPostSeoData,
  PublicFeedPreviewItem,
} from "@/libs/PostSeo";
import { SITE_NAME } from "@/libs/Seo";
import { getCompatibleVideoUrl, getOptimizedImageUrl } from "@/utils/mediaUrl";
import { PublicContentGrid } from "./PublicContentGrid";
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

function AuthorLine({ reel }: { reel: PublicPostSeoData }) {
  const display = reel.author.fullName || reel.author.username;
  return (
    <div className={styles.authorRow}>
      {reel.author.profilePicture ? (
        <Image
          src={reel.author.profilePicture}
          alt={display}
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
          href={`/${encodeURIComponent(reel.author.username)}`}
          className={styles.authorLink}
        >
          {display} (@{reel.author.username})
        </Link>
        {reel.author.checkMark ? (
          <span className={styles.verifiedBadge}>Đã xác minh</span>
        ) : null}
      </div>
    </div>
  );
}

export function CommentList({ comments }: { comments?: PublicPostComment[] }) {
  if (!comments || comments.length === 0) return null;
  return (
    <ul className={styles.commentList} aria-label="Bình luận">
      {comments.map((comment, idx) => (
        <li key={`${comment.authorUsername || "c"}-${idx}`} className={styles.commentItem}>
          <div className={styles.commentHeader}>
            {comment.authorUsername ? (
              <Link
                href={`/${encodeURIComponent(comment.authorUsername)}`}
                className={styles.commentAuthor}
              >
                {comment.authorName}
              </Link>
            ) : (
              <span className={styles.commentAuthor}>{comment.authorName}</span>
            )}
            {comment.datePublished ? (
              <span className={styles.commentDate}>{formatDate(comment.datePublished)}</span>
            ) : null}
          </div>
          <p className={styles.commentText}>{comment.text}</p>
        </li>
      ))}
    </ul>
  );
}

export interface ReelWatchViewProps {
  reel: PublicPostSeoData;
  related: PublicFeedPreviewItem[];
  canonicalPath: string;
}

export function ReelWatchView({ reel, related, canonicalPath }: ReelWatchViewProps) {
  const videoSrc = getCompatibleVideoUrl(reel.videoUrl || reel.fileUrl);
  const displayName = reel.author.fullName || reel.author.username;
  return (
    <div className={styles.watchPage}>
      <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
        <Link href="/">Trang chủ</Link>
        <span aria-hidden="true">/</span>
        <Link href="/reels">Reels</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">@{reel.author.username}</span>
      </nav>

      <article className={styles.watchArticle} aria-labelledby="reel-watch-title">
        <div className={styles.reelStage}>
          <div className={styles.videoColumn}>
            {videoSrc ? (
              <video
                className={styles.video}
                controls
                playsInline
                preload="metadata"
                poster={reel.thumbnailUrl ? getOptimizedImageUrl(reel.thumbnailUrl, 720, "thumb") : undefined}
                src={videoSrc}
              >
                Trình duyệt của bạn không hỗ trợ phát video.
              </video>
            ) : reel.thumbnailUrl ? (
              <Image
                src={reel.thumbnailUrl}
                alt={reel.caption || `Reel của @${reel.author.username}`}
                width={720}
                height={1280}
                unoptimized
                className={styles.video}
              />
            ) : (
              <div className={styles.videoFallback} aria-hidden="true" />
            )}
          </div>

          <div className={styles.infoColumn}>
            <AuthorLine reel={reel} />
            <h1 id="reel-watch-title" className={styles.title}>
              {reel.caption || `Video Reels của ${displayName}`}
            </h1>
            <p className={styles.stats}>
              {formatCount(reel.likesCount)} lượt thích • {formatCount(reel.commentsCount)} bình luận
              {reel.duration ? ` • ${Math.round(reel.duration)} giây` : ""}
            </p>
            {reel.createdAt ? (
              <p className={styles.date}>Đăng ngày {formatDate(reel.createdAt)}</p>
            ) : null}

            <section className={styles.commentsBlock} aria-label="Bình luận nổi bật">
              <h2 className={styles.sectionHeading}>Bình luận</h2>
              {reel.comments && reel.comments.length > 0 ? (
                <CommentList comments={reel.comments} />
              ) : (
                <p className={styles.muted}>
                  Chưa có bình luận nào được hiển thị. Đăng nhập để xem toàn bộ hội thoại.
                </p>
              )}
            </section>

            <div className={styles.ctaLinks}>
              <Link href={`/${encodeURIComponent(reel.author.username)}`} className={styles.ctaButton}>
                Xem trang cá nhân @{reel.author.username}
              </Link>
              <Link href="/reels" className={styles.ctaButton}>
                Xem thêm video Reels
              </Link>
            </div>
          </div>
        </div>
      </article>

      {related.length > 0 ? (
        <PublicContentGrid
          title="Video Reels liên quan"
          intro={`Những video ngắn khác đang được xem nhiều trên ${SITE_NAME}.`}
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
