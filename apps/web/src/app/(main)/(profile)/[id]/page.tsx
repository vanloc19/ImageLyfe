import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import ProfileClient from "@/components/profile/ProfileClient";
import { fetchPublicProfileSeo } from "@/libs/PostSeo";
import {
  SEO_KEYWORDS,
  SITE_BRAND_LABEL,
  SITE_NAME,
  buildBreadcrumbNode,
  buildDefaultOgImages,
  ensureIsoDate,
  getSiteUrl,
  sanitizeExternalUrl,
  serializeJsonLd,
  truncateText,
} from "@/libs/Seo";

interface ProfilePageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: ProfilePageProps): Promise<Metadata> {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);
  const siteUrl = getSiteUrl();
  const profile = await fetchPublicProfileSeo(decodedId);

  if (!profile) {
    const canonicalPath = `/${encodeURIComponent(decodedId)}`;
    return {
      title: `Trang cá nhân @${decodedId}`,
      description: `Xem trang cá nhân, ảnh và video trên ${SITE_NAME}.`,
      alternates: { canonical: canonicalPath },
      robots: {
        index: false,
        follow: true,
        googleBot: { index: false, follow: true },
      },
    };
  }

  const username = profile.username;
  const displayName = profile.fullName || username;
  const canonicalPath = `/${encodeURIComponent(username)}`;
  const fullUrl = `${siteUrl}${canonicalPath}`;
  const pageTitle = `${displayName} (@${username}) • Ảnh và video`;
  const bioSnippet = profile.bio ? ` — ${truncateText(profile.bio, 80)}` : "";
  const description = truncateText(
    `${profile.followersCount.toLocaleString("vi-VN")} người theo dõi, ${profile.followingCount.toLocaleString("vi-VN")} đang theo dõi, ${profile.postsCount.toLocaleString("vi-VN")} bài viết — Xem ảnh và video của ${displayName} (@${username}) trên ${SITE_NAME}${bioSnippet}`,
    155
  );

  const primaryImage = profile.profilePicture || `${siteUrl}/og-image.png`;
  const shouldIndex = !profile.isPrivate;

  return {
    title: pageTitle,
    description,
    keywords: [
      displayName,
      username,
      `@${username}`,
      `trang cá nhân ${username}`,
      `ảnh ${username}`,
      ...SEO_KEYWORDS.slice(0, 12),
    ],
    alternates: {
      canonical: canonicalPath,
      languages: {
        "vi-VN": canonicalPath,
        "x-default": canonicalPath,
      },
    },
    openGraph: {
      type: "profile",
      locale: "vi_VN",
      url: fullUrl,
      siteName: SITE_BRAND_LABEL,
      title: `${pageTitle} • ${SITE_NAME}`,
      description,
      username,
      images: profile.profilePicture
        ? [{ url: profile.profilePicture, alt: `${displayName} (@${username})` }]
        : buildDefaultOgImages(`${pageTitle} • ${SITE_NAME}`),
    },
    twitter: {
      card: "summary_large_image",
      title: `${pageTitle} • ${SITE_NAME}`,
      description,
      images: [{ url: primaryImage, alt: `${displayName} (@${username})` }],
    },
    robots: shouldIndex
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-video-preview": -1,
            "max-image-preview": "large",
            "max-snippet": -1,
          },
        }
      : {
          index: false,
          follow: true,
          googleBot: { index: false, follow: true },
        },
  };
}

async function ProfileSeoMarkup({ decodedId }: { decodedId: string }) {
  const siteUrl = getSiteUrl();
  const profile = await fetchPublicProfileSeo(decodedId);
  if (!profile || profile.isPrivate) return null;

  const profilePath = `/${encodeURIComponent(profile.username)}`;
  const profileUrl = `${siteUrl}${profilePath}`;
  const displayName = profile.fullName || profile.username;
  const externalWebsite = sanitizeExternalUrl(profile.website);

  const hasPart = profile.recentPosts.slice(0, 10).map((post) => {
    const itemUrl =
      post.type === "video"
        ? `${siteUrl}/reels/${encodeURIComponent(post._id)}`
        : `${siteUrl}/post/${encodeURIComponent(post._id)}`;
    return {
      "@type": "SocialMediaPosting",
      url: itemUrl,
      headline: post.caption
        ? truncateText(post.caption, 110)
        : `Bài viết của @${profile.username}`,
      ...(post.thumbnailUrl ? { image: post.thumbnailUrl } : {}),
      datePublished: ensureIsoDate(post.createdAt || profile.updatedAt),
      author: {
        "@id": `${profileUrl}#person`,
      },
    };
  });

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: `${displayName} (@${profile.username})`, path: profilePath },
      ]),
      {
        "@type": "ProfilePage",
        "@id": profileUrl,
        url: profileUrl,
        inLanguage: "vi-VN",
        ...(profile.updatedAt ? { dateModified: ensureIsoDate(profile.updatedAt) } : {}),
        mainEntity: {
          "@type": "Person",
          "@id": `${profileUrl}#person`,
          name: displayName,
          alternateName: `@${profile.username}`,
          identifier: profile.username,
          url: profileUrl,
          ...(profile.bio ? { description: profile.bio } : {}),
          ...(profile.profilePicture ? { image: profile.profilePicture } : {}),
          ...(externalWebsite ? { sameAs: [externalWebsite] } : {}),
          interactionStatistic: [
            {
              "@type": "InteractionCounter",
              interactionType: "https://schema.org/FollowAction",
              userInteractionCount: profile.followersCount,
            },
            {
              "@type": "InteractionCounter",
              interactionType: "https://schema.org/WriteAction",
              userInteractionCount: profile.postsCount,
            },
          ],
        },
        ...(hasPart.length > 0 ? { hasPart } : {}),
        publisher: {
          "@id": `${siteUrl}/#organization`,
        },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <section className="sr-only" aria-label={`Hồ sơ công khai ${profile.username}`}>
        <h1>
          {displayName} (@{profile.username}) trên {SITE_NAME}
        </h1>
        {profile.bio && <p>{profile.bio}</p>}
        <p>
          {profile.postsCount} bài viết • {profile.followersCount} người theo dõi •{" "}
          {profile.followingCount} đang theo dõi
        </p>
        {profile.recentPosts.length > 0 && (
          <nav aria-label={`Bài viết công khai của ${profile.username}`}>
            <ul>
              {profile.recentPosts.map((post) => (
                <li key={post._id}>
                  <Link
                    href={
                      post.type === "video"
                        ? `/reels/${encodeURIComponent(post._id)}`
                        : `/post/${encodeURIComponent(post._id)}`
                    }
                  >
                    {post.caption || `Bài viết của @${profile.username}`}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </section>
    </>
  );
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);

  return (
    <>
      <Suspense fallback={null}>
        <ProfileSeoMarkup decodedId={decodedId} />
      </Suspense>
      <ProfileClient />
    </>
  );
}
