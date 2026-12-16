import type { Metadata } from "next";
import Link from "next/link";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import styles from "@/templates/InfoPage.module.scss";

export const metadata: Metadata = createPageMetadata({
  title: "Điều khoản sử dụng",
  description:
    "Điều khoản sử dụng và tiêu chuẩn cộng đồng dành cho người dùng khi tham gia chia sẻ ảnh, video Reels và nhắn tin trên ImageLyfe.",
  path: "/terms",
  keywords: [
    "điều khoản sử dụng ImageLyfe",
    "tiêu chuẩn cộng đồng ImageLyfe",
    "quy định người dùng",
  ],
});

export default function TermsPage() {
  const siteUrl = getSiteUrl();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Điều khoản sử dụng", path: "/terms" },
      ]),
      {
        "@type": "WebPage",
        "@id": `${siteUrl}/terms`,
        url: `${siteUrl}/terms`,
        name: `Điều khoản sử dụng • ${SITE_NAME}`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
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
            <Link href="/about" className={styles.navLink}>
              Giới thiệu
            </Link>
            <Link href="/explore" className={styles.navLink}>
              Khám phá
            </Link>
            <Link href="/privacy" className={styles.navLink}>
              Quyền riêng tư
            </Link>
            <Link href="/accounts/login" className={styles.navCta}>
              Đăng nhập
            </Link>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <nav className={styles.breadcrumb} aria-label="Đường dẫn">
          <Link href="/">{SITE_NAME}</Link>
          <span aria-hidden="true">/</span>
          <span>Điều khoản sử dụng</span>
        </nav>

        <article className={styles.prose}>
          <h1 className={styles.title}>Điều khoản sử dụng {SITE_NAME}</h1>
          <p className={styles.updatedMeta}>Cập nhật lần cuối: 12/12/2026</p>

          <p>
            Khi truy cập hoặc tạo tài khoản trên <strong>{SITE_NAME}</strong>{" "}
            (imagelyfe.vercel.app), bạn đồng ý tuân thủ các điều khoản sử dụng và tiêu chuẩn cộng
            đồng dưới đây nhằm xây dựng môi trường chia sẻ lành mạnh, an toàn và tôn trọng lẫn nhau.
          </p>

          <h2>1. Tài khoản và trách nhiệm người dùng</h2>
          <ul>
            <li>
              Bạn chịu trách nhiệm bảo mật thông tin đăng nhập và mọi hoạt động diễn ra dưới tài
              khoản của mình.
            </li>
            <li>
              Không mạo danh cá nhân, tổ chức khác hoặc sử dụng tên người dùng gây nhầm lẫn.
            </li>
          </ul>

          <h2>2. Tiêu chuẩn nội dung cộng đồng</h2>
          <ul>
            <li>
              Chỉ đăng tải ảnh, video Reels, Story và bình luận mà bạn sở hữu hoặc có quyền chia sẻ
              hợp pháp.
            </li>
            <li>
              Nghiêm cấm nội dung vi phạm pháp luật, spam, quấy rối, phát tán mã độc hoặc xâm phạm
              quyền riêng tư của người khác.
            </li>
          </ul>

          <h2>3. Quyền sở hữu nội dung</h2>
          <p>
            Bạn giữ toàn quyền sở hữu đối với hình ảnh và video do mình đăng tải. Khi chia sẻ ở chế
            độ công khai, bạn cho phép {SITE_NAME} hiển thị nội dung đó trong phạm vi hoạt động của
            nền tảng (bảng tin, Khám phá, Reels và trang cá nhân) cho tới khi bạn xóa hoặc chuyển
            sang chế độ riêng tư.
          </p>

          <h2>4. Thay đổi và cập nhật</h2>
          <p>
            {SITE_NAME} có thể cập nhật các điều khoản này để phù hợp với tính năng mới. Mọi thay
            đổi sẽ được công bố công khai trên trang này. Tham khảo thêm{" "}
            <Link href="/privacy">Chính sách quyền riêng tư</Link> và{" "}
            <Link href="/about">Giới thiệu {SITE_NAME}</Link>.
          </p>
        </article>
      </main>
    </div>
  );
}
