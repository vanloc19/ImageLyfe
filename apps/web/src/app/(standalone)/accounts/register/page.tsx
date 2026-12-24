import type { Metadata } from "next";
import Link from "next/link";
import RegisterComponent from "@/components/auth/RegisterContainer";
import {
  SITE_NAME,
  buildBreadcrumbJsonLd,
  createPageMetadata,
  serializeJsonLd,
} from "@/libs/Seo";

export const metadata: Metadata = createPageMetadata({
  title: "Đăng ký tài khoản miễn phí",
  description:
    "Tham gia ImageLyfe miễn phí ngay hôm nay để chia sẻ ảnh đẹp, đăng video ngắn Reels, cập nhật Story 24h và trò chuyện trực tuyến với bạn bè.",
  path: "/accounts/register",
  keywords: [
    "đăng ký ImageLyfe",
    "tạo tài khoản ImageLyfe",
    "mạng xã hội ảnh video",
    "ImageLyfe Web",
  ],
});

export default function RegisterPage() {
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: SITE_NAME, path: "/" },
    { name: "Đăng ký tài khoản", path: "/accounts/register" },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <RegisterComponent />
      <nav className="sr-only" aria-label="Liên kết công khai">
        <h2>Khám phá {SITE_NAME}</h2>
        <ul>
          <li>
            <Link href="/about">Giới thiệu về {SITE_NAME}</Link>
          </li>
          <li>
            <Link href="/explore">Khám phá ảnh và video công khai</Link>
          </li>
          <li>
            <Link href="/reels">Xem video ngắn Reels công khai</Link>
          </li>
          <li>
            <Link href="/accounts/login">Đăng nhập</Link>
          </li>
        </ul>
      </nav>
    </>
  );
}
