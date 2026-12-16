import type { Metadata } from "next";
import Link from "next/link";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";
import { fetchPublicReelsPreview } from "@/libs/PostSeo";
import ReelsView from "@/components/reels/ReelsView";

export const metadata: Metadata = createPageMetadata({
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

export default async function ReelsPage() {
  const siteUrl = getSiteUrl();
  const previewReels = await fetchPublicReelsPreview(36);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode([
        { name: SITE_NAME, path: "/" },
        { name: "Reels", path: "/reels" },
      ]),
      {
        "@type": "CollectionPage",
        "@id": `${siteUrl}/reels`,
        url: `${siteUrl}/reels`,
        name: `Reels — Video ngắn xu hướng • ${SITE_NAME}`,
        description: `Danh sách video ngắn Reels mới nhất và nổi bật trên ${SITE_NAME}.`,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: previewReels.length,
          itemListElement: previewReels.map((item, idx) => ({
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
      <section className="sr-only" aria-label="Video ngắn Reels công khai">
        <h1>Xem video ngắn Reels trên {SITE_NAME}</h1>
        {previewReels.length > 0 && (
          <ul>
            {previewReels.map((item) => (
              <li key={item._id}>
                <Link href={`/reels/${encodeURIComponent(item._id)}`}>
                  {item.caption || `Reel của @${item.authorUsername}`}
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
      <ReelsView />
    </>
  );
}
