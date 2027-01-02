import {
  DEFAULT_SEO_DESCRIPTION,
  SITE_ALTERNATE_NAMES,
  SITE_BRAND_LABEL,
  SITE_LAUNCH_DATE_ISO,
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
        sameAs: [
          "https://www.facebook.com/people/ImageLyfe/61598203778400/",
          "https://x.com/imagelyfeapp",
          "https://www.tiktok.com/@imagelyfe",
        ],
        foundingDate: SITE_LAUNCH_DATE_ISO.slice(0, 10),
        slogan: "Mạng xã hội chia sẻ ảnh đẹp, video ngắn Reels & Story 24h",
        description: DEFAULT_SEO_DESCRIPTION,
        areaServed: {
          "@type": "Country",
          name: "Vietnam",
        },
        brand: {
          "@type": "Brand",
          name: SITE_BRAND_LABEL,
          alternateName: SITE_ALTERNATE_NAMES,
          logo: `${siteUrl}/icon-app-dark.png`,
          url: homeUrl,
        },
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
          "Mạng xã hội trực tuyến",
          "Mạng xã hội Việt Nam",
          "Mạng xã hội chia sẻ ảnh",
          "Video ngắn Reels",
          "Story 24 giờ",
          "Nhắn tin và gọi video trực tuyến",
          "Ứng dụng web PWA",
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
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${siteUrl}/explore?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
        hasPart: [
          {
            "@type": "SiteNavigationElement",
            name: "Khám phá ảnh & video",
            url: `${siteUrl}/explore`,
          },
          {
            "@type": "SiteNavigationElement",
            name: "Video ngắn Reels",
            url: `${siteUrl}/reels`,
          },
          {
            "@type": "SiteNavigationElement",
            name: "Bài viết cộng đồng",
            url: `${siteUrl}/posts`,
          },
          {
            "@type": "SiteNavigationElement",
            name: `Giới thiệu ${SITE_NAME}`,
            url: `${siteUrl}/about`,
          },
          {
            "@type": "SiteNavigationElement",
            name: `Đăng ký ${SITE_NAME}`,
            url: `${siteUrl}/accounts/register`,
          },
        ],
      },
      {
        "@type": "WebApplication",
        "@id": `${siteUrl}/#webapp`,
        name: SITE_NAME,
        alternateName: SITE_ALTERNATE_NAMES,
        url: homeUrl,
        description: DEFAULT_SEO_DESCRIPTION,
        applicationCategory: "SocialNetworkingApplication",
        applicationSubCategory: "Photo & Short Video Sharing Social Network",
        operatingSystem: "Web, iOS, Android",
        browserRequirements: "Requires JavaScript. Modern Web Browser.",
        inLanguage: ["vi-VN", "en"],
        isAccessibleForFree: true,
        image: `${siteUrl}/og-image.png`,
        screenshot: {
          "@type": "ImageObject",
          url: `${siteUrl}/og-image.png`,
          width: 1200,
          height: 630,
        },
        featureList: [
          "Mạng xã hội chia sẻ ảnh và album nhiều khung hình sắc nét",
          "Xem và đăng tải video ngắn Reels 9:16 xu hướng",
          "Chia sẻ Story 24 giờ kèm âm nhạc và Highlights",
          "Nhắn tin trực tuyến, chat nhóm và gọi video miễn phí",
          "Hỗ trợ cài đặt PWA như ứng dụng di động trên iPhone và Android",
          "Giao diện Sáng và Tối tự động theo thiết bị",
        ],
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "VND",
          availability: "https://schema.org/InStock",
        },
        audience: {
          "@type": "Audience",
          geographicArea: {
            "@type": "Country",
            name: "Vietnam",
          },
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
