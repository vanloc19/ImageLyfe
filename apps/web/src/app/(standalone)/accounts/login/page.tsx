import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import LoginComponent from "@/components/auth/LoginContainer";
import {
  SITE_NAME,
  buildBreadcrumbJsonLd,
  createPageMetadata,
  serializeJsonLd,
} from "@/libs/Seo";
import { fetchPublicSitemapUsers } from "@/libs/PostSeo";

export const metadata: Metadata = createPageMetadata({
  title: "Đăng nhập tài khoản",
  description:
    "Đăng nhập ImageLyfe để chia sẻ ảnh đẹp, đăng video ngắn Reels, xem Story 24h và nhắn tin trực tuyến cùng bạn bè ngay trên web.",
  path: "/accounts/login",
  keywords: [
    "đăng nhập ImageLyfe",
    "ImageLyfe Web",
    "mạng xã hội chia sẻ ảnh",
    "xem Reels",
  ],
});

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ oauthCode?: string | string[] }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  const rawOAuthCode = Array.isArray(params?.oauthCode)
    ? params.oauthCode[0]
    : params?.oauthCode;
  if (rawOAuthCode) {
    redirect(`/?oauthCode=${encodeURIComponent(rawOAuthCode)}`);
  }

  const featuredUsers = (await fetchPublicSitemapUsers(8, 300)) ?? [];
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: SITE_NAME, path: "/" },
    { name: "Đăng nhập", path: "/accounts/login" },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      <h1 className="sr-only">
        Đăng nhập tài khoản mạng xã hội {SITE_NAME}
      </h1>
      <LoginComponent />
      <nav className="sr-only" aria-label="Khám phá nội dung công khai không cần đăng nhập">
        <h2>Khám phá công khai trên {SITE_NAME}</h2>
        <ul>
          <li>
            <Link href="/about">Giới thiệu về {SITE_NAME}</Link>
          </li>
          <li>
            <Link href="/explore">Khám phá ảnh và video công khai</Link>
          </li>
          <li>
            <Link href="/posts">Danh sách bài viết công khai</Link>
          </li>
          <li>
            <Link href="/reels">Xem video ngắn Reels công khai</Link>
          </li>
          <li>
            <Link href="/accounts/register">Tạo tài khoản mới</Link>
          </li>
          {featuredUsers.map((user) => (
            <li key={user.username}>
              <Link href={`/${encodeURIComponent(user.username)}`}>
                Trang cá nhân @{user.username}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
