"use client";

import { useEffect, useState } from "react";
import { fetchNotifications } from "@/services/NotificationService";
import { socketService } from "@/libs/SocketClient";
import { useUser } from "./useUser";
import { getSessionUserId } from "@/utils/authSession";

export const NOTIFICATIONS_READ_EVENT = "ig:notifications-read";
const UNREAD_STATE_EVENT = "ig:notifications-unread-change";

let cachedUserId: string | null = null;
let cachedHasUnread = false;
let inFlightFetch: Promise<boolean> | null = null;

function broadcastUnread(next: boolean) {
  cachedHasUnread = next;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<boolean>(UNREAD_STATE_EVENT, { detail: next })
    );
  }
}

export function notifyNotificationsRead() {
  broadcastUnread(false);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_READ_EVENT));
  }
}

export function useUnreadNotifications(): boolean {
  const { user } = useUser();
  const [hasUnread, setHasUnread] = useState<boolean>(cachedHasUnread);

  const activeUserId = user?._id || user?.id || getSessionUserId();

  useEffect(() => {
    if (!activeUserId) {
      cachedUserId = null;
      cachedHasUnread = false;
      setHasUnread(false);
      return;
    }

    let cancelled = false;

    const loadInitial = async () => {
      if (cachedUserId === activeUserId && !inFlightFetch) {
        if (!cancelled) setHasUnread(cachedHasUnread);
        return;
      }

      if (cachedUserId !== activeUserId) {
        cachedUserId = activeUserId;
        inFlightFetch = null;
      }

      if (!inFlightFetch) {
        inFlightFetch = fetchNotifications()
          .then((list: unknown) => {
            const unread =
              Array.isArray(list) &&
              list.some((item) => Boolean(item && !(item as { isRead?: boolean }).isRead));
            broadcastUnread(unread);
            return unread;
          })
          .catch(() => cachedHasUnread)
          .finally(() => {
            inFlightFetch = null;
          });
      }

      const result = await inFlightFetch;
      if (!cancelled) setHasUnread(result);
    };

    void loadInitial();

    const onSyncUnread = (e: Event) => {
      const next = (e as CustomEvent<boolean>).detail;
      if (typeof next === "boolean") setHasUnread(next);
    };
    const onMarkedRead = () => setHasUnread(false);

    const onSocketNew = (data: { notification: unknown }) => {
      const incoming = data?.notification as { isRead?: boolean } | undefined;
      if (incoming && incoming.isRead !== true) {
        broadcastUnread(true);
      }
    };

    window.addEventListener(UNREAD_STATE_EVENT, onSyncUnread);
    window.addEventListener(NOTIFICATIONS_READ_EVENT, onMarkedRead);

    let socketBound = false;
    try {
      socketService.ensureAuthenticatedSocket();
      socketService.onNotificationNew(onSocketNew);
      socketBound = true;
    } catch {
      // Socket URL unavailable in non-socket environments
    }

    return () => {
      cancelled = true;
      window.removeEventListener(UNREAD_STATE_EVENT, onSyncUnread);
      window.removeEventListener(NOTIFICATIONS_READ_EVENT, onMarkedRead);
      if (socketBound) {
        try {
          socketService.offNotificationNew(onSocketNew);
        } catch {
          // ignore
        }
      }
    };
  }, [activeUserId]);

  return hasUnread;
}
