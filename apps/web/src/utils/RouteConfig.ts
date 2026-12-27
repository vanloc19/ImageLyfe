/**
 * Single source of truth for public, auth, and private route classification.
 * Shared between Next.js Edge middleware and client-side ProtectedRoute.
 */
export const PRIVATE_ROUTE_PREFIXES = [
  "/messages",
  "/setting",
  "/call-modal",
] as const;

export const SYSTEM_NON_PROFILE_PREFIXES = [
  ...PRIVATE_ROUTE_PREFIXES,
  "/accounts",
  "/api",
  "/_next",
] as const;

export function isAuthRoute(pathname: string): boolean {
  return pathname === "/accounts" || pathname.startsWith("/accounts/");
}

export function isPublicContentRoute(pathname: string): boolean {
  if (
    pathname === "/" ||
    pathname === "/about" ||
    pathname.startsWith("/about/") ||
    pathname === "/privacy" ||
    pathname === "/terms" ||
    pathname === "/explore" ||
    pathname.startsWith("/explore/") ||
    pathname === "/reels" ||
    pathname.startsWith("/reels/") ||
    pathname === "/posts" ||
    pathname.startsWith("/posts/") ||
    pathname.startsWith("/post/") ||
    pathname.startsWith("/story/")
  ) {
    return true;
  }

  // Single-segment public profile route (e.g. /vanloc19_6)
  if (
    pathname !== "/" &&
    !isAuthRoute(pathname) &&
    !PRIVATE_ROUTE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    ) &&
    /^\/[^/]+$/.test(pathname)
  ) {
    return true;
  }

  return false;
}

export function isPublicViewRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  if (pathname === "/") return true;

  const isRestrictedPrefix = SYSTEM_NON_PROFILE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (isRestrictedPrefix) return false;

  if (
    pathname === "/about" ||
    pathname.startsWith("/about/") ||
    pathname === "/explore" ||
    pathname.startsWith("/explore/") ||
    pathname === "/reels" ||
    pathname.startsWith("/reels/") ||
    pathname === "/posts" ||
    pathname.startsWith("/posts/") ||
    pathname.startsWith("/post/") ||
    pathname.startsWith("/story/")
  ) {
    return true;
  }

  return /^\/[^/]+$/.test(pathname);
}
