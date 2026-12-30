import type { Metadata } from "next";
import Link from "next/link";
import { Heart, MessageCircle, Send } from "lucide-react";
import { ImagelyfeFlowerSvg } from "@/components/common/BrandLogo";
import AboutShell from "@/components/about/AboutShell";
import AboutLoopVideo from "@/components/about/AboutLoopVideo";
import {
  fetchHotReelsVideos,
  fetchPublicExplorePreview,
  fetchPublicSitemapUsers,
} from "@/libs/PostSeo";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import styles from "@/components/about/AboutPage.module.scss";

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
      "Có. Khách truy cập có thể duyệt trang Khám phá, thư viện Bài viết công khai, xem video ngắn Reels và truy cập các trang cá nhân công khai trước khi quyết định tạo tài khoản.",
  },
  {
    question: "ImageLyfe bảo vệ quyền riêng tư người dùng như thế nào?",
    answer:
      "Phiên đăng nhập trên ImageLyfe được bảo vệ bằng cookie HttpOnly, mật khẩu mã hóa an toàn và người dùng có toàn quyền chuyển tài khoản sang chế độ riêng tư, chỉnh sửa hoặc xóa bài viết bất kỳ lúc nào.",
  },
];

export default async function AboutPage() {
  const siteUrl = getSiteUrl();
  const [hotVideos, exploreItems, featuredUsers] = await Promise.all([
    fetchHotReelsVideos(12),
    fetchPublicExplorePreview(16),
    fetchPublicSitemapUsers(8, 300),
  ]);

  const mediaWithThumb = exploreItems.filter((item) => {
    const thumb = String(item.thumbnailUrl || "").trim();
    if (!thumb || !/^https?:\/\//i.test(thumb)) return false;
    if (/hiring|tuyển dụng/i.test(item.caption || "")) return false;
    return true;
  });
  // Showcase top trending/hot Reels videos across the 3 main editorial slots
  const featureMedia1 = hotVideos[0] || mediaWithThumb[0] || null;
  const featureMedia2 = hotVideos[1] || mediaWithThumb[1] || null;
  const featureMedia3 = hotVideos[2] || mediaWithThumb[2] || null;
  const usedIds = new Set(
    [featureMedia1?._id, featureMedia2?._id, featureMedia3?._id].filter(Boolean)
  );
  const discoverCards = [...hotVideos.slice(3), ...mediaWithThumb]
    .filter((item) => {
      if (usedIds.has(item._id)) return false;
      usedIds.add(item._id);
      return true;
    })
    .slice(0, 3);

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
    <AboutShell headerVariant="default">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

        {/* Hero */}
        <section className={styles.heroSection}>
          <h1 className={styles.heroTitle}>
            {SITE_NAME} đưa bạn đến gần hơn với những người và điều bạn{" "}
            <span className={styles.loveWord}>
              yêu
              <svg
                className={styles.loveUnderline}
                viewBox="0 0 220 26"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 18 C 52 6, 138 4, 216 14"
                  stroke="#000000"
                  strokeWidth="8"
                  strokeLinecap="round"
                />
              </svg>
            </span>
          </h1>
          <div className={styles.heroCtaWrap}>
            <Link href="/accounts/register" className={styles.gradientPill}>
              <span>TRẢI NGHIỆM NGAY</span>
            </Link>
          </div>
        </section>

        {/* Split 1: Share what you're into */}
        <section id="features" className={styles.splitSection}>
          <div className={styles.splitText}>
            <h2>Chia sẻ điều bạn yêu thích</h2>
            <p>
              Thể hiện bản thân và kết nối cùng bạn bè trên {SITE_NAME} — quay
              video ngắn Reels, đăng tải ảnh &amp; album sắc nét, chia sẻ Story
              hằng ngày và nhắn tin trực tiếp ngay trên trình duyệt web.
            </p>
            <Link href="/about/features" className={styles.inlineArrowLink}>
              Khám phá tính năng {SITE_NAME} →
            </Link>
          </div>

          <div className={styles.mediaStack}>
            <div className={styles.portraitMediaFrame}>
              <span className={styles.portraitTopAccent} aria-hidden="true" />
              {featureMedia1?.videoUrl ? (
                <AboutLoopVideo
                  src={featureMedia1.videoUrl}
                  poster={featureMedia1.thumbnailUrl}
                  alt={
                    featureMedia1.caption ||
                    `Video nổi bật từ @${featureMedia1.authorUsername}`
                  }
                  className={styles.mediaImg}
                />
              ) : featureMedia1 ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={featureMedia1.thumbnailUrl}
                  alt={
                    featureMedia1.caption ||
                    `Ảnh nổi bật từ @${featureMedia1.authorUsername}`
                  }
                  className={styles.mediaImg}
                  loading="eager"
                  decoding="sync"
                />
              ) : (
                <div className={styles.mediaPlaceholder} />
              )}
            </div>
            <div className={styles.actionRow} aria-hidden="true">
              <Heart size={32} className={styles.heartFilled} strokeWidth={1.7} />
              <MessageCircle size={32} strokeWidth={1.7} />
              <Send size={30} strokeWidth={1.7} />
            </div>
          </div>
        </section>

        {/* Split 2: Stay safer */}
        <section
          id="safety"
          className={`${styles.splitSection} ${styles.splitReverse}`}
        >
          <div className={styles.safetyMediaWrap}>
            <div className={styles.heartNotificationBadge} aria-hidden="true">
              <Heart size={20} fill="#ffffff" stroke="#ffffff" />
              <span>1</span>
            </div>
            <div className={styles.squareMediaFrame}>
              {featureMedia2?.videoUrl ? (
                <AboutLoopVideo
                  src={featureMedia2.videoUrl}
                  poster={featureMedia2.thumbnailUrl}
                  alt={
                    featureMedia2.caption ||
                    `Video thịnh hành từ @${featureMedia2.authorUsername}`
                  }
                  className={styles.mediaImg}
                />
              ) : featureMedia2 ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={featureMedia2.thumbnailUrl}
                  alt={
                    featureMedia2.caption ||
                    `Khoảnh khắc cộng đồng @${featureMedia2.authorUsername}`
                  }
                  className={styles.mediaImg}
                  loading="eager"
                  decoding="sync"
                />
              ) : (
                <div className={styles.mediaPlaceholder} />
              )}
            </div>
          </div>

          <div className={styles.splitText}>
            <h2>An toàn hơn trên {SITE_NAME}</h2>
            <p>
              Toàn quyền chọn ai có thể xem bài viết với chế độ tài khoản riêng
              tư, bảo vệ phiên đăng nhập bằng cookie HttpOnly và chỉnh sửa hoặc
              xóa nội dung bất kỳ lúc nào.
            </p>
            <Link href="/about/safety" className={styles.inlineArrowLink}>
              Khám phá công cụ bảo mật →
            </Link>
          </div>
        </section>

        {/* Split 3: Grow as a creator */}
        <section className={styles.splitSection}>
          <div className={styles.splitText}>
            <h2>Kết nối &amp; sáng tạo mỗi ngày</h2>
            <p>
              Xây dựng trang cá nhân công khai mang đậm dấu ấn riêng, ghim Story
              nổi bật bằng Highlights và lan tỏa video ngắn Reels đến cộng đồng
              Việt Nam ngay trên web &amp; PWA.
            </p>
            <Link href="/about/community" className={styles.inlineArrowLink}>
              Khám phá cộng đồng {SITE_NAME} →
            </Link>
          </div>

          <div className={styles.landscapeMediaFrame}>
            {featureMedia3?.videoUrl ? (
              <AboutLoopVideo
                src={featureMedia3.videoUrl}
                poster={featureMedia3.thumbnailUrl}
                alt={
                  featureMedia3.caption ||
                  `Video sáng tạo từ @${featureMedia3.authorUsername}`
                }
                className={styles.mediaImg}
              />
            ) : featureMedia3 ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={featureMedia3.thumbnailUrl}
                alt={
                  featureMedia3.caption ||
                  `Nội dung sáng tạo từ @${featureMedia3.authorUsername}`
                }
                className={styles.mediaImg}
                loading="eager"
                decoding="sync"
              />
            ) : (
              <div className={styles.mediaPlaceholder} />
            )}
          </div>
        </section>

        {/* Full-bleed solid black typographic band */}
        <section className={styles.blackBand} aria-label="Thông điệp ImageLyfe">
          <div className={styles.blackBandInner}>
            <p className={styles.blackBandText}>
              Nơi những
              <br />
              khoảnh khắc
              <br />
              đời thường
              <br />
              kết nối bạn
            </p>
            <p className={styles.blackBandSub}>
              {SITE_NAME} (imagelyfe.vercel.app) là mạng xã hội trực tuyến Việt
              Nam miễn phí trên nền web và PWA.
            </p>
          </div>
        </section>

        {/* Discover / Community grid */}
        <section id="community" className={styles.discoverSection}>
          <div className={styles.discoverHeader}>
            <div>
              <span className={styles.discoverEyebrow}>CỘNG ĐỒNG</span>
              <h2 className={styles.discoverTitle}>
                Khám phá thêm về {SITE_NAME}
              </h2>
            </div>
            <Link href="/posts" className={styles.gradientPill}>
              <span>XEM TẤT CẢ BÀI VIẾT</span>
            </Link>
          </div>

          <div className={styles.discoverGrid}>
            <Link href="/explore" className={styles.discoverCard}>
              <div className={styles.discoverThumb}>
                <div className={styles.discoverBrandCard}>
                  <ImagelyfeFlowerSvg size={72} forceTheme="dark" />
                </div>
              </div>
              <span className={styles.tagBadge}>#IMAGELYFE</span>
              <h3 className={styles.discoverCardTitle}>
                Mạng xã hội chia sẻ ảnh, Reels &amp; Story Việt Nam
              </h3>
              <span className={styles.discoverCardMeta}>
                imagelyfe.vercel.app
              </span>
            </Link>

            {discoverCards.map((item) => {
              const href =
                item.type === "video"
                  ? `/reels/${encodeURIComponent(item._id)}`
                  : `/post/${encodeURIComponent(item._id)}`;
              return (
                <Link key={item._id} href={href} className={styles.discoverCard}>
                  <div className={styles.discoverThumb}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.thumbnailUrl}
                      alt={item.caption || `Bài viết của @${item.authorUsername}`}
                      className={styles.discoverCardImg}
                      loading="eager"
                      decoding="sync"
                    />
                  </div>
                  <span className={styles.tagBadge}>
                    {item.type === "video" ? "#REELS" : "#ẢNH"}
                  </span>
                  <h3 className={styles.discoverCardTitle}>
                    {item.caption || `Khoảnh khắc từ @${item.authorUsername}`}
                  </h3>
                  <span className={styles.discoverCardMeta}>
                    @{item.authorUsername}
                  </span>
                </Link>
              );
            })}
          </div>

          {featuredUsers && featuredUsers.length > 0 && (
            <div style={{ marginTop: 40 }}>
              <span className={styles.discoverEyebrow}>HỒ SƠ CÔNG KHAI</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 12 }}>
                {featuredUsers.map((user) => (
                  <Link
                    key={user.username}
                    href={`/${encodeURIComponent(user.username)}`}
                    className={styles.tagBadge}
                    style={{
                      marginBottom: 0,
                      textTransform: "none",
                      letterSpacing: "normal",
                      fontSize: 13,
                      fontWeight: 500,
                      borderColor: "#d1d5db",
                    }}
                  >
                    @{user.username}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Minimal FAQ keeping FAQPage JSON-LD visible */}
        <section id="faq" className={styles.faqSection} aria-labelledby="faq-title">
          <h2 id="faq-title" className={styles.faqHeading}>
            Câu hỏi thường gặp
          </h2>
          <div className={styles.faqList}>
            {FAQ_ITEMS.map((item, idx) => (
              <details
                key={item.question}
                className={styles.faqRow}
                open={idx === 0}
              >
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Centered Final CTA */}
        <section className={styles.finalCta}>
          <h2>
            Tạo, chia sẻ và kết nối.
            <br />
            Trải nghiệm ngay.
          </h2>
          <div className={styles.finalCtaButtons}>
            <Link href="/accounts/register" className={styles.solidBlackBtn}>
              Đăng ký miễn phí
            </Link>
            <Link href="/accounts/login" className={styles.outlineBtn}>
              Đăng nhập trên Web
            </Link>
          </div>
          <Link href="/explore" className={styles.finalSubLink}>
            Khám phá nội dung công khai →
          </Link>
        </section>
    </AboutShell>
  );
}
