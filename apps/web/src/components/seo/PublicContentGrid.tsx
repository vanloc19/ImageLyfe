import Image from "next/image";
import Link from "next/link";
import type { PublicFeedPreviewItem } from "@/libs/PostSeo";
import type { PublicProfileDirectoryItem } from "@/libs/PostSeo";
import styles from "./PublicContentGrid.module.scss";

function postHref(item: PublicFeedPreviewItem): string {
  return item.type === "video"
    ? `/reels/${encodeURIComponent(item._id)}`
    : `/post/${encodeURIComponent(item._id)}`;
}

function shortCaption(text: string | undefined, fallback: string): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > 90 ? `${clean.slice(0, 88).trim()}…` : clean;
}

export interface PublicContentGridProps {
  title: string;
  intro?: string;
  items: PublicFeedPreviewItem[];
  emptyText?: string;
  /** Optional "Xem thêm" pagination links (SSR crawl path). */
  moreHref?: string;
  moreLabel?: string;
  /** Numbered page links rendered directly on the page (keeps sitemap URLs <=2 clicks). */
  pagination?: { current: number; totalPages: number; buildHref: (page: number) => string };
  /** Related list variant (more compact). */
  compact?: boolean;
}

export function PublicContentGrid({
  title,
  intro,
  items,
  emptyText = "Chưa có nội dung công khai.",
  moreHref,
  moreLabel = "Xem thêm",
  pagination,
  compact = false,
}: PublicContentGridProps) {
  const Heading = pagination ? "h1" : "h2";
  return (
    <section
      className={`${styles.section} ${compact ? styles.compact : ""}`}
      aria-labelledby="public-content-grid-title"
    >
      <div className={styles.header}>
        <Heading id="public-content-grid-title" className={styles.title}>
          {title}
        </Heading>
        {intro ? <p className={styles.intro}>{intro}</p> : null}
      </div>

      {items.length === 0 ? (
        <p className={styles.empty}>{emptyText}</p>
      ) : (
        <ul className={styles.grid}>
          {items.map((item) => (
            <li key={`${item.type}-${item._id}`} className={styles.card}>
              <Link href={postHref(item)} className={styles.thumbLink}>
                {item.thumbnailUrl ? (
                  <Image
                    src={item.thumbnailUrl}
                    alt={shortCaption(item.caption, `Bài viết của @${item.authorUsername}`)}
                    width={400}
                    height={400}
                    unoptimized
                    className={styles.thumb}
                  />
                ) : (
                  <span className={styles.thumbFallback} aria-hidden="true" />
                )}
                {item.type === "video" ? (
                  <span className={styles.badge}>Reels</span>
                ) : null}
              </Link>
              <div className={styles.meta}>
                <Link href={postHref(item)} className={styles.caption}>
                  {shortCaption(item.caption, `Bài viết của @${item.authorUsername}`)}
                </Link>
                <Link
                  href={`/${encodeURIComponent(item.authorUsername)}`}
                  className={styles.author}
                >
                  @{item.authorUsername}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 ? (
        <DirectoryPagination {...pagination} />
      ) : moreHref ? (
        <div className={styles.moreWrap}>
          <Link href={moreHref} className={styles.moreLink}>
            {moreLabel}
          </Link>
        </div>
      ) : null}
    </section>
  );
}

export function DirectoryPagination({
  current,
  totalPages,
  buildHref,
}: {
  current: number;
  totalPages: number;
  buildHref: (page: number) => string;
}) {
  const pages = Array.from({ length: Math.min(totalPages, 60) }, (_, i) => i + 1);
  return (
    <nav className={styles.pagination} aria-label="Phân trang">
      {current > 1 ? (
        <Link href={buildHref(current - 1)} className={styles.pageLink} rel="prev">
          ← Trước
        </Link>
      ) : null}
      {pages.map((page) => (
        <Link
          key={page}
          href={buildHref(page)}
          className={`${styles.pageLink} ${page === current ? styles.pageLinkActive : ""}`}
          aria-current={page === current ? "page" : undefined}
        >
          {page}
        </Link>
      ))}
      {current < totalPages ? (
        <Link href={buildHref(current + 1)} className={styles.pageLink} rel="next">
          Sau →
        </Link>
      ) : null}
    </nav>
  );
}

export function PublicProfileGrid({
  title,
  items,
  moreHref,
  pagination,
}: {
  title: string;
  items: PublicProfileDirectoryItem[];
  moreHref?: string;
  pagination?: { current: number; totalPages: number; buildHref: (page: number) => string };
}) {
  if (items.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="public-profile-grid-title">
      <div className={styles.header}>
        <h2 id="public-profile-grid-title" className={styles.title}>
          {title}
        </h2>
      </div>
      <ul className={styles.profileGrid}>
        {items.map((user) => (
          <li key={user.username} className={styles.profileCard}>
            <Link
              href={`/${encodeURIComponent(user.username)}`}
              className={styles.profileLink}
            >
              {user.profilePicture ? (
                <Image
                  src={user.profilePicture}
                  alt={user.fullName || user.username}
                  width={64}
                  height={64}
                  unoptimized
                  className={styles.avatar}
                />
              ) : (
                <span className={styles.avatarFallback} aria-hidden="true" />
              )}
              <span className={styles.profileName}>{user.fullName || user.username}</span>
              <span className={styles.author}>@{user.username}</span>
            </Link>
          </li>
        ))}
      </ul>
      {pagination && pagination.totalPages > 1 ? (
        <DirectoryPagination {...pagination} />
      ) : moreHref ? (
        <div className={styles.moreWrap}>
          <Link href={moreHref} className={styles.moreLink}>
            Xem thêm hồ sơ
          </Link>
        </div>
      ) : null}
    </section>
  );
}
