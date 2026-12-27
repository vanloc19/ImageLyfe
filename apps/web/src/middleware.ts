import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isAuthRoute, isPublicContentRoute } from "@/utils/RouteConfig";
import {
  isLegacyVirtualPostId,
  isLegacyVirtualStoryId,
  toVirtualPostPublicId,
  toVirtualStoryPublicId,
} from "@/utils/virtualPostIds";

export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  const signedOut = request.cookies.get("ig_signed_out")?.value === "1";
  const hasRefreshCookie =
    !signedOut &&
    Boolean(
      request.cookies.get("ig_rt")?.value || request.cookies.get("token")?.value,
    );
  const hasSessionHint =
    !signedOut && request.cookies.get("ig_session_hint")?.value === "1";
  const hasAnySession = hasRefreshCookie || hasSessionHint;

  // Auth pages: if user already holds an active refresh cookie (and isn't forcing reauth),
  // send them straight to Home without showing the login screen.
  if (isAuthRoute(pathname)) {
    if (hasRefreshCookie && searchParams.get("reauth") !== "1") {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  // Permanent 301 for legacy virtual post IDs (`vpost_*`) on both watch pages and plural alias.
  const legacyPostMatch = /^\/(reels|post|posts)\/([^/]+)$/.exec(pathname);
  if (legacyPostMatch) {
    const [, prefix, rawId] = legacyPostMatch;
    const id = decodeURIComponent(rawId);
    if (isLegacyVirtualPostId(id)) {
      const publicId = toVirtualPostPublicId(id);
      const targetPrefix = prefix === "reels" ? "reels" : "post";
      return NextResponse.redirect(
        new URL(`/${targetPrefix}/${encodeURIComponent(publicId)}`, request.url),
        301,
      );
    }
  }

  // Permanent 301 for legacy virtual story IDs (`vstory_*`) to clean 24-hex public IDs.
  const legacyStoryMatch = /^\/story\/([^/]+)$/.exec(pathname);
  if (legacyStoryMatch) {
    const id = decodeURIComponent(legacyStoryMatch[1]);
    if (isLegacyVirtualStoryId(id)) {
      const publicId = toVirtualStoryPublicId(id);
      const nextUrl = new URL(`/story/${encodeURIComponent(publicId)}`, request.url);
      nextUrl.search = request.nextUrl.search;
      return NextResponse.redirect(nextUrl, 301);
    }
  }

  // Canonicalize plural /posts/<id> to /post/<id> with a clean HTTP 308 permanent redirect
  if (pathname.startsWith("/posts/") && pathname.length > "/posts/".length) {
    const rest = pathname.slice("/posts/".length);
    return NextResponse.redirect(new URL(`/post/${rest}`, request.url), 308);
  }

  // Allow one-time Google OAuth exchange landing on `/`
  if (pathname === "/" && searchParams.has("oauthCode")) {
    return NextResponse.next();
  }

  // Public content routes (SEO profiles, posts, reels, explore, stories) remain accessible
  if (isPublicContentRoute(pathname)) {
    return NextResponse.next();
  }

  // Protected routes (`/messages`, `/setting`, `/call-modal`):
  // redirect unauthenticated visitors cleanly at the Edge before rendering any shell.
  if (!hasAnySession) {
    return NextResponse.redirect(new URL("/accounts/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap(?:-[a-z]+)?\\.xml|video-sitemap\\.xml|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|woff2?|ttf|map|html|txt)$).*)",
  ],
};
