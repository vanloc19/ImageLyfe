"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { checkAuth, exchangeGoogleOAuthCode } from "@/services/AuthService";
import { syncClientContextApi } from "@/services/UserService";
import type { User } from "@/types/Auth";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import {
  clearAuthSession,
  getAccessToken,
  getSessionUser,
  hasSessionHintCookie,
  isSignedOut,
  subscribeAuthSession,
  purgeSensitiveLocalStorage,
} from "@/utils/authSession";

import { isPublicViewRoute } from "@/utils/RouteConfig";

// Deduplicate single-use OAuth exchange across React StrictMode double-effects in development
let inFlightOAuthExchange: Promise<User | null> | null = null;

function readHasOAuthParam(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("oauthCode");
}

function ProtectedContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [hasOAuthParam, setHasOAuthParam] = useState(false);
  const [pendingOAuth, setPendingOAuth] = useState(
    () => Boolean(inFlightOAuthExchange)
  );
  const isPublicRoute = isPublicViewRoute(pathname);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(() =>
    getAccessToken() ? true : null
  );
  const [loading, setLoading] = useState<boolean>(
    () => !isPublicRoute && !getAccessToken()
  );
  const router = useRouter();

  // Synchronously wipe any legacy sensitive localStorage keys & prevent login flash on reload
  useLayoutEffect(() => {
    purgeSensitiveLocalStorage();
    if (readHasOAuthParam()) {
      setHasOAuthParam(true);
      setPendingOAuth(true);
    }
    if (getAccessToken()) {
      setIsAuthenticated(true);
      setLoading(false);
    } else if (hasSessionHintCookie() && !isPublicRoute) {
      // Private routes keep loading shell until silent refresh finishes
      setLoading(true);
    }
  }, [isPublicRoute]);

  useEffect(() => {
    const sync = () => {
      if (isSignedOut()) {
        setIsAuthenticated(false);
        setLoading(false);
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && isSignedOut()) window.location.replace("/accounts/login");
    };
    const unsubscribe = subscribeAuthSession(sync);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      unsubscribe();
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const verifyUserAuth = async () => {
      try {
        // 1. Handle single-use Google OAuth redirect code (?oauthCode=...) without exposing JWT in URL
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          const oauthCode = params.get("oauthCode");
          if (oauthCode && !inFlightOAuthExchange) {
            setPendingOAuth(true);
            params.delete("oauthCode");
            const nextQuery = params.toString();
            const cleanUrl = nextQuery
              ? `${window.location.pathname}?${nextQuery}`
              : window.location.pathname;
            window.history.replaceState({}, "", cleanUrl);

            inFlightOAuthExchange = exchangeGoogleOAuthCode(oauthCode).finally(
              () => {
                inFlightOAuthExchange = null;
              }
            );
          }

          if (inFlightOAuthExchange) {
            setPendingOAuth(true);
            const oauthUser = await inFlightOAuthExchange;
            if (cancelled) return;
            if (oauthUser) {
              setIsAuthenticated(true);
              setLoading(false);
              return;
            }
          }
        }

        // Skip redundant /check when oauthCode was just stripped after a successful exchange
        if (!hasOAuthParam && getAccessToken() && getSessionUser()) {
          setIsAuthenticated(true);
          return;
        }

        // 2. Validate existing RAM token or silently rotate HttpOnly refresh cookie (`ig_rt`)
        const user: User | null = await checkAuth();
        if (cancelled) return;

        if (user) {
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
          clearAuthSession();
          if (!isPublicRoute) {
            router.replace("/accounts/login?reauth=1");
          }
        }
      } catch {
        if (cancelled) return;
        setIsAuthenticated(false);
        clearAuthSession();
        if (!isPublicRoute) {
          router.replace("/accounts/login?reauth=1");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setPendingOAuth(false);
          setHasOAuthParam(false);
        }
      }
    };

    verifyUserAuth();
    return () => {
      cancelled = true;
    };
  }, [router, isPublicRoute, hasOAuthParam]);

  // Sync real IP GeoLocation & device/browser/OS hints once per authenticated session
  useEffect(() => {
    if (isAuthenticated === true) {
      void syncClientContextApi();
    }
  }, [isAuthenticated]);

  // Keep the public login/Home tree out of the first callback paint as well as hydration.
  if (pendingOAuth || hasOAuthParam) return <LoadingSpinner />;

  if (isPublicRoute) {
    return <>{children}</>;
  }

  // While silent refresh is in progress or redirecting unauthenticated visitors to /accounts/login,
  // keep the full-screen Loading splash so no blank or half-mounted UI flashes.
  if (loading || !isAuthenticated) {
    return <LoadingSpinner />;
  }

  return <>{children}</>;
}

export default function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ProtectedContent>{children}</ProtectedContent>;
}
