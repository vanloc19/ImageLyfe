import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import ProfileClient from "@/components/profile/ProfileClient";
import { decodeHandle } from "@/libs/profileTitle";
import {
  fetchPublicProfileDirectory,
  fetchPublicProfileSeo,
  fetchPublicProfileSeoResult,
} from "@/libs/PostSeo";
import { hasServerAuthSession } from "@/libs/ServerSession";
import { PublicContentGrid, PublicProfileGrid } from "@/components/seo/PublicContentGrid";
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
  const { id: decodedId } = await params;
  const siteUrl = getSiteUrl();
  const result = await fetchPublicProfileSeoResult(decodedId);
  const profile = result.data;

  if (!profile) {
    const canonicalPath = `/${encodeURIComponent(decodedId)}`;
    const isNotFound = result.status === "notfound";
    const handle = decodeHandle(decodedId);
    return {
      title: isNotFound ? "Không tìm thấy trang" : `Trang cá nhân @${handle}`,
      description: isNotFound
        ? `Trang cá nhân @${handle} không tồn tại trên ${SITE_NAME}.`
        : `Trang cá nhân, ảnh và video trên ${SITE_NAME}.`,
      alternates: { canonical: canonicalPath },
      // Only 404 -> noindex; transient backend failure keeps the page indexable.
      robots: isNotFound
        ? {
            index: false,
            follow: true,
            googleBot: { index: false, follow: true },
          }
        : {
            index: true,
            follow: true,
            googleBot: { index: true, follow: true },
          },
    };
  }

  const username = profile.username;
  const displayName = profile.fullName || username;
  const canonicalPath = `/${encodeURIComponent(username)}`;
  const fullUrl = `${siteUrl}${canonicalPath}`;
  const pageTitle = `${displayName} (@${username}) • Ảnh và video`;
  if (profile.isPrivate) {
    return {
      title: "Trang cá nhân riêng tư",
      description: "Nội dung trang cá nhân này không công khai.",
      robots: { index: false, follow: true, googleBot: { index: false, follow: true } },
    };
  }
  const summary = profile.bio.trim() || profile.recentPosts.find((p) => p.caption)?.caption;
  const description = truncateText(
    `${displayName} (@${username}) trên ${SITE_NAME} — ${summary || `Xem ${profile.postsCount} bài viết, ảnh và video công khai.`}`,
    155
  );

  const primaryImage = profile.profilePicture || `${siteUrl}/og-image.png`;
  const shouldIndex = !username.includes("@") && Boolean(summary || profile.postsCount);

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

  const otherProfiles = await fetchPublicProfileDirectory(48, 1);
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

  const recentItems = profile.recentPosts.map((post) => ({
    _id: post._id,
    caption: post.caption || `Bài viết của @${profile.username}`,
    type: post.type,
    thumbnailUrl: post.thumbnailUrl || "",
    authorUsername: profile.username,
    authorFullName: displayName,
  }));
  const featuredProfiles = otherProfiles.items
    .filter((u) => u.username !== profile.username)
    .slice(0, 18);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <section
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          padding: "24px 16px 0",
          display: "flex",
          gap: 20,
          alignItems: "center",
          flexWrap: "wrap",
        }}
        aria-label={`Hồ sơ công khai ${profile.username}`}
      >
        {profile.profilePicture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.profilePicture}
            alt={displayName}
            width={96}
            height={96}
            style={{ width: 96, height: 96, borderRadius: "50%", objectFit: "cover" }}
          />
        ) : null}
        <div style={{ minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>
            {displayName} (@{profile.username})
          </h1>
          {profile.bio ? (
            <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: "20px", whiteSpace: "pre-wrap" }}>
              {profile.bio}
            </p>
          ) : null}
          <p style={{ margin: "6px 0 0", fontSize: 13 }}>
            {profile.postsCount} bài viết • {profile.followersCount} người theo dõi •{" "}
            {profile.followingCount} đang theo dõi
          </p>
          {externalWebsite ? (
            <a href={externalWebsite} target="_blank" rel="noopener noreferrer">
              {externalWebsite}
            </a>
          ) : null}
        </div>
      </section>
      {recentItems.length > 0 ? (
        <PublicContentGrid
          title={`Bài viết công khai của ${displayName}`}
          items={recentItems}
          compact
        />
      ) : null}
      {featuredProfiles.length > 0 ? (
        <PublicProfileGrid title="Khám phá hồ sơ khác" items={featuredProfiles} />
      ) : null}
    </>
  );
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { id: decodedId } = await params;
  const profileResult = await fetchPublicProfileSeoResult(decodedId);
  if (profileResult.status === "notfound") notFound();

  const hasSession = await hasServerAuthSession();

  return (
    <>
      {hasSession ? (
        <ProfileClient />
      ) : (
        <Suspense fallback={null}>
          <ProfileSeoMarkup decodedId={decodedId} />
        </Suspense>
      )}
    </>
  );
}
