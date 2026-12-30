import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import ReelsView from "@/components/reels/ReelsView";
import { ReelWatchView } from "@/components/seo/ReelWatchView";
import {
  fetchPublicPostSeoResult,
  fetchRelatedPublicPosts,
  type PublicPostSeoData,
} from "@/libs/PostSeo";
import { hasServerAuthSession } from "@/libs/ServerSession";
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

function buildVideoObject(
  reel: PublicPostSeoData,
  reelUrl: string,
  siteUrl: string,
) {
  const displayName = reel.author.fullName || reel.author.username;
  const description =
    reel.caption && reel.caption.length >= 12
      ? reel.caption
      : `Video ngắn Reels của ${displayName} (@${reel.author.username}) trên ${SITE_NAME}: ${reel.caption || "khoảnh khắc đời thường, âm nhạc và xu hướng mới"}. Video dài ${reel.duration || 0} giây, ${reel.likesCount} lượt thích và ${reel.commentsCount} bình luận.`;

  return {
    "@type": "VideoObject",
    "@id": reelUrl,
    url: reelUrl,
    inLanguage: "vi-VN",
    isFamilyFriendly: true,
    name: reel.caption
      ? truncateText(reel.caption, 110)
      : `Video Reels của ${displayName} trên ${SITE_NAME}`,
    description: truncateText(description, 2048),
    thumbnailUrl: reel.thumbnailUrl
      ? [reel.thumbnailUrl]
      : [`${siteUrl}/og-image.png`],
    ...(reel.videoUrl || reel.fileUrl
      ? { contentUrl: reel.videoUrl || reel.fileUrl }
      : {}),
    ...(typeof reel.duration === "number" && reel.duration > 0
      ? { duration: `PT${Math.round(reel.duration)}S` }
      : {}),
    uploadDate: ensureIsoDate(reel.createdAt || reel.updatedAt),
    author: {
      "@type": "Person",
      name: displayName,
      alternateName: `@${reel.author.username}`,
      url: `${siteUrl}/${encodeURIComponent(reel.author.username)}`,
      ...(reel.author.profilePicture ? { image: reel.author.profilePicture } : {}),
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
    ...(reel.comments && reel.comments.length > 0
      ? {
          comment: reel.comments.slice(0, 5).map((comment) => ({
            "@type": "Comment",
            text: comment.text,
            ...(comment.datePublished ? { datePublished: comment.datePublished } : {}),
            author: {
              "@type": "Person",
              name: comment.authorUsername || comment.authorName,
              ...(comment.authorUsername
                ? {
                    url: `${siteUrl}/${encodeURIComponent(comment.authorUsername)}`,
                  }
                : {}),
            },
          })),
        }
      : {}),
  };
}

export async function generateMetadata({
  params,
}: ReelPageProps): Promise<Metadata> {
  const { id } = await params;
  const siteUrl = getSiteUrl();
  const result = await fetchPublicPostSeoResult(id);
  const reel = result.data;
  const canonicalPath = `/${reel?.type === "image" ? "post" : "reels"}/${encodeURIComponent(reel?._id || id)}`;
  const fullUrl = `${siteUrl}${canonicalPath}`;

  if (!reel) {
    const isNotFound = result.status === "notfound";
    const fallbackTitle = `Reels — Video ngắn • ${SITE_NAME}`;
    const fallbackDesc = isNotFound
      ? `Video ngắn Reels không tồn tại hoặc ở chế độ riêng tư trên ${SITE_NAME}.`
      : `Video ngắn Reels đang tạm thời chưa tải được trên ${SITE_NAME}. Vui lòng thử lại sau ít phút.`;
    return {
      title: "Reels — Video ngắn",
      description: fallbackDesc,
      alternates: { canonical: canonicalPath },
      // Only an explicit 404 gets noindex; transient upstream failures must not deindex the page.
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
    ? `${shortCaption} — Reel của ${authorDisplay} (@${username})`
    : `Video ngắn Reels của ${authorDisplay} (@${username})`;
  const description = reel.caption
    ? truncateText(
        `${reel.caption} — Video Reels của ${authorDisplay} (@${username}) trên ${SITE_NAME}.`,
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
  const reelResult = await fetchPublicPostSeoResult(id);
  if (reelResult.status === "notfound") notFound();
  const reel = reelResult.data;
  if (reel && reel.type !== "video") permanentRedirect(`/post/${encodeURIComponent(reel._id)}`);
  const hasSession = await hasServerAuthSession();
  const reelPath = `/reels/${encodeURIComponent(id)}`;
  const reelUrl = `${siteUrl}${reelPath}`;

  const related = reel
    ? await fetchRelatedPublicPosts(reel._id, { type: "video", limit: 6 })
    : [];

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
          buildVideoObject(reel, reelUrl, siteUrl),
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
      {reel ? (
        hasSession ? (
          <ReelsView initialReelId={id} />
        ) : (
          <ReelWatchView reel={reel} related={related} canonicalPath={reelPath} />
        )
      ) : (
        <div style={{ padding: "48px 16px", textAlign: "center" }}>
          <h1>Video Reels tạm thời chưa tải được</h1>
          <p>
            Hệ thống đang bận, vui lòng thử lại sau ít phút.{" "}
            <Link href="/reels">Xem các video Reels khác</Link>
          </p>
        </div>
      )}
    </>
  );
}
