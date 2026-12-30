import { notFound } from "next/navigation";
import Link from "next/link";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  directoryMetadata,
  directoryPage,
  directoryPath,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import {
  fetchPublicPostsDirectory,
  fetchPublicProfileDirectory,
} from "@/libs/PostSeo";
import { hasServerAuthSession } from "@/libs/ServerSession";
import ExploreUi from "@/components/explore/ExploreView";
import {
  PublicContentGrid,
  PublicProfileGrid,
} from "@/components/seo/PublicContentGrid";
import guestStyles from "@/components/seo/PublicContentGrid.module.scss";

export const generateMetadata = directoryMetadata({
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

const PAGE_SIZE = 48;

export default async function PostsDirectoryPage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string }>;
}) {
  const siteUrl = getSiteUrl();
  const currentPage = directoryPage((await searchParams)?.page);
  const collectionUrl = siteUrl + directoryPath("/posts", currentPage);

  const [hasSession, postsPage, profilesPage] = await Promise.all([
    hasServerAuthSession(),
    fetchPublicPostsDirectory(PAGE_SIZE, currentPage),
    fetchPublicProfileDirectory(48, 1),
  ]);

  if (!postsPage) {
    if (hasSession) return <ExploreUi />;
    throw new Error("Tạm thời không tải được bài viết.");
  }
  if (!hasSession && currentPage > 1 && !postsPage.items.length) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Bài viết", path: "/posts" },
      ]),
      {
        "@type": "CollectionPage",
        "@id": collectionUrl,
        url: collectionUrl,
        name: `Danh sách bài viết nổi bật • ${SITE_NAME}`,
        description: `Thư viện ảnh và video công khai mới nhất từ cộng đồng ${SITE_NAME}.`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: postsPage.items.length,
          itemListElement: postsPage.items.map((item, idx) => ({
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
      {hasSession ? (
        <ExploreUi />
      ) : (
        <>
          <PublicContentGrid
            title={`Danh sách bài viết nổi bật trên ${SITE_NAME}`}
            intro="Toàn bộ ảnh và video công khai đang được chia sẻ nhiều nhất."
            items={postsPage.items}
            pagination={{
              current: postsPage.page,
              totalPages: Math.max(1, Math.ceil(postsPage.total / PAGE_SIZE)),
              buildHref: (page) => (page === 1 ? "/posts" : `/posts?page=${page}`),
            }}
          />
          <PublicProfileGrid
            title={`Hồ sơ nhà sáng tạo trên ${SITE_NAME}`}
            items={profilesPage.items.slice(0, 24)}
          />
          <nav className={guestStyles.guestNav} aria-label="Khám phá thêm">
            <Link href="/explore">Khám phá ảnh đẹp</Link>
            <Link href="/reels">Xem video ngắn Reels</Link>
            <Link href="/accounts/register">Đăng ký để tương tác</Link>
          </nav>
        </>
      )}
    </>
  );
}
