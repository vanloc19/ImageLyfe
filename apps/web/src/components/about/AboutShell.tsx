import Link from "next/link";
import { Globe } from "lucide-react";
import { ImagelyfeFlowerSvg } from "@/components/common/BrandLogo";
import AboutMenuDrawer from "@/components/about/AboutMenuDrawer";
import { SITE_NAME } from "@/libs/Seo";
import styles from "./AboutPage.module.scss";

export const ABOUT_FOOTER_COLUMNS = [
  {
    title: "Câu chuyện",
    links: [
      { label: "Giới thiệu ImageLyfe", href: "/about" },
      { label: "Câu chuyện của chúng tôi", href: "/about/about-us" },
      { label: "Khám phá bài viết", href: "/posts" },
      { label: "Trang chủ", href: "/" },
    ],
  },
  {
    title: "Tính năng",
    links: [
      { label: "Tổng quan tính năng", href: "/about/features" },
      { label: "Reels", href: "/about/features/reels" },
      { label: "Stories", href: "/about/features/stories" },
      { label: "Nhắn tin trực tiếp", href: "/about/features/direct" },
      { label: "Tìm kiếm & Khám phá", href: "/about/features/search-and-explore" },
    ],
  },
  {
    title: "An toàn",
    links: [
      { label: "Tổng quan an toàn", href: "/about/safety" },
      { label: "Công cụ an toàn", href: "/about/safety/account-safety" },
      { label: "Quyền riêng tư", href: "/about/safety/privacy" },
      { label: "Bảo mật tài khoản", href: "/about/safety/account-security" },
    ],
  },
  {
    title: "Cộng đồng",
    links: [
      { label: "Tổng quan cộng đồng", href: "/about/community" },
      { label: "Chống quấy rối", href: "/about/community/anti-bullying" },
      { label: "Phụ huynh", href: "/about/community/parents" },
      { label: "Người trẻ an toàn", href: "/about/community/teen-accounts" },
      { label: "Không gian sáng tạo", href: "/about/community/programs" },
    ],
  },
  {
    title: "Tài khoản",
    links: [
      { label: "Đăng nhập", href: "/accounts/login" },
      { label: "Đăng ký miễn phí", href: "/accounts/register" },
      { label: "Khám phá", href: "/explore" },
      { label: "Xem Reels", href: "/reels" },
    ],
  },
  {
    title: "Pháp lý",
    links: [
      { label: "Chính sách riêng tư", href: "/privacy" },
      { label: "Điều khoản sử dụng", href: "/terms" },
      { label: "Bảo mật tài khoản", href: "/about/safety/account-security" },
      { label: "Câu hỏi thường gặp", href: "/about#faq" },
    ],
  },
];

interface AboutShellProps {
  children: React.ReactNode;
  headerVariant?: "default" | "overlay";
}

export default function AboutShell({
  children,
  headerVariant = "default",
}: AboutShellProps) {
  const isOverlay = headerVariant === "overlay";
  return (
    <div className={styles.aboutPage}>
      <header
        className={`${styles.topHeader} ${
          isOverlay ? styles.topHeaderOverlay : ""
        }`}
      >
        <div className={styles.topHeaderInner}>
          <AboutMenuDrawer />
          <div className={styles.headerRight}>
            <Link href="/accounts/login" className={styles.loginLink}>
              Đăng nhập
            </Link>
            <Link
              href="/about"
              className={`${styles.brandMarkLink} ${
                isOverlay ? styles.brandMarkLinkOverlay : ""
              }`}
              aria-label={`Về trang giới thiệu ${SITE_NAME}`}
            >
              <ImagelyfeFlowerSvg size={32} forceTheme="light" />
            </Link>
          </div>
        </div>
      </header>

      <main className={styles.aboutMain}>{children}</main>

      <footer className={styles.aboutFooter}>
        <div className={styles.footerGrid}>
          {ABOUT_FOOTER_COLUMNS.map((col) => (
            <div key={col.title} className={styles.footerCol}>
              <h3>{col.title}</h3>
              <ul>
                {col.links.map((link) => (
                  <li key={`${col.title}-${link.label}`}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className={styles.footerBottom}>
          <div className={styles.localePill}>
            <Globe size={16} strokeWidth={1.7} aria-hidden="true" />
            <span>Tiếng Việt</span>
          </div>
          <div className={styles.footerMetaLinks}>
            <span>© 2026 {SITE_NAME}</span>
            <Link href="/privacy">Quyền riêng tư</Link>
            <Link href="/terms">Điều khoản</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
