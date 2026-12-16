import type { Metadata } from "next";
import Link from "next/link";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import { fetchPublicPostsDirectory } from "@/libs/PostSeo";
import ExploreUi from "@/components/explore/ExploreView";

export const metadata: Metadata = createPageMetadata({
  title: "Bài viết & ảnh đẹp nổi bật từ cộng đồng mạng xã hội",
  description:
    "Xem nhanh bộ sưu tập ảnh đẹp, album khoảnh khắc và video công khai mới nhất từ bạn bè và nhà sáng tạo trên mạng xã hội ImageLyfe.",
  path: "/posts",
  keywords: [
    "bài viết ImageLyfe",
    "mạng xã hội chia sẻ ảnh",
    "ảnh đẹp công khai",
    "album khoảnh khắc",
    "cộng đồng ImageLyfe",
  ],
});

export default async function PostsDirectoryPage() {
  const siteUrl = getSiteUrl();
  const { items } = await fetchPublicPostsDirectory(48);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Bài viết", path: "/posts" },
      ]),
      {
        "@type": "CollectionPage",
        "@id": `${siteUrl}/posts`,
        url: `${siteUrl}/posts`,
        name: `Danh sách bài viết nổi bật • ${SITE_NAME}`,
        description: `Thư viện ảnh và video công khai mới nhất từ cộng đồng ${SITE_NAME}.`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: items.length,
          itemListElement: items.map((item, idx) => ({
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
      <section className="sr-only" aria-label="Danh sách bài viết công khai nổi bật">
        <h1>Danh sách bài viết nổi bật trên {SITE_NAME}</h1>
        {items.length > 0 && (
          <ul>
            {items.map((item) => (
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
