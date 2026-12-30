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
import { fetchPublicPostsDirectory } from "@/libs/PostSeo";
import { hasServerAuthSession } from "@/libs/ServerSession";
import ReelsView from "@/components/reels/ReelsView";
import { PublicContentGrid } from "@/components/seo/PublicContentGrid";
import guestStyles from "@/components/seo/PublicContentGrid.module.scss";

export const generateMetadata = directoryMetadata({
  title: "Reels — Xem video ngắn xu hướng trực tuyến",
  description:
    "Thưởng thức video ngắn Reels sáng tạo, giải trí và bắt trend mới nhất mỗi ngày cùng cộng đồng mạng xã hội ImageLyfe miễn phí ngay trên web.",
  path: "/reels",
  keywords: [
    "Reels",
    "ImageLyfe Reels",
    "mạng xã hội video ngắn",
    "xem video ngắn online",
    "video xu hướng",
    "clip giải trí ngắn",
  ],
});

const PAGE_SIZE = 36;

export default async function ReelsPage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string }>;
}) {
  const siteUrl = getSiteUrl();
  const currentPage = directoryPage((await searchParams)?.page);
  const collectionUrl = siteUrl + directoryPath("/reels", currentPage);

  const [hasSession, reelsPage] = await Promise.all([
    hasServerAuthSession(),
    fetchPublicPostsDirectory(PAGE_SIZE, currentPage, "video"),
  ]);

  if (!reelsPage) {
    if (hasSession) return <ReelsView />;
    throw new Error("Tạm thời không tải được Reels.");
  }
  if (!hasSession && currentPage > 1 && !reelsPage.items.length) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Reels", path: "/reels" },
      ]),
      {
        "@type": "CollectionPage",
        "@id": collectionUrl,
        url: collectionUrl,
        name: `Reels — Video ngắn xu hướng • ${SITE_NAME}`,
        description: `Danh sách video ngắn Reels mới nhất và nổi bật trên ${SITE_NAME}.`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: reelsPage.items.length,
          itemListElement: reelsPage.items.map((item, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            url: `${siteUrl}/reels/${encodeURIComponent(item._id)}`,
            name: item.caption || `Video Reels của @${item.authorUsername}`,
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
        <ReelsView />
      ) : (
        <>
          <PublicContentGrid
            title={`Xem video ngắn Reels trên ${SITE_NAME}`}
            intro="Khám phá video ngắn Reels mới nhất từ cộng đồng sáng tạo."
            items={reelsPage.items}
            pagination={{
              current: reelsPage.page,
              totalPages: Math.max(1, Math.ceil(reelsPage.total / PAGE_SIZE)),
              buildHref: (page) => (page === 1 ? "/reels" : `/reels?page=${page}`),
            }}
          />
          <nav className={guestStyles.guestNav} aria-label="Khám phá thêm">
            <Link href="/explore">Khám phá ảnh đẹp</Link>
            <Link href="/posts">Danh sách bài viết công khai</Link>
            <Link href="/accounts/register">Đăng ký để xem Reels toàn màn hình</Link>
          </nav>
        </>
      )}
    </>
  );
}
