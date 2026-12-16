"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import SiderBar from "@/components/navigation/NavigationSidebar";
import Footer from "@/components/common/Footer";
import MainContent from "./MainContent";
import NotificationPermissionRequester from "@/components/notification/NotificationPermissionRequester";
import GlobalMessengerNotificationListener from "@/components/notification/GlobalMessengerNotificationListener";

const MessengerPreview = dynamic(
  () => import("@/components/messenger/MessengerPreview"),
  { ssr: false },
);
import {
  getAccessToken,
  hasSessionHintCookie,
  subscribeAuthSession,
} from "@/utils/authSession";

interface AppShellProps {
  initialHasSession: boolean;
  children: React.ReactNode;
}

export default function AppShell({
  initialHasSession,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [hasSession, setHasSession] = useState<boolean>(
    () => initialHasSession || Boolean(getAccessToken() || hasSessionHintCookie())
  );

  useEffect(() => {
    const syncSession = () => {
      const hasOAuthCode =
        typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).has("oauthCode");
      setHasSession(
        Boolean(getAccessToken() || hasSessionHintCookie() || hasOAuthCode)
      );
    };
    syncSession();
    return subscribeAuthSession(syncSession);
  }, [pathname]);

  const isGuestRootLanding = pathname === "/" && !hasSession;

  if (isGuestRootLanding) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        <div style={{ flex: 1 }}>{children}</div>
        <Footer type="login" />
      </div>
    );
  }

  return (
    <>
      <NotificationPermissionRequester />
      <GlobalMessengerNotificationListener />
      <MessengerPreview />
      <div style={{ display: "flex", minHeight: "100vh" }}>
        <SiderBar />
        <div
          style={{
            flex: 1,
            minWidth: 0,
            width: "100%",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <MainContent>{children}</MainContent>
          <Footer type="home" />
        </div>
      </div>
    </>
  );
}
