import Link from "next/link";
import { BRAND_FAQ_ITEMS, SITE_NAME, truncateText } from "@/libs/Seo";
import type {
  PublicFeedPreviewItem,
  PublicSitemapUserItem,
} from "@/libs/PostSeo";
import styles from "./GuestLandingShowcase.module.scss";

interface GuestLandingShowcaseProps {
  featuredUsers: PublicSitemapUserItem[];
  featuredPosts: PublicFeedPreviewItem[];
  featuredReels: PublicFeedPreviewItem[];
}

const HIGHLIGHTS = [
  {
    title: "Chia sẻ ảnh & Album sắc nét",
    description:
      "Đăng tải ảnh đẹp và album nhiều khung hình kèm chỉnh sửa tỷ lệ, bộ lọc màu trực tiếp ngay trên trình duyệt web.",
  },
  {
    title: "Video ngắn Reels 9:16",
    description:
      "Lướt xem và sáng tạo video ngắn Reels sống động, bắt trend nhanh mỗi ngày trên cả máy tính lẫn điện thoại.",
  },
  {
    title: "Story 24h & Highlights",
    description:
      "Chia sẻ khoảnh khắc thường ngày kèm âm nhạc trong 24 giờ và lưu giữ thành tin nổi bật ngay trên trang cá nhân.",
  },
  {
    title: "Nhắn tin & Gọi video miễn phí",
    description:
      "Trò chuyện thời gian thực, lập nhóm chat, gửi ảnh/video tốc độ cao và gọi thoại, gọi video trực tiếp cùng bạn bè.",
  },
];

export default function GuestLandingShowcase({
  featuredUsers,
  featuredPosts,
  featuredReels,
}: GuestLandingShowcaseProps) {
  const curatedItems = [...featuredPosts.slice(0, 6), ...featuredReels.slice(0, 6)];

  return (
    <section
      className={styles.showcase}
      aria-labelledby="imagelyfe-home-heading"
    >
      <div className={styles.inner}>
        <div className={styles.intro}>
          <span className={styles.badge}>
            Mạng xã hội trực tuyến Việt Nam • Web &amp; PWA
          </span>
          <h1 id="imagelyfe-home-heading" className={styles.heading}>
            {SITE_NAME} — Mạng xã hội chia sẻ ảnh, video ngắn Reels &amp; Story 24h
          </h1>
          <p className={styles.lead}>
            <strong>{SITE_NAME}</strong> (tên chính thức <strong>ImageLyfe</strong>, địa chỉ{" "}
            <code>imagelyfe.vercel.app</code>) là nền tảng mạng xã hội miễn phí giúp bạn
            chia sẻ ảnh đẹp, khám phá video ngắn Reels xu hướng, đăng Story 24 giờ và nhắn
            tin, gọi video cùng bạn bè mượt mà ngay trên trình duyệt web hoặc cài nhanh ra
            màn hình chính điện thoại.
          </p>
          <nav className={styles.quickLinks} aria-label="Khám phá công khai trên ImageLyfe">
            <Link href="/explore" className={styles.quickLinkPrimary}>
              Khám phá ảnh &amp; video xu hướng
            </Link>
            <Link href="/reels" className={styles.quickLink}>
              Xem Reels trực tuyến
            </Link>
            <Link href="/posts" className={styles.quickLink}>
              Thư viện bài viết công khai
            </Link>
            <Link href="/about" className={styles.quickLink}>
              Giới thiệu về {SITE_NAME}
            </Link>
            <Link href="/accounts/register" className={styles.quickLink}>
              Đăng ký miễn phí
            </Link>
          </nav>
        </div>

        <div aria-labelledby="imagelyfe-features-heading">
          <h2 id="imagelyfe-features-heading" className={styles.sectionTitle}>
            Vì sao chọn mạng xã hội {SITE_NAME}?
          </h2>
          <div className={styles.featureGrid}>
            {HIGHLIGHTS.map((item) => (
              <article key={item.title} className={styles.featureCard}>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </article>
            ))}
          </div>
        </div>

        {(featuredUsers.length > 0 || curatedItems.length > 0) && (
          <div className={styles.discoveryBlock}>
            {featuredUsers.length > 0 && (
              <div>
                <h2 className={styles.sectionTitle}>
                  Nhà sáng tạo nổi bật trên {SITE_NAME}
                </h2>
                <ul className={styles.pillList}>
                  {featuredUsers.map((user) => (
                    <li key={user.username}>
                      <Link
                        href={`/${encodeURIComponent(user.username)}`}
                        className={styles.pillLink}
                      >
                        @{user.username}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {curatedItems.length > 0 && (
              <div>
                <h2 className={styles.sectionTitle}>
                  Bài viết &amp; Reels công khai mới nhất
                </h2>
                <ul className={styles.pillList}>
                  {curatedItems.map((item) => (
                    <li key={`${item.type}-${item._id}`}>
                      <Link
                        href={
                          item.type === "video"
                            ? `/reels/${encodeURIComponent(item._id)}`
                            : `/post/${encodeURIComponent(item._id)}`
                        }
                        className={styles.pillLink}
                      >
                        {item.caption
                          ? truncateText(item.caption, 48)
                          : item.type === "video"
                            ? `Reels của @${item.authorUsername}`
                            : `Bài viết của @${item.authorUsername}`}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div aria-labelledby="imagelyfe-faq-heading">
          <h2 id="imagelyfe-faq-heading" className={styles.sectionTitle}>
            Câu hỏi thường gặp về {SITE_NAME}
          </h2>
          <div className={styles.faqList}>
            {BRAND_FAQ_ITEMS.map((item, idx) => (
              <details
                key={item.question}
                className={styles.faqItem}
                open={idx === 0}
              >
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
