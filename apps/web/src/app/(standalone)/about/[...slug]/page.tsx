import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AboutSubpageView from "@/components/about/AboutSubpageView";
import {
  ABOUT_SUBPAGES,
  getAboutSubpage,
} from "@/components/about/aboutSubpages";
import {
  fetchHotReelsVideos,
  fetchPublicExplorePreview,
} from "@/libs/PostSeo";
import {
  SITE_NAME,
  buildBreadcrumbNode,
  createPageMetadata,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";

export function generateStaticParams() {
  return ABOUT_SUBPAGES.map((page) => ({
    slug: page.slug.split("/"),
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const config = getAboutSubpage(slug || []);
  if (!config) {
    return createPageMetadata({
      title: "Không tìm thấy trang",
      description: `Trang thông tin không tồn tại trên ${SITE_NAME}.`,
      path: "/about",
      noIndex: true,
    });
  }
  return createPageMetadata({
    title: `${config.seoTitle} — Giới thiệu`,
    description: config.seoDescription,
    path: `/about/${config.slug}`,
  });
}

export default async function AboutDynamicSubpage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  const config = getAboutSubpage(slug || []);
  if (!config) {
    notFound();
  }

  const siteUrl = getSiteUrl();
  const [hotVideos, exploreItems] = await Promise.all([
    fetchHotReelsVideos(12),
    fetchPublicExplorePreview(12),
  ]);
  const mediaItems = hotVideos.length > 0 ? hotVideos : exploreItems;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      buildBreadcrumbNode(config.breadcrumb),
      {
        "@type": "WebPage",
        "@id": `${siteUrl}/about/${config.slug}`,
        url: `${siteUrl}/about/${config.slug}`,
        name: `${config.seoTitle} • ${SITE_NAME}`,
        description: config.seoDescription,
        inLanguage: "vi-VN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#organization` },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <AboutSubpageView config={config} mediaItems={mediaItems} />
    </>
  );
}
