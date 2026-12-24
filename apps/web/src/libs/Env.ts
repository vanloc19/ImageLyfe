/**
 * Centralized environment variable access.
 * Uses explicit static `process.env.*` reads so Next.js client bundle replacement works reliably.
 */
export const Env = {
  NODE_ENV: process.env.NODE_ENV ?? "development",
  BACKEND_INTERNAL_URL: process.env.BACKEND_INTERNAL_URL ?? "",
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "",
  VERCEL_URL: process.env.VERCEL_URL ?? "",
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "",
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
