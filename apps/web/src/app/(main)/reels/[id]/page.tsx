import type { Metadata } from "next";
import Link from "next/link";
import ReelsView from "@/components/reels/ReelsView";
import { fetchPublicPostSeo } from "@/libs/PostSeo";
import {
  SEO_KEYWORDS,
  SITE_BRAND_LABEL,
  SITE_NAME,
  buildBreadcrumbNode,
  buildDefaultOgImages,
  ensureIsoDate,
  getSiteUrl,
  serializeJsonLd,
  truncateText,
} from "@/libs/Seo";

interface ReelPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: ReelPageProps): Promise<Metadata> {
  const { id } = await params;
  const siteUrl = getSiteUrl();
  const canonicalPath = `/reels/${encodeURIComponent(id)}`;
  const fullUrl = `${siteUrl}${canonicalPath}`;
  const reel = await fetchPublicPostSeo(id);

  if (!reel) {
    const fallbackTitle = `Reels — Video ngắn • ${SITE_NAME}`;
    const fallbackDesc = `Video ngắn Reels không khả dụng hoặc ở chế độ riêng tư trên ${SITE_NAME}.`;
    return {
      title: "Reels — Video ngắn",
      description: fallbackDesc,
      alternates: { canonical: canonicalPath },
      robots: {
        index: false,
        follow: true,
        googleBot: { index: false, follow: true },
      },
      openGraph: {
        type: "video.other",
        locale: "vi_VN",
        url: fullUrl,
        siteName: SITE_BRAND_LABEL,
        title: fallbackTitle,
        description: fallbackDesc,
        images: buildDefaultOgImages(fallbackTitle),
      },
      twitter: {
        card: "summary_large_image",
        title: fallbackTitle,
        description: fallbackDesc,
        images: [`${siteUrl}/og-image.png`],
      },
    };
  }

  const authorDisplay = reel.author.fullName || reel.author.username;
  const username = reel.author.username;
  const shortCaption = reel.caption ? truncateText(reel.caption, 72) : "";
  const pageTitle = shortCaption
    ? `Reel của ${authorDisplay} (@${username}): "${shortCaption}"`
    : `Video ngắn Reels của ${authorDisplay} (@${username})`;
  const description = reel.caption
    ? truncateText(
        `${reel.likesCount.toLocaleString("vi-VN")} lượt thích, ${reel.commentsCount.toLocaleString("vi-VN")} bình luận — Video Reels của ${authorDisplay} (@${username}) trên ${SITE_NAME}: "${reel.caption}"`,
        155
      )
    : `Xem video ngắn Reels của ${authorDisplay} (@${username}) trên ${SITE_NAME} — ${reel.likesCount.toLocaleString("vi-VN")} lượt thích, ${reel.commentsCount.toLocaleString("vi-VN")} bình luận.`;

  const primaryImage = reel.thumbnailUrl || `${siteUrl}/og-image.png`;

  return {
    title: pageTitle,
    description,
    keywords: [
      authorDisplay,
      username,
      `@${username}`,
      `reels ${username}`,
      "ImageLyfe Reels",
      "video ngắn Reels",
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
      type: "video.other",
      locale: "vi_VN",
      url: fullUrl,
      siteName: SITE_BRAND_LABEL,
      title: `${pageTitle} • ${SITE_NAME}`,
      description,
      images: reel.thumbnailUrl
        ? [{ url: reel.thumbnailUrl, alt: pageTitle }]
        : buildDefaultOgImages(`${pageTitle} • ${SITE_NAME}`),
    },
    twitter: {
      card: "summary_large_image",
      title: `${pageTitle} • ${SITE_NAME}`,
      description,
      images: [{ url: primaryImage, alt: pageTitle }],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-video-preview": -1,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },
  };
}

export default async function ReelDetailPage({ params }: ReelPageProps) {
  const { id } = await params;
  const siteUrl = getSiteUrl();
  const reel = await fetchPublicPostSeo(id);
  const reelPath = `/reels/${encodeURIComponent(id)}`;
  const reelUrl = `${siteUrl}${reelPath}`;

  const jsonLd = reel
    ? {
        "@context": "https://schema.org",
        "@graph": [
          buildBreadcrumbNode([
            { name: SITE_NAME, path: "/" },
            { name: "Reels", path: "/reels" },
            {
              name: reel.caption
                ? truncateText(reel.caption, 50)
                : `Reel của @${reel.author.username}`,
              path: reelPath,
            },
          ]),
          {
            "@type": "VideoObject",
            "@id": reelUrl,
            url: reelUrl,
            embedUrl: reelUrl,
            inLanguage: "vi-VN",
            isFamilyFriendly: true,
            name: reel.caption
              ? truncateText(reel.caption, 110)
              : `Video Reels của ${reel.author.fullName || reel.author.username} trên ${SITE_NAME}`,
            description:
              reel.caption ||
              `Video ngắn Reels của @${reel.author.username} trên ${SITE_NAME}.`,
            thumbnailUrl: reel.thumbnailUrl
              ? [reel.thumbnailUrl]
              : [`${siteUrl}/og-image.png`],
            ...(reel.fileUrl ? { contentUrl: reel.fileUrl } : {}),
            uploadDate: ensureIsoDate(reel.createdAt || reel.updatedAt),
            author: {
              "@type": "Person",
              name: reel.author.fullName || reel.author.username,
              alternateName: `@${reel.author.username}`,
              url: `${siteUrl}/${encodeURIComponent(reel.author.username)}`,
              ...(reel.author.profilePicture
                ? { image: reel.author.profilePicture }
                : {}),
            },
            publisher: {
              "@id": `${siteUrl}/#organization`,
            },
            interactionStatistic: [
              {
                "@type": "InteractionCounter",
                interactionType: "https://schema.org/LikeAction",
                userInteractionCount: reel.likesCount,
              },
              {
                "@type": "InteractionCounter",
                interactionType: "https://schema.org/CommentAction",
                userInteractionCount: reel.commentsCount,
              },
            ],
          },
        ],
      }
    : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}
      {reel && (
        <article className="sr-only" aria-label={`Reel của ${reel.author.username}`}>
          <h1>
            {reel.caption ||
              `Video Reels của ${reel.author.fullName || reel.author.username}`}
          </h1>
          <p>
            Tác giả:{" "}
            <Link href={`/${encodeURIComponent(reel.author.username)}`}>
              {reel.author.fullName || reel.author.username} (@{reel.author.username})
            </Link>
          </p>
          <p>
            {reel.likesCount} lượt thích • {reel.commentsCount} bình luận
          </p>
          <p>
            <Link href="/reels">Xem thêm video ngắn Reels trên {SITE_NAME}</Link>
          </p>
        </article>
      )}
      <ReelsView initialReelId={id} />
    </>
  );
}
