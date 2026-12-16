"use client";
import { useEffect } from "react";
import { useNotification } from "@/hooks/useNotification";
import { initTabAlertAudioUnlock } from "@/utils/tabAlert";

export default function NotificationPermissionRequester() {
  const { closeAll } = useNotification();

  useEffect(() => {
    // Do not auto-prompt Notification permission on load; unlock audio for in-tab alerts instead.
    initTabAlertAudioUnlock();

    const handleBeforeUnload = () => {
      closeAll();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      closeAll();
    };
  }, [closeAll]);

  return null;
}
