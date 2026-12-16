"use client";

import React, { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { updateProfile } from "@/services/UserService";
import styles from "./SettingsView.module.scss";

export default function PrivacyContent() {
  const { user, updateCurrentUser } = useUser();
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.isPrivate));
  const [showActivityStatus, setShowActivityStatus] = useState(
    typeof user?.showActivityStatus === "boolean"
      ? user.showActivityStatus
      : true
  );
  const [savingField, setSavingField] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    setIsPrivate(Boolean(user.isPrivate));
    setShowActivityStatus(
      typeof user.showActivityStatus === "boolean"
        ? user.showActivityStatus
        : true
    );
  }, [user]);

  const handleTogglePrivate = async () => {
    const nextValue = !isPrivate;
    setIsPrivate(nextValue);
    setSavingField("isPrivate");
    setStatus(null);
    try {
      const response = await updateProfile({ isPrivate: nextValue });
      if (response.success && response.user) {
        updateCurrentUser(response.user);
        setStatus({
          type: "success",
          text: nextValue
            ? "Đã chuyển sang tài khoản riêng tư."
            : "Đã chuyển sang tài khoản công khai.",
        });
      }
    } catch (error) {
      setIsPrivate(!nextValue);
      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể cập nhật quyền riêng tư.",
      });
    } finally {
      setSavingField(null);
    }
  };

  const handleToggleActivity = async () => {
    const nextValue = !showActivityStatus;
    setShowActivityStatus(nextValue);
    setSavingField("showActivityStatus");
    setStatus(null);
    try {
      const response = await updateProfile({ showActivityStatus: nextValue });
      if (response.success && response.user) {
        updateCurrentUser(response.user);
        setStatus({
          type: "success",
          text: nextValue
            ? "Đã bật hiển thị trạng thái hoạt động."
            : "Đã ẩn trạng thái hoạt động của bạn.",
        });
      }
    } catch (error) {
      setShowActivityStatus(!nextValue);
      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể cập nhật trạng thái hoạt động.",
      });
    } finally {
      setSavingField(null);
    }
  };

  return (
    <div className={styles.formStack}>
      <div className={styles.card}>
        <div className={styles.toggleRow}>
          <div className={styles.toggleTextWrap}>
            <p className={styles.toggleTitle}>Tài khoản riêng tư</p>
            <p className={styles.toggleDesc}>
              Khi tài khoản của bạn ở chế độ công khai, mọi người trên hoặc
              ngoài Imagelyfe đều có thể xem trang cá nhân và bài viết của bạn.
              Khi tài khoản ở chế độ riêng tư, chỉ những người theo dõi mà bạn
              phê duyệt mới có thể xem nội dung bạn chia sẻ.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isPrivate}
            aria-label="Tài khoản riêng tư"
            disabled={savingField === "isPrivate"}
            onClick={handleTogglePrivate}
            className={`${styles.switchBtn} ${
              isPrivate ? styles.switchBtnOn : ""
            }`}
          >
            <span className={styles.switchKnob} />
          </button>
        </div>
      </div>

      <div className={styles.card}>
        <div className={styles.toggleRow}>
          <div className={styles.toggleTextWrap}>
            <p className={styles.toggleTitle}>Hiển thị trạng thái hoạt động</p>
            <p className={styles.toggleDesc}>
              Cho phép tài khoản bạn theo dõi và bất kỳ ai bạn nhắn tin nhìn
              thấy thời điểm gần nhất bạn hoạt động hoặc đang trực tuyến trên
              Imagelyfe.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showActivityStatus}
            aria-label="Hiển thị trạng thái hoạt động"
            disabled={savingField === "showActivityStatus"}
            onClick={handleToggleActivity}
            className={`${styles.switchBtn} ${
              showActivityStatus ? styles.switchBtnOn : ""
            }`}
          >
            <span className={styles.switchKnob} />
          </button>
        </div>
      </div>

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
