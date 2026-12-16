"use client";

import { useEffect, useState } from "react";
import HomeClient from "./HomeClient";
import LoginComponent from "@/components/auth/LoginContainer";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import {
  getAccessToken,
  hasSessionHintCookie,
  isAccountSwitchInProgress,
  isOAuthInFlight,
  subscribeAuthSession,
} from "@/utils/authSession";

interface HomeGateProps {
  initialHasSession: boolean;
  initialPendingOAuth?: boolean;
}

export default function HomeGate({
  initialHasSession,
  initialPendingOAuth = false,
}: HomeGateProps) {
  const [hasSession, setHasSession] = useState<boolean>(
    () => initialHasSession || Boolean(getAccessToken())
  );
  const [pendingOAuth, setPendingOAuth] = useState<boolean>(
    () =>
      !getAccessToken() &&
      (Boolean(initialPendingOAuth) ||
        isOAuthInFlight() ||
        (typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).has("oauthCode")))
  );
  const [restoring, setRestoring] = useState<boolean>(
    () => (initialHasSession || hasSessionHintCookie()) && !getAccessToken()
  );

  useEffect(() => {
    let cancelled = false;
    const syncAuth = () => {
      if (cancelled) return;
      const hasOAuthCode =
        new URLSearchParams(window.location.search).has("oauthCode") ||
        isOAuthInFlight();
      const authed = Boolean(getAccessToken());
      const switching = isAccountSwitchInProgress();
      setHasSession(authed);
      setPendingOAuth(Boolean((hasOAuthCode || switching) && !authed));
      if (authed) {
        setRestoring(false);
      } else if (!hasOAuthCode && !switching && !hasSessionHintCookie()) {
        setRestoring(false);
      }
    };

    // ProtectedRoute owns bootstrap/OAuth; this gate only observes its outcome.
    const unsubscribe = subscribeAuthSession(() => {
      syncAuth();
    });
    syncAuth();

    // Safety ceiling: if silent refresh never hydrates within 6s and OAuth isn't running,
    // allow falling through cleanly instead of spinning forever.
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled && !isOAuthInFlight() && !isAccountSwitchInProgress()) {
        setRestoring(false);
        setPendingOAuth(false);
      }
    }, 6000);

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [initialHasSession]);

  if (pendingOAuth || restoring || isOAuthInFlight() || isAccountSwitchInProgress()) {
    return <LoadingSpinner />;
  }

  if (!hasSession) {
    return <LoginComponent />;
  }

  return <HomeClient />;
}
