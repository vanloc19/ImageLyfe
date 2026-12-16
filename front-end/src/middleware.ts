import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isAuthRoute, isPublicContentRoute } from "@/utils/RouteConfig";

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
    "/((?!api|_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|woff2?|ttf|map|html)$).*)",
  ],
};
