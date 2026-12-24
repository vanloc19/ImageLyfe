/**
 * Centralized environment variable access.
 * Uses explicit static `process.env.*` reads so Next.js client bundle replacement works reliably.
 */
export const Env = {
  NODE_ENV: process.env.NODE_ENV ?? "development",
  // Server-only upstream gateway origin for Next.js rewrites and SSR SEO fetches (never NEXT_PUBLIC_).
  BACKEND_ORIGIN: process.env.BACKEND_ORIGIN ?? "",
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "",
  VERCEL_URL: process.env.VERCEL_URL ?? "",
  NEXT_PUBLIC_UPLOAD_URL: process.env.NEXT_PUBLIC_UPLOAD_URL ?? "",
  NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL ?? "",
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL ?? "",
  NEXT_PUBLIC_SITE_NAME: process.env.NEXT_PUBLIC_SITE_NAME ?? "",
  NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION:
    process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ?? "",
  NEXT_PUBLIC_BING_SITE_VERIFICATION:
    process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION ?? "",
  NEXT_PUBLIC_YANDEX_VERIFICATION:
    process.env.NEXT_PUBLIC_YANDEX_VERIFICATION ?? "",
} as const;
