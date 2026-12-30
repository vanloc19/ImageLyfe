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

const PAGE_SIZE = 48;
const guestNavClass = guestStyles.guestNav;

export default async function ExplorePage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string }>;
}) {
  const siteUrl = getSiteUrl();
  const currentPage = directoryPage((await searchParams)?.page);
  const collectionUrl = siteUrl + directoryPath("/explore", currentPage);

  const [hasSession, postsPage, profilesPage] = await Promise.all([
    hasServerAuthSession(),
    fetchPublicPostsDirectory(PAGE_SIZE, currentPage),
    fetchPublicProfileDirectory(48, 1),
  ]);

  if (!postsPage) {
    if (hasSession) return <ExploreUi />;
    throw new Error("Tạm thời không tải được nội dung khám phá.");
  }
  if (!hasSession && currentPage > 1 && !postsPage.items.length) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Khám phá", path: "/explore" },
      ]),
      {
        "@type": "CollectionPage",
        "@id": collectionUrl,
        url: collectionUrl,
        name: `Khám phá ảnh đẹp và video xu hướng • ${SITE_NAME}`,
        description: `Khám phá ảnh đẹp, video ngắn Reels xu hướng và các nhà sáng tạo nổi bật trên ${SITE_NAME}.`,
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
            title={`Khám phá ảnh đẹp và video xu hướng trên ${SITE_NAME}`}
            intro="Lưới nội dung công khai đầy đủ, cập nhật liên tục từ cộng đồng ImageLyfe."
            items={postsPage.items}
            pagination={{
              current: postsPage.page,
              totalPages: Math.max(1, Math.ceil(postsPage.total / PAGE_SIZE)),
              buildHref: (page) => (page === 1 ? "/explore" : `/explore?page=${page}`),
            }}
          />
          <PublicProfileGrid
            title={`Nhà sáng tạo nổi bật trên ${SITE_NAME}`}
            items={profilesPage.items.slice(0, 24)}
          />
          <nav className={guestNavClass} aria-label="Khám phá thêm">
            <Link href="/posts">Danh sách bài viết công khai</Link>
            <Link href="/reels">Xem video ngắn Reels</Link>
            <Link href="/accounts/register">Đăng ký để tương tác</Link>
          </nav>
        </>
      )}
    </>
  );
}
