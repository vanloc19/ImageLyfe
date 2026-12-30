import type { Metadata, Viewport } from "next";

const DEFAULT_PROD_URL = "https://imagelyfe.vercel.app";
export const SITE_LAUNCH_DATE_ISO = "2026-12-06T00:00:00.000Z";

export function getSiteUrl(): string {
  const raw = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    DEFAULT_PROD_URL
  ).trim();
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/+$/, "");
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function resolveOfficialBrandName(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_NAME || "ImageLyfe").trim();
  if (!raw || /^imagelyfe$/i.test(raw)) return "ImageLyfe";
  return raw;
}

export const SITE_NAME = resolveOfficialBrandName();
export const SITE_BRAND_LABEL = SITE_NAME;

export const SITE_ALTERNATE_NAMES: string[] = [
  "ImageLyfe",
  "Imagelyfe",
  "ImageLyfe Web",
  "Mạng xã hội ImageLyfe",
  "ImageLyfe Việt Nam",
  "imagelyfe.vercel.app",
];

export const DEFAULT_SEO_TITLE =
  "ImageLyfe — Mạng xã hội chia sẻ ảnh, video ngắn Reels & Story";

export const OG_HOME_TITLE =
  "ImageLyfe — Mạng xã hội chia sẻ ảnh đẹp, Reels, Story 24h & Nhắn tin";

export const DEFAULT_SEO_DESCRIPTION =
  "ImageLyfe là mạng xã hội trực tuyến miễn phí giúp chia sẻ ảnh đẹp, video ngắn Reels, Story 24h, nhắn tin và gọi video cùng bạn bè ngay trên web và điện thoại.";

export const SEO_KEYWORDS: string[] = [
  "ImageLyfe",
  "Imagelyfe",
  "mạng xã hội ImageLyfe",
  "ImageLyfe mạng xã hội",
  "ImageLyfe Web",
  "ImageLyfe Việt Nam",
  "ImageLyfe Reels",
  "imagelyfe.vercel.app",
  "mạng xã hội",
  "mạng xã hội Việt Nam",
  "mạng xã hội chia sẻ ảnh",
  "mạng xã hội chia sẻ video",
  "mạng xã hội trực tuyến miễn phí",
  "mạng xã hội trên web",
  "mạng xã hội video ngắn",
  "xem video ngắn Reels online",
  "chia sẻ ảnh đẹp",
  "Story 24h",
  "nhắn tin trực tuyến miễn phí",
  "gọi video trực tuyến",
  "khám phá xu hướng",
  "cộng đồng sáng tạo Việt Nam",
  "ứng dụng web PWA mạng xã hội",
  "photo sharing social network",
  "short video reels platform",
];

export interface BrandFaqItem {
  question: string;
  answer: string;
}

export const BRAND_FAQ_ITEMS: BrandFaqItem[] = [
  {
    question: "ImageLyfe là gì?",
    answer:
      "ImageLyfe (tại imagelyfe.vercel.app) là nền tảng mạng xã hội trực tuyến miễn phí dành cho người dùng chia sẻ ảnh đẹp, album khoảnh khắc, xem và đăng video ngắn Reels, chia sẻ Story 24h cũng như nhắn tin và gọi video trực tiếp trên trình duyệt web.",
  },
  {
    question: "Mạng xã hội ImageLyfe có miễn phí và cần tải app không?",
    answer:
      "ImageLyfe hoàn toàn miễn phí và chạy mượt ngay trên trình duyệt Chrome, Safari, Edge trên điện thoại iOS/Android và máy tính. Bạn cũng có thể nhấn Thêm vào màn hình chính để dùng như ứng dụng di động (PWA) mà không cần tải nặng máy.",
  },
  {
    question: "ImageLyfe có những tính năng mạng xã hội nào nổi bật?",
    answer:
      "ImageLyfe tích hợp đầy đủ bảng tin chia sẻ ảnh và album nhiều khung hình, bộ lọc và chỉnh sửa ảnh trực tiếp, luồng video ngắn Reels 9:16, Story 24 giờ kèm nhạc nền và Highlights, cùng Messenger nhắn tin thời gian thực, chat nhóm và gọi video.",
  },
  {
    question: "Có thể khám phá ảnh và Reels trên ImageLyfe khi chưa đăng nhập không?",
    answer:
      "Có. Khách truy cập có thể xem công khai trang Khám phá, thư viện Bài viết, luồng video ngắn Reels và các trang cá nhân công khai trước khi đăng ký tài khoản miễn phí bằng email hoặc đăng nhập một chạm với Google.",
  },
];

export const sharedViewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0c1014" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
  colorScheme: "dark light",
};

export function truncateText(text: string, maxLength: number): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) return cleaned;
  const sliced = cleaned.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > maxLength * 0.65 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trim()}…`;
}

export function ensureIsoDate(
  value?: string | Date | null,
  fallback: string = SITE_LAUNCH_DATE_ISO
): string {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toISOString();
}

export function sanitizeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname.includes(".")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export function buildBreadcrumbNode(items: BreadcrumbItem[]) {
  const siteUrl = getSiteUrl();
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => {
      const normalizedPath = item.path.startsWith("/")
        ? item.path
        : `/${item.path}`;
      return {
        "@type": "ListItem",
        position: idx + 1,
        name: item.name,
        item: normalizedPath === "/" ? `${siteUrl}/` : `${siteUrl}${normalizedPath}`,
      };
    }),
  };
}

export function buildBreadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    ...buildBreadcrumbNode(items),
  };
}

function buildVerification(): Metadata["verification"] | undefined {
  const google = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();
  const bing = process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION?.trim();
  const yandex = process.env.NEXT_PUBLIC_YANDEX_VERIFICATION?.trim();

  if (!google && !bing && !yandex) return undefined;

  return {
    ...(google ? { google } : {}),
    ...(yandex ? { yandex } : {}),
    ...(bing ? { other: { "msvalidate.01": bing } } : {}),
  };
}

export function buildDefaultOgImages(altText: string) {
  const siteUrl = getSiteUrl();
  return [
    {
      url: `${siteUrl}/og-image.png`,
      secureUrl: `${siteUrl}/og-image.png`,
      width: 1200,
      height: 630,
      alt: altText,
      type: "image/png",
    },
    {
      url: `${siteUrl}/og-square.png`,
      secureUrl: `${siteUrl}/og-square.png`,
      width: 1200,
      height: 1200,
      alt: altText,
      type: "image/png",
    },
  ];
}

export function createBaseMetadata(): Metadata {
  const siteUrl = getSiteUrl();
  const verification = buildVerification();

  return {
    metadataBase: new URL(siteUrl),
    title: {
      default: DEFAULT_SEO_TITLE,
      template: `%s • ${SITE_NAME}`,
    },
    description: DEFAULT_SEO_DESCRIPTION,
    applicationName: SITE_NAME,
    keywords: SEO_KEYWORDS,
    authors: [{ name: SITE_BRAND_LABEL, url: `${siteUrl}/` }],
    creator: SITE_BRAND_LABEL,
    publisher: SITE_BRAND_LABEL,
    category: "social networking",
    referrer: "origin-when-cross-origin",
    formatDetection: {
      email: false,
      address: false,
      telephone: false,
    },
    icons: {
      icon: [
        { url: "/favicon.ico?v=3", sizes: "any" },
        { url: "/icon-32.png?v=3", sizes: "32x32", type: "image/png" },
        { url: "/icon-48.png?v=3", sizes: "48x48", type: "image/png" },
        { url: "/icon-96.png?v=3", sizes: "96x96", type: "image/png" },
        { url: "/icon-192.png?v=3", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png?v=3", sizes: "512x512", type: "image/png" },
      ],
      shortcut: ["/favicon.ico?v=3"],
      apple: [
        { url: "/apple-touch-icon.png?v=3", sizes: "180x180", type: "image/png" },
      ],
    },
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      title: SITE_NAME,
      statusBarStyle: "default",
    },
    openGraph: {
      type: "website",
      locale: "vi_VN",
      url: `${siteUrl}/`,
      siteName: SITE_BRAND_LABEL,
      title: OG_HOME_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
      images: buildDefaultOgImages(OG_HOME_TITLE),
    },
    twitter: {
      card: "summary_large_image",
      title: DEFAULT_SEO_TITLE,
      description: DEFAULT_SEO_DESCRIPTION,
      images: [
        {
          url: `${siteUrl}/og-image.png`,
          alt: DEFAULT_SEO_TITLE,
        },
      ],
    },
    other: {
      "og:logo": `${siteUrl}/icon-app-dark.png`,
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
    ...(verification ? { verification } : {}),
  };
}

export function createHomeMetadata(): Metadata {
  return {
    ...createBaseMetadata(),
    title: {
      absolute: DEFAULT_SEO_TITLE,
    },
    alternates: {
      canonical: "/",
      languages: {
        "vi-VN": "/",
        "x-default": "/",
      },
    },
  };
}

interface PageMetadataOptions {
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
  follow?: boolean;
  keywords?: string[];
  ogType?: "website" | "article";
}

export function directoryPage(value: unknown): number {
  const page = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export function directoryPath(path: string, page: number): string {
  return page > 1 ? `${path}?page=${page}` : path;
}

export function directoryMetadata(options: PageMetadataOptions) {
  return async ({ searchParams }: { searchParams?: Promise<{ page?: string | string[] }> }) => {
    const page = directoryPage((await searchParams)?.page);
    return createPageMetadata({
      ...options,
      path: directoryPath(options.path, page),
      title: page > 1 ? `${options.title} — Trang ${page}` : options.title,
    });
  };
}

export function createPageMetadata({
  title,
  description,
  path,
  noIndex = false,
  follow,
  keywords,
  ogType = "website",
}: PageMetadataOptions): Metadata {
  const siteUrl = getSiteUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const fullUrl = normalizedPath === "/" ? `${siteUrl}/` : `${siteUrl}${normalizedPath}`;
  const fullTitle = `${title} • ${SITE_NAME}`;
  const resolvedFollow = follow ?? !noIndex;

  return {
    title,
    description,
    ...(keywords ? { keywords: [...keywords, ...SEO_KEYWORDS.slice(0, 14)] } : {}),
    alternates: {
      canonical: normalizedPath,
      languages: {
        "vi-VN": normalizedPath,
        "x-default": normalizedPath,
      },
    },
    openGraph: {
      type: ogType,
      locale: "vi_VN",
      url: fullUrl,
      siteName: SITE_BRAND_LABEL,
      title: fullTitle,
      description,
      images: buildDefaultOgImages(fullTitle),
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [
        {
          url: `${siteUrl}/og-image.png`,
          alt: fullTitle,
        },
      ],
    },
    ...(noIndex
      ? {
          robots: {
            index: false,
            follow: resolvedFollow,
            nocache: true,
            googleBot: {
              index: false,
              follow: resolvedFollow,
            },
          },
        }
      : {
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
        }),
  };
}
