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
  title: "Chính sách quyền riêng tư",
  description:
    "Tìm hiểu cách ImageLyfe thu thập, bảo vệ dữ liệu tài khoản, kiểm soát quyền riêng tư bài viết và bảo mật phiên đăng nhập cho người dùng.",
  path: "/privacy",
  keywords: [
    "quyền riêng tư ImageLyfe",
    "bảo mật tài khoản ImageLyfe",
    "chính sách dữ liệu",
  ],
});

export default function PrivacyPage() {
  const siteUrl = getSiteUrl();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Chính sách quyền riêng tư", path: "/privacy" },
      ]),
      {
        "@type": "WebPage",
        "@id": `${siteUrl}/privacy`,
        url: `${siteUrl}/privacy`,
        name: `Chính sách quyền riêng tư • ${SITE_NAME}`,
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
            <Link href="/terms" className={styles.navLink}>
              Điều khoản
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
          <span>Chính sách quyền riêng tư</span>
        </nav>

        <article className={styles.prose}>
          <h1 className={styles.title}>Chính sách quyền riêng tư của {SITE_NAME}</h1>
          <p className={styles.updatedMeta}>Cập nhật lần cuối: 12/12/2026</p>

          <p>
            {SITE_NAME} tôn trọng quyền riêng tư và cam kết bảo vệ thông tin cá nhân của người
            dùng khi sử dụng nền tảng tại <strong>imagelyfe.vercel.app</strong>.
          </p>

          <h2>1. Thông tin chúng tôi thu thập</h2>
          <ul>
            <li>
              <strong>Thông tin tài khoản:</strong> Tên hiển thị, tên người dùng, địa chỉ email,
              ảnh đại diện và phần tiểu sử bạn chủ động cung cấp khi đăng ký hoặc đăng nhập qua
              Google.
            </li>
            <li>
              <strong>Nội dung bạn tạo:</strong> Ảnh, video Reels, Story 24 giờ, bình luận, lượt
              thích và tin nhắn bạn gửi trong phạm vi tương tác trên nền tảng.
            </li>
            <li>
              <strong>Dữ liệu kỹ thuật:</strong> Thông tin phiên đăng nhập an toàn (cookie
              HttpOnly) và tùy chọn giao diện (Sáng/Tối) nhằm duy trì trải nghiệm ổn định.
            </li>
          </ul>

          <h2>2. Cách chúng tôi sử dụng thông tin</h2>
          <ul>
            <li>Cung cấp, cá nhân hóa bảng tin, Khám phá, Reels và tính năng nhắn tin/gọi video.</li>
            <li>Xác thực đăng nhập an toàn, phát hiện và ngăn chặn hành vi lạm dụng tài khoản.</li>
            <li>Cải thiện tốc độ tải, độ ổn định và chất lượng hiển thị trên mọi thiết bị.</li>
          </ul>

          <h2>3. Quyền kiểm soát riêng tư của bạn</h2>
          <ul>
            <li>
              Tài khoản ở chế độ <strong>Riêng tư</strong> sẽ không bị lập chỉ mục công khai trên
              công cụ tìm kiếm và nội dung bài viết được giới hạn hiển thị.
            </li>
            <li>
              Bạn có thể chỉnh sửa hồ sơ, cập nhật ảnh đại diện, đổi mật khẩu hoặc xóa bài viết
              trực tiếp trong mục <Link href="/setting">Cài đặt tài khoản</Link>.
            </li>
          </ul>

          <h2>4. Bảo mật &amp; Lưu trữ dữ liệu</h2>
          <p>
            Mật khẩu được mã hóa một chiều trước khi lưu trữ, kết nối được truyền tải qua HTTPS
            và phiên làm việc sử dụng cơ chế xoay vòng mã làm mới an toàn. Chúng tôi không bán
            thông tin cá nhân của người dùng cho bên thứ ba.
          </p>

          <h2>5. Liên kết liên quan</h2>
          <p>
            Vui lòng tham khảo thêm <Link href="/terms">Điều khoản sử dụng</Link> và{" "}
            <Link href="/about">Trang giới thiệu {SITE_NAME}</Link> để hiểu rõ hơn về dịch vụ.
          </p>
        </article>
      </main>
    </div>
  );
}
