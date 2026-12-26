import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PostDetailClient from "@/components/post/PostDetailClient";
import { PostWatchView } from "@/components/seo/PostWatchView";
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

interface PostPageProps {
  params: Promise<{ id: string }>;
}

function canonicalPathFor(post: PublicPostSeoData | null, id: string): string {
  return post?.type === "video"
    ? `/reels/${encodeURIComponent(id)}`
    : `/post/${encodeURIComponent(id)}`;
}

export async function generateMetadata({
  params,
}: PostPageProps): Promise<Metadata> {
  const { id } = await params;
  const siteUrl = getSiteUrl();
  const postPath = `/post/${encodeURIComponent(id)}`;
  const result = await fetchPublicPostSeoResult(id);
  const post = result.data;

  if (!post) {
    const isNotFound = result.status === "notfound";
    const fallbackTitle = `Bài viết • ${SITE_NAME}`;
    const fallbackDesc = isNotFound
      ? `Bài viết không tồn tại hoặc ở chế độ riêng tư trên ${SITE_NAME}.`
      : `Bài viết đang tạm thời chưa tải được trên ${SITE_NAME}. Vui lòng thử lại sau ít phút.`;
    return {
      title: "Bài viết",
      description: fallbackDesc,
      alternates: { canonical: postPath },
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
        type: "article",
        locale: "vi_VN",
        url: `${siteUrl}${postPath}`,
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

  // Canonicalize video posts to /reels/[id] to prevent duplicate-content splitting with Reels
  const canonicalPath = canonicalPathFor(post, id);
  const fullUrl = `${siteUrl}${canonicalPath}`;

  const authorDisplay = post.author.fullName || post.author.username;
  const username = post.author.username;
  const shortCaption = post.caption ? truncateText(post.caption, 72) : "";

  const pageTitle = shortCaption
    ? `${authorDisplay} (@${username}): "${shortCaption}"`
    : `Bài viết của ${authorDisplay} (@${username})`;

  const description = post.caption
    ? truncateText(
        `${post.likesCount.toLocaleString("vi-VN")} lượt thích, ${post.commentsCount.toLocaleString("vi-VN")} bình luận — ${authorDisplay} (@${username}) trên ${SITE_NAME}: "${post.caption}"`,
        155
      )
    : `Xem ${post.type === "video" ? "video" : "ảnh"} của ${authorDisplay} (@${username}) trên ${SITE_NAME} — ${post.likesCount.toLocaleString("vi-VN")} lượt thích, ${post.commentsCount.toLocaleString("vi-VN")} bình luận.`;

  const ogImages =
    post.images.length > 0
      ? post.images.slice(0, 4).map((url) => ({
          url,
          alt: pageTitle,
        }))
      : buildDefaultOgImages(`${pageTitle} • ${SITE_NAME}`);

  const primaryImage = post.thumbnailUrl || `${siteUrl}/og-image.png`;

  return {
    title: pageTitle,
    description,
    keywords: [
      authorDisplay,
      username,
      `@${username}`,
      `bài viết ${username}`,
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
      type: "article",
      locale: "vi_VN",
      url: fullUrl,
      siteName: SITE_BRAND_LABEL,
      title: `${pageTitle} • ${SITE_NAME}`,
      description,
      ...(post.createdAt ? { publishedTime: post.createdAt } : {}),
      ...(post.updatedAt ? { modifiedTime: post.updatedAt } : {}),
      authors: [`${siteUrl}/${encodeURIComponent(username)}`],
      images: ogImages,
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

export default async function PostPageDetail({ params }: PostPageProps) {
  const { id } = await params;
  const siteUrl = getSiteUrl();
  const postResult = await fetchPublicPostSeoResult(id);
  if (postResult.status === "notfound") notFound();
  const post = postResult.data;
  const hasSession = await hasServerAuthSession();

  const canonicalPath = canonicalPathFor(post, id);
  const postUrl = `${siteUrl}${canonicalPath}`;

  const related = post
    ? await fetchRelatedPublicPosts(post._id, { type: "image", limit: 6 })
    : [];

  const jsonLd = post
    ? {
        "@context": "https://schema.org",
        "@graph": [
          buildBreadcrumbNode([
            { name: SITE_NAME, path: "/" },
            { name: "Bài viết", path: "/posts" },
            {
              name: post.caption
                ? truncateText(post.caption, 50)
                : `Bài viết của @${post.author.username}`,
              path: canonicalPath,
            },
          ]),
          {
            "@type": "SocialMediaPosting",
            "@id": postUrl,
            url: postUrl,
            inLanguage: "vi-VN",
            mainEntityOfPage: {
              "@type": "WebPage",
              "@id": postUrl,
            },
            headline: post.caption
              ? truncateText(post.caption, 110)
              : `Bài viết của ${post.author.fullName || post.author.username} trên ${SITE_NAME}`,
            articleBody: post.caption || undefined,
            image:
              post.images.length > 0 ? post.images : [`${siteUrl}/og-image.png`],
            thumbnailUrl: post.thumbnailUrl || `${siteUrl}/og-square.png`,
            datePublished: ensureIsoDate(post.createdAt || post.updatedAt),
            dateModified: ensureIsoDate(post.updatedAt || post.createdAt),
            ...(post.type === "video" && post.fileUrl
              ? {
                  video: {
                    "@type": "VideoObject",
                    name: post.caption
                      ? truncateText(post.caption, 110)
                      : `Video của @${post.author.username}`,
                    description: truncateText(
                      post.caption ||
                        `Video của @${post.author.username} trên ${SITE_NAME}.`,
                      2048
                    ),
                    thumbnailUrl: [post.thumbnailUrl || `${siteUrl}/og-image.png`],
                    contentUrl: post.videoUrl || post.fileUrl,
                    ...(typeof post.duration === "number" && post.duration > 0
                      ? { duration: `PT${Math.round(post.duration)}S` }
                      : {}),
                    uploadDate: ensureIsoDate(post.createdAt || post.updatedAt),
                  },
                }
              : {}),
            author: {
              "@type": "Person",
              name: post.author.fullName || post.author.username,
              alternateName: `@${post.author.username}`,
              url: `${siteUrl}/${encodeURIComponent(post.author.username)}`,
              ...(post.author.profilePicture
                ? { image: post.author.profilePicture }
                : {}),
            },
            publisher: {
              "@id": `${siteUrl}/#organization`,
            },
            interactionStatistic: [
              {
                "@type": "InteractionCounter",
                interactionType: "https://schema.org/LikeAction",
                userInteractionCount: post.likesCount,
              },
              {
                "@type": "InteractionCounter",
                interactionType: "https://schema.org/CommentAction",
                userInteractionCount: post.commentsCount,
              },
            ],
            ...(post.comments && post.comments.length > 0
              ? {
                  comment: post.comments.slice(0, 5).map((comment) => ({
                    "@type": "Comment",
                    text: comment.text,
                    ...(comment.datePublished
                      ? { datePublished: comment.datePublished }
                      : {}),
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
      {post ? (
        hasSession ? (
          <PostDetailClient />
        ) : (
          <PostWatchView post={post} related={related} canonicalPath={canonicalPath} />
        )
      ) : (
        <div style={{ padding: "48px 16px", textAlign: "center" }}>
          <h1>Bài viết tạm thời chưa tải được</h1>
          <p>
            Hệ thống đang bận, vui lòng thử lại sau ít phút.{" "}
            <Link href="/posts">Xem các bài viết công khai khác</Link>
          </p>
        </div>
      )}
    </>
  );
}
