"use client";
import { useEffect } from "react";
import { useNotification } from "@/hooks/useNotification";
import { initTabAlertAudioUnlock, clearUnreadTabTitle, ensureUnreadTabTitleRestored } from "@/utils/tabAlert";
import { subscribeAuthSession } from "@/utils/authSession";

export default function NotificationPermissionRequester() {
  const { closeAll } = useNotification();

  useEffect(() => {
    ensureUnreadTabTitleRestored();
    // Do not auto-prompt Notification permission on load; unlock audio for in-tab alerts instead.
    initTabAlertAudioUnlock();
    const unsubscribe = subscribeAuthSession(() => {
      if (document.cookie.includes("ig_signed_out=1")) clearUnreadTabTitle();
    });

    const handleBeforeUnload = () => {
      closeAll();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      unsubscribe();
      closeAll();
    };
  }, [closeAll]);

  return null;
}
