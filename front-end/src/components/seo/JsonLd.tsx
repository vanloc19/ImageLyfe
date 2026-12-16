import {
  DEFAULT_SEO_DESCRIPTION,
  SITE_ALTERNATE_NAMES,
  SITE_BRAND_LABEL,
  SITE_NAME,
  getSiteUrl,
  serializeJsonLd,
} from "@/libs/Seo";

export default function JsonLd() {
  const siteUrl = getSiteUrl();
  const homeUrl = `${siteUrl}/`;

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${siteUrl}/#organization`,
        name: SITE_BRAND_LABEL,
        alternateName: SITE_ALTERNATE_NAMES,
        url: homeUrl,
        description: DEFAULT_SEO_DESCRIPTION,
        logo: {
          "@type": "ImageObject",
          url: `${siteUrl}/icon-app-dark.png`,
          width: 1024,
          height: 1024,
          caption: SITE_BRAND_LABEL,
        },
        image: {
          "@type": "ImageObject",
          url: `${siteUrl}/og-image.png`,
          width: 1200,
          height: 630,
          caption: `${SITE_BRAND_LABEL} — Mạng xã hội chia sẻ ảnh, video ngắn Reels & Story 24h`,
        },
        knowsAbout: [
          "Mạng xã hội chia sẻ ảnh",
          "Video ngắn Reels",
          "Story 24 giờ",
          "Nhắn tin và gọi video trực tuyến",
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: SITE_NAME,
        alternateName: SITE_ALTERNATE_NAMES,
        url: homeUrl,
        description: DEFAULT_SEO_DESCRIPTION,
        inLanguage: "vi-VN",
        publisher: {
          "@id": `${siteUrl}/#organization`,
        },
        image: `${siteUrl}/og-image.png`,
        thumbnailUrl: `${siteUrl}/og-square.png`,
      },
      {
        "@type": "WebApplication",
        "@id": `${siteUrl}/#webapp`,
        name: SITE_NAME,
        alternateName: SITE_ALTERNATE_NAMES,
        url: homeUrl,
        description: DEFAULT_SEO_DESCRIPTION,
        applicationCategory: "SocialNetworkingApplication",
        applicationSubCategory: "Photo & Short Video Sharing",
        operatingSystem: "Web, iOS, Android",
        browserRequirements: "Requires JavaScript. Modern Web Browser.",
        inLanguage: "vi-VN",
        isAccessibleForFree: true,
        image: `${siteUrl}/og-image.png`,
        screenshot: {
          "@type": "ImageObject",
          url: `${siteUrl}/og-image.png`,
          width: 1200,
          height: 630,
        },
        featureList: [
          "Chia sẻ ảnh và album nhiều khung hình chất lượng cao",
          "Xem và đăng tải video ngắn Reels 9:16",
          "Chia sẻ Story 24 giờ kèm âm nhạc và Highlights",
          "Nhắn tin trực tuyến, chat nhóm và gọi video miễn phí",
          "Hỗ trợ giao diện Sáng và Tối tự động theo thiết bị",
        ],
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "VND",
          availability: "https://schema.org/InStock",
        },
        publisher: {
          "@id": `${siteUrl}/#organization`,
        },
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
    />
  );
}
