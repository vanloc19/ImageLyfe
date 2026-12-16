"use client";

import React, { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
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
