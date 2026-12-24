import type { Metadata } from "next";
import Link from "next/link";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import { fetchPublicExplorePreview } from "@/libs/PostSeo";
import ExploreUi from "@/components/explore/ExploreView";

export const metadata: Metadata = createPageMetadata({
  title: "Khám phá ảnh đẹp & video xu hướng mạng xã hội",
  description:
    "Khám phá hàng nghìn ảnh đẹp, video ngắn Reels xu hướng và các nhà sáng tạo nổi bật mỗi ngày trên mạng xã hội chia sẻ ảnh ImageLyfe miễn phí.",
  path: "/explore",
  keywords: [
    "khám phá ImageLyfe",
    "mạng xã hội chia sẻ ảnh",
    "ảnh đẹp xu hướng",
    "video nổi bật",
    "cộng đồng sáng tạo Việt Nam",
    "explore ImageLyfe",
  ],
});

export default async function ExplorePage() {
  const siteUrl = getSiteUrl();
  const previewPosts = await fetchPublicExplorePreview(16);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Khám phá", path: "/explore" },
      ]),
      {
        "@type": "CollectionPage",
        "@id": `${siteUrl}/explore`,
        url: `${siteUrl}/explore`,
        name: `Khám phá ảnh đẹp và video xu hướng • ${SITE_NAME}`,
        description: `Khám phá ảnh đẹp, video ngắn Reels xu hướng và các nhà sáng tạo nổi bật trên ${SITE_NAME}.`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: previewPosts.length,
          itemListElement: previewPosts.map((item, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            url:
              item.type === "video"
                ? `${siteUrl}/reels/${encodeURIComponent(item._id)}`
                : `${siteUrl}/post/${encodeURIComponent(item._id)}`,
            name: item.caption || `Bài viết của @${item.authorUsername}`,
          })),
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
      <section className="sr-only" aria-label="Bài viết công khai nổi bật">
        <h1>Khám phá ảnh đẹp và video xu hướng trên {SITE_NAME}</h1>
        {previewPosts.length > 0 && (
          <ul>
            {previewPosts.map((item) => (
              <li key={item._id}>
                <Link
                  href={
                    item.type === "video"
                      ? `/reels/${encodeURIComponent(item._id)}`
                      : `/post/${encodeURIComponent(item._id)}`
                  }
                >
                  {item.caption || `Bài viết của @${item.authorUsername}`}
                </Link>{" "}
                —{" "}
                <Link href={`/${encodeURIComponent(item.authorUsername)}`}>
                  @{item.authorUsername}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ExploreUi />
    </>
  );
}
