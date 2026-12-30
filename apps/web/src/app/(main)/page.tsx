import type { Metadata } from "next";
import { cookies } from "next/headers";
import HomeGate from "@/components/feed/HomeGate";
import GuestLandingShowcase from "@/components/seo/GuestLandingShowcase";
import {
  BRAND_FAQ_ITEMS,
  DEFAULT_SEO_DESCRIPTION,
  DEFAULT_SEO_TITLE,
  createHomeMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import {
  fetchPublicSitemapPosts,
  fetchPublicSitemapUsers,
  sitemapPostToPreview,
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
      cookieStore.get("ig_session_hint")?.value,
  );
  const initialPendingOAuth = Boolean(resolvedSearchParams?.oauthCode);

  const [featuredUsers, featuredPosts, featuredReels] =
    initialHasSession || initialPendingOAuth
      ? [[], [], []]
      : await Promise.all([
          fetchPublicSitemapUsers(12, 300),
          fetchPublicSitemapPosts(6, 300, { type: "image" }),
          fetchPublicSitemapPosts(6, 300, { type: "video" }),
        ]);

  const featuredContent = [...(featuredPosts ?? []), ...(featuredReels ?? [])].map(sitemapPostToPreview);

  const homeJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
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
        mainEntity: {
          "@id": `${siteUrl}/#webapp`,
        },
        primaryImageOfPage: {
          "@type": "ImageObject",
          url: `${siteUrl}/og-image.png`,
          width: 1200,
          height: 630,
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        mainEntity: BRAND_FAQ_ITEMS.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      },
      ...(featuredContent.length > 0
        ? [
            {
              "@type": "ItemList",
              "@id": `${siteUrl}/#featured`,
              name: "Nội dung công khai nổi bật trên ImageLyfe",
              numberOfItems: featuredContent.length,
              itemListElement: featuredContent.map((item, idx) => ({
                "@type": "ListItem",
                position: idx + 1,
                url:
                  item.type === "video"
                    ? `${siteUrl}/reels/${encodeURIComponent(item._id)}`
                    : `${siteUrl}/post/${encodeURIComponent(item._id)}`,
                name: item.caption || `Bài viết của @${item.authorUsername}`,
              })),
            },
          ]
        : []),
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(homeJsonLd) }}
      />
      <HomeGate
        initialHasSession={initialHasSession}
        initialPendingOAuth={initialPendingOAuth}
      />
      {!initialHasSession && !initialPendingOAuth && (
        <GuestLandingShowcase
          featuredUsers={featuredUsers ?? []}
          items={featuredContent}
        />
      )}
    </>
  );
}
