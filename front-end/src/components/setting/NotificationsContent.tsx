"use client";

import React, { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { useNotification } from "@/hooks/useNotification";
import { playSoftNotificationChime } from "@/utils/tabAlert";
import { updateProfile } from "@/services/UserService";
import styles from "./SettingsView.module.scss";

interface NotifPrefs {
  pauseAll: boolean;
  likes: boolean;
  comments: boolean;
  follows: boolean;
  messages: boolean;
}

const DEFAULT_PREFS: NotifPrefs = {
  pauseAll: false,
  likes: true,
  comments: true,
  follows: true,
  messages: true,
};

export default function NotificationsContent() {
  const { user, updateCurrentUser } = useUser();
  const { requestPermission, notify } = useNotification();
  const [permission, setPermission] = useState<NotificationPermission>();
  useEffect(() => {
    if (!("Notification" in window)) return;
    const sync = () => setPermission(Notification.permission);
    sync();
    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, []);

  const enableAlerts = async () => {
    void playSoftNotificationChime();
    try {
      setPermission(await requestPermission());
    } catch {
      setStatus({ type: "error", text: "Không thể xin quyền thông báo. Hãy kiểm tra cài đặt trang web trong trình duyệt." });
    }
  };

  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_PREFS);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user?.notificationPreferences) return;
    setPrefs({
      pauseAll: Boolean(user.notificationPreferences.pauseAll),
      likes: user.notificationPreferences.likes ?? true,
      comments: user.notificationPreferences.comments ?? true,
      follows: user.notificationPreferences.follows ?? true,
      messages: user.notificationPreferences.messages ?? true,
    });
  }, [user]);

  const testNotification = () => {
    const test = notify("Thông báo thử ImageLyfe", { body: "Đây là thông báo thử từ trình duyệt.", icon: "/icon-192.png" });
    const failed = () => setStatus({ type: "error", text: "Không gửi được thông báo. Hãy kiểm tra quyền của trang web trong trình duyệt." });
    if (!test) return failed();
    setStatus({ type: "success", text: "Đã gửi yêu cầu. Nếu không thấy biểu ngữ, hãy kiểm tra chế độ Không làm phiền và quyền thông báo của trình duyệt trong hệ điều hành." });
    test.onerror = failed;
  };

  const togglePref = async (key: keyof NotifPrefs) => {
    const prev = prefs;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setSavingKey(key);
    setStatus(null);

    try {
      const response = await updateProfile({ notificationPreferences: next });
      if (response.success && response.user) {
        updateCurrentUser(response.user);
        setStatus({
          type: "success",
          text: "Đã cập nhật tùy chọn thông báo.",
        });
      }
    } catch (error) {
      setPrefs(prev);
      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể lưu cài đặt thông báo.",
      });
    } finally {
      setSavingKey(null);
    }
  };

  const items: {
    key: keyof NotifPrefs;
    title: string;
    desc: string;
    isMaster?: boolean;
  }[] = [
    {
      key: "pauseAll",
      title: "Tạm dừng tất cả thông báo",
      desc: "Tạm tắt thông báo đẩy cho mọi hoạt động tương tác mới.",
      isMaster: true,
    },
    {
      key: "likes",
      title: "Lượt thích",
      desc: "Nhận thông báo khi ai đó thích bài viết hoặc bình luận của bạn.",
    },
    {
      key: "comments",
      title: "Bình luận",
      desc: "Nhận thông báo khi có bình luận hoặc lượt trả lời mới.",
    },
    {
      key: "follows",
      title: "Người theo dõi mới",
      desc: "Nhận thông báo khi có người bắt đầu theo dõi tài khoản của bạn.",
    },
    {
      key: "messages",
      title: "Tin nhắn Direct",
      desc: "Nhận thông báo khi có tin nhắn hoặc cuộc gọi mới.",
    },
  ];

  return (
    <div className={styles.formStack}>
      <div className={styles.card}>
        <p className={styles.toggleTitle}>Thông báo trình duyệt</p>
        <p className={styles.toggleDesc} role="status">
          {permission === "granted"
            ? "Đã cho phép thông báo trên trình duyệt này."
            : permission === "denied"
              ? "Trình duyệt đã chặn thông báo. Hãy cho phép thông báo trong phần cài đặt trang web."
              : permission === "default"
                ? "Nhận thông báo tin nhắn và cuộc gọi khi bạn mở tab khác."
                : "Thông báo trình duyệt không khả dụng trên thiết bị này."}
        </p>
        <button
          type="button"
          className={`${styles.primarySmallBtn} mt-3`}
          onClick={permission === "default" ? enableAlerts : () => void playSoftNotificationChime()}
        >
          {permission === "default" ? "Bật thông báo trình duyệt" : "Thử âm báo"}
        </button>
        {permission === "granted" && (
          <button type="button" className={`${styles.primarySmallBtn} mt-3 ms-2`} onClick={testNotification}>
            Thử thông báo máy tính
          </button>
        )}
      </div>
      {items.map((item) => {
        const disabledByMaster = !item.isMaster && prefs.pauseAll;
        const checked = prefs[item.key];
        return (
          <div
            key={item.key}
            className={`${styles.card} ${
              disabledByMaster ? styles.cardMuted : ""
            }`}
          >
            <div className={styles.toggleRow}>
              <div className={styles.toggleTextWrap}>
                <p className={styles.toggleTitle}>{item.title}</p>
                <p className={styles.toggleDesc}>{item.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={item.title}
                disabled={disabledByMaster || savingKey === item.key}
                onClick={() => togglePref(item.key)}
                className={`${styles.switchBtn} ${
                  checked ? styles.switchBtnOn : ""
                }`}
              >
                <span className={styles.switchKnob} />
              </button>
            </div>
          </div>
        );
      })}

      {status && (
        <div
          role="status"
          className={`${styles.statusBanner} ${
            status.type === "success"
              ? styles.statusSuccess
              : styles.statusError
          }`}
        >
          {status.text}
        </div>
      )}
    </div>
  );
}
