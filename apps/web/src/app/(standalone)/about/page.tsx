import type { Metadata } from "next";
import Link from "next/link";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import { fetchPublicSitemapUsers } from "@/libs/PostSeo";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import styles from "@/templates/InfoPage.module.scss";

export const metadata: Metadata = createPageMetadata({
  title: "Giới thiệu — Mạng xã hội chia sẻ ảnh, Reels & Story",
  description:
    "Tìm hiểu chính thức về ImageLyfe (imagelyfe.vercel.app): mạng xã hội Việt Nam chia sẻ ảnh đẹp, video ngắn Reels, Story 24h, nhắn tin và gọi video miễn phí trên web & PWA.",
  path: "/about",
  keywords: [
    "giới thiệu ImageLyfe",
    "ImageLyfe là gì",
    "mạng xã hội ImageLyfe",
    "mạng xã hội chia sẻ ảnh Việt Nam",
    "tính năng ImageLyfe",
    "chia sẻ ảnh và video Reels",
    "ứng dụng web mạng xã hội miễn phí",
  ],
});

const FEATURES = [
  {
    title: "Chia sẻ ảnh & Album sắc nét",
    description:
      "Đăng tải ảnh đơn hoặc album nhiều khung hình kèm bộ lọc màu, căn chỉnh tỷ lệ trực tiếp ngay trên trình duyệt mà không cần cài ứng dụng nặng máy.",
  },
  {
    title: "Video ngắn Reels 9:16 bắt trend",
    description:
      "Khám phá và đăng tải các thước phim ngắn giải trí, âm thanh sống động, tương tác thả tim, bình luận tức thì trên cả máy tính và điện thoại.",
  },
  {
    title: "Story 24h & Tin nổi bật Highlights",
    description:
      "Lưu giữ khoảnh khắc thường ngày trong 24 giờ với nhạc nền yêu thích và ghim những kỷ niệm đáng nhớ lên trang cá nhân bằng Highlights.",
  },
  {
    title: "Nhắn tin trực tuyến & Gọi video miễn phí",
    description:
      "Trò chuyện thời gian thực, tạo nhóm chat, gửi ảnh/video tốc độ cao, chia sẻ Ghi chú nhanh và gọi thoại hoặc gọi video trực tiếp với bạn bè.",
  },
  {
    title: "Giao diện Sáng & Tối theo thiết bị",
    description:
      "Tự động thích ứng với chế độ Sáng hoặc Tối trên hệ điều hành, mang lại trải nghiệm dịu mắt cả ngày lẫn đêm trên mọi kích thước màn hình.",
  },
  {
    title: "Khám phá công khai & Bảo mật linh hoạt",
    description:
      "Xem nhanh các bài viết, Reels và trang cá nhân công khai mà không cần đăng nhập; chủ tài khoản có thể bật chế độ riêng tư bất cứ lúc nào.",
  },
];

const FAQ_ITEMS = [
  {
    question: "ImageLyfe là gì?",
    answer:
      "ImageLyfe (tại địa chỉ imagelyfe.vercel.app) là nền tảng mạng xã hội trực tuyến chuyên chia sẻ ảnh đẹp, album khoảnh khắc, video ngắn Reels, Story 24 giờ và nhắn tin, gọi video cùng bạn bè ngay trên trình duyệt web.",
  },
  {
    question: "Sử dụng ImageLyfe có miễn phí không?",
    answer:
      "Có. Bạn có thể đăng ký tài khoản ImageLyfe, đăng ảnh, xem và tạo video ngắn Reels, chia sẻ Story 24h cũng như nhắn tin và gọi video hoàn toàn miễn phí.",
  },
  {
    question: "Có cần tải ứng dụng để dùng ImageLyfe không?",
    answer:
      "Không bắt buộc. ImageLyfe hoạt động mượt mà trực tiếp trên trình duyệt Chrome, Safari, Edge trên cả điện thoại iOS/Android lẫn máy tính, đồng thời hỗ trợ cài đặt nhanh như ứng dụng web (PWA).",
  },
  {
    question: "Tôi có thể xem nội dung trên ImageLyfe mà không cần đăng nhập không?",
    answer:
      "Có. Khách truy cập có thể duyệt trang Khám phá, thư viện Bài viết công khai, xem video ngắn Reels và truy cập các trang cá nhân công khai của nhà sáng tạo trước khi quyết định tạo tài khoản.",
  },
  {
    question: "ImageLyfe hỗ trợ đăng nhập bằng những cách nào?",
    answer:
      "Bạn có thể tạo tài khoản bằng email, tên người dùng và mật khẩu hoặc đăng nhập nhanh một chạm bằng tài khoản Google an toàn.",
  },
  {
    question: "ImageLyfe bảo vệ quyền riêng tư người dùng như thế nào?",
    answer:
      "Phiên đăng nhập trên ImageLyfe được bảo vệ bằng cookie HttpOnly, mật khẩu mã hóa an toàn và người dùng có toàn quyền chuyển tài khoản sang chế độ riêng tư, chỉnh sửa hoặc xóa bài viết bất kỳ lúc nào.",
  },
];

export default async function AboutPage() {
  const siteUrl = getSiteUrl();
  const featuredUsers = await fetchPublicSitemapUsers(8, 300);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Giới thiệu", path: "/about" },
      ]),
      {
        "@type": "AboutPage",
        "@id": `${siteUrl}/about`,
        url: `${siteUrl}/about`,
        name: `Giới thiệu ${SITE_NAME} — Mạng xã hội chia sẻ ảnh, Reels & Story`,
        description: `Thông tin chính thức, tính năng nổi bật và câu hỏi thường gặp về nền tảng mạng xã hội ${SITE_NAME}.`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
        mainEntity: { "@id": `${siteUrl}/#webapp` },
      },
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/about#faq`,
        mainEntity: FAQ_ITEMS.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      },
    ],
  };

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brandLink} aria-label={SITE_NAME}>
            <ImagelyfeLogo variant="icon" iconSize={30} />
            <span>{SITE_NAME}</span>
          </Link>
          <nav className={styles.navLinks} aria-label="Điều hướng chính">
            <Link href="/explore" className={styles.navLink}>
              Khám phá
            </Link>
            <Link href="/posts" className={styles.navLink}>
              Bài viết
            </Link>
            <Link href="/reels" className={styles.navLink}>
              Reels
            </Link>
            <Link href="/accounts/login" className={styles.navLink}>
              Đăng nhập
            </Link>
            <Link href="/accounts/register" className={styles.navCta}>
              Đăng ký miễn phí
            </Link>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <nav className={styles.breadcrumb} aria-label="Đường dẫn">
          <Link href="/">{SITE_NAME}</Link>
          <span aria-hidden="true">/</span>
          <span>Giới thiệu</span>
        </nav>

        <section className={styles.hero}>
          <span className={styles.badge}>
            Mạng xã hội trực tuyến Việt Nam • Web &amp; PWA
          </span>
          <h1 className={styles.title}>
            {SITE_NAME} — Mạng xã hội chia sẻ ảnh đẹp, video ngắn Reels &amp; Story 24h
          </h1>
          <p className={styles.lead}>
            <strong>{SITE_NAME}</strong> (viết chính thức là <strong>ImageLyfe</strong> tại{" "}
            <code>imagelyfe.vercel.app</code>) là mạng xã hội trực tuyến miễn phí kết nối
            bạn bè và cộng đồng sáng tạo Việt Nam qua ảnh đẹp sắc nét, video ngắn Reels cuốn
            hút, Story 24 giờ giàu cảm xúc cùng nhắn tin và gọi video thời gian thực ngay
            trên trình duyệt web.
          </p>
          <div className={styles.ctaRow}>
            <Link href="/accounts/register" className={styles.primaryBtn}>
              Tạo tài khoản {SITE_NAME} miễn phí
            </Link>
            <Link href="/explore" className={styles.secondaryBtn}>
              Khám phá ảnh &amp; video ngay
            </Link>
            <Link href="/reels" className={styles.secondaryBtn}>
              Xem Reels xu hướng
            </Link>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="features-heading">
          <h2 id="features-heading" className={styles.sectionTitle}>
            Tính năng nổi bật trên {SITE_NAME}
          </h2>
          <div className={styles.featureGrid}>
            {FEATURES.map((feature) => (
              <article key={feature.title} className={styles.card}>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </section>

        {featuredUsers.length > 0 && (
          <section className={styles.section} aria-labelledby="creators-heading">
            <h2 id="creators-heading" className={styles.sectionTitle}>
              Nhà sáng tạo nổi bật trên cộng đồng {SITE_NAME}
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
          </section>
        )}

        <section className={styles.section} aria-labelledby="faq-heading">
          <h2 id="faq-heading" className={styles.sectionTitle}>
            Câu hỏi thường gặp về {SITE_NAME}
          </h2>
          <div className={styles.faqList}>
            {FAQ_ITEMS.map((item, idx) => (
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
        </section>
      </main>
    </div>
  );
}
