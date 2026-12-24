import { useCallback, useRef } from "react";

export function useNotification() {
  const activeNotifications = useRef<Set<Notification>>(new Set());

  const requestPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "default") return Notification.permission;
    return Notification.requestPermission();
  }, []);

  const notify = useCallback((
    title: string,
    options?: NotificationOptions & { onClick?: () => void }
  ) => {
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "granted") {
        const { onClick, ...notificationOptions } = options || {};

        let notification: Notification;
        try {
          notification = new Notification(title, {
            ...notificationOptions,
            requireInteraction: false,
          });
        } catch {
          // Mobile browsers may expose Notification but require a service worker to show one.
          return;
        }

        activeNotifications.current.add(notification);

        notification.onclose = () => {
          activeNotifications.current.delete(notification);
        };

        notification.onclick = () => {
          notification.close();
          activeNotifications.current.delete(notification);
          // Focus vào window
          window.focus();
          // Gọi custom onClick handler nếu có
          if (onClick) {
            onClick();
          }
        };

        // Auto close sau 5 giây
        setTimeout(() => {
          if (activeNotifications.current.has(notification)) {
            notification.close();
            activeNotifications.current.delete(notification);
          }
        }, 5000);

        return notification;
      }
    }
  }, []);

  const closeAll = useCallback(() => {
    activeNotifications.current.forEach(notification => {
      notification.close();
    });
    activeNotifications.current.clear();
  }, []);

  return { requestPermission, notify, closeAll };
}