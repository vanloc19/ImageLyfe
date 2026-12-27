"use client";

import { useEffect, useState } from "react";
import HomeClient from "./HomeClient";
import LoginComponent from "@/components/auth/LoginContainer";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import {
  getAccessToken,
  hasHomeSessionBooted,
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
    () =>
      (initialHasSession || hasSessionHintCookie()) &&
      !getAccessToken() &&
      !hasHomeSessionBooted()
  );
  const [alreadyBooted, setAlreadyBooted] = useState<boolean>(() =>
    hasHomeSessionBooted()
  );

  const [authResolved, setAuthResolved] = useState<boolean>(() =>
    Boolean(getAccessToken())
  );

  useEffect(() => {
    setAlreadyBooted(hasHomeSessionBooted());
    let cancelled = false;
    const syncAuth = () => {
      if (cancelled) return;
      const hasOAuthCode =
        new URLSearchParams(window.location.search).has("oauthCode") ||
        isOAuthInFlight();
      const authed = Boolean(getAccessToken());
      const switching = isAccountSwitchInProgress();
      const booted = hasHomeSessionBooted();
      setAlreadyBooted(booted);
      setHasSession(authed);
      setPendingOAuth(Boolean((hasOAuthCode || switching) && !authed));
      if (authed) {
        setAuthResolved(true);
        setRestoring(false);
      } else if (!hasOAuthCode && !switching && !hasSessionHintCookie()) {
        setAuthResolved(true);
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

  if (pendingOAuth || isOAuthInFlight() || isAccountSwitchInProgress()) {
    return <LoadingSpinner />;
  }

  // When a session cookie exists (including reloads), render HomeClient skeletons directly
  // instead of covering the viewport with the full-screen "from ImageLyfe" splash.
  if (hasSession || initialHasSession || (alreadyBooted && hasSessionHintCookie())) {
    if (authResolved && !hasSession && !hasSessionHintCookie()) {
      return <LoginComponent />;
    }
    return <HomeClient />;
  }

  if (restoring) {
    return <LoadingSpinner />;
  }

  return <LoginComponent />;
}
