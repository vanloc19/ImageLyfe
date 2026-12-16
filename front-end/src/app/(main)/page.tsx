import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import HomeGate from "@/components/feed/HomeGate";
import {
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  SITE_NAME,
  createHomeMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import {
  fetchPublicExplorePreview,
  fetchPublicReelsPreview,
  fetchPublicSitemapUsers,
} from "@/libs/PostSeo";

export const metadata: Metadata = createHomeMetadata();

export default async function HomePage({
  searchParams,
}: {
  searchParams?: Promise<{ oauthCode?: string | string[] }>;
}) {
  const siteUrl = getSiteUrl();
  const [cookieStore, resolvedSearchParams] = await Promise.all([
    cookies(),
    searchParams ? searchParams : Promise.resolve(undefined),
  ]);
  const initialHasSession = Boolean(
    cookieStore.get("ig_rt")?.value ||
      cookieStore.get("token")?.value ||
      cookieStore.get("ig_session_hint")?.value
  );
  const initialPendingOAuth = Boolean(resolvedSearchParams?.oauthCode);

  const [featuredUsers, featuredPosts, featuredReels] =
    initialHasSession || initialPendingOAuth
      ? [[], [], []]
      : await Promise.all([
          fetchPublicSitemapUsers(10, 300),
          fetchPublicExplorePreview(10),
          fetchPublicReelsPreview(10),
        ]);

  const homeWebPageJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${siteUrl}/#webpage`,
    url: `${siteUrl}/`,
    name: DEFAULT_SEO_TITLE,
    description: DEFAULT_SEO_DESCRIPTION,
    inLanguage: "vi-VN",
    isPartOf: {
      "@id": `${siteUrl}/#website`,
    },
    about: {
      "@id": `${siteUrl}/#organization`,
    },
    primaryImageOfPage: {
      "@type": "ImageObject",
      url: `${siteUrl}/og-image.png`,
      width: 1200,
      height: 630,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(homeWebPageJsonLd) }}
      />
      <HomeGate
        initialHasSession={initialHasSession}
        initialPendingOAuth={initialPendingOAuth}
      />
      {!initialHasSession && !initialPendingOAuth && (
        <section
          className="sr-only"
          aria-label={`Khám phá nội dung nổi bật trên ${SITE_NAME}`}
        >
          <h2>{SITE_NAME} — Mạng xã hội chia sẻ ảnh, video ngắn Reels &amp; Story 24h</h2>
          <p>{DEFAULT_SEO_DESCRIPTION}</p>
          <nav aria-label="Điều hướng khám phá công khai">
            <ul>
              <li>
                <Link href="/about">Giới thiệu về {SITE_NAME} và tính năng nổi bật</Link>
              </li>
              <li>
                <Link href="/explore">Khám phá ảnh đẹp và video xu hướng trên {SITE_NAME}</Link>
              </li>
              <li>
                <Link href="/posts">Thư viện bài viết công khai mới nhất</Link>
              </li>
              <li>
                <Link href="/reels">Xem video ngắn Reels giải trí mỗi ngày</Link>
              </li>
              <li>
                <Link href="/accounts/register">Đăng ký tài khoản {SITE_NAME} miễn phí</Link>
              </li>
              {featuredUsers.map((user) => (
                <li key={user.username}>
                  <Link href={`/${encodeURIComponent(user.username)}`}>
                    Trang cá nhân @{user.username}
                  </Link>
                </li>
              ))}
              {featuredPosts.map((post) => (
                <li key={`post-${post._id}`}>
                  <Link
                    href={
                      post.type === "video"
                        ? `/reels/${encodeURIComponent(post._id)}`
                        : `/post/${encodeURIComponent(post._id)}`
                    }
                  >
                    {post.caption || `Bài viết của @${post.authorUsername}`}
                  </Link>
                </li>
              ))}
              {featuredReels.map((reel) => (
                <li key={`reel-${reel._id}`}>
                  <Link href={`/reels/${encodeURIComponent(reel._id)}`}>
                    {reel.caption || `Video Reels của @${reel.authorUsername}`}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </section>
      )}
    </>
  );
}
