"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { uploadAvatar, deleteAvatar } from "@/services/UserService";
import { useUser } from "@/hooks/useUser";
import styles from "./UploadAvatarModal.module.scss";

const DEFAULT_AVATAR_URL =
  "https://thumbs.dreamstime.com/b/default-avatar-profile-icon-vector-social-media-user-portrait-176256935.jpg";

interface UploadAvatarProps {
  currentAvatar?: string;
  onClose?: () => void;
  onAvatarChange?: (newAvatarUrl: string | null) => void;
}

export default function UploadAvatar({
  currentAvatar,
  onClose,
  onAvatarChange,
}: UploadAvatarProps) {
  const { user, updateCurrentUser } = useUser();
  const [busyAction, setBusyAction] = useState<"upload" | "delete" | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveAvatar = currentAvatar ?? user?.profilePicture ?? "";
  const canRemoveCurrent =
    Boolean(effectiveAvatar) && effectiveAvatar !== DEFAULT_AVATAR_URL;

  const handleClose = useCallback(() => {
    if (busyAction) return;
    setIsClosing(true);
    setTimeout(() => {
      onClose?.();
    }, 150);
  }, [busyAction, onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange
    e.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setErrorMsg("Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WEBP).");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("Kích thước ảnh không được vượt quá 5MB.");
      return;
    }

    try {
      setErrorMsg(null);
      setBusyAction("upload");

      const response = await uploadAvatar(file);
      const nextUrl =
        response.profilePicture || response.user?.profilePicture || "";

      if (response.success && nextUrl) {
        updateCurrentUser({
          ...(response.user || {}),
          profilePicture: nextUrl,
        });
        onAvatarChange?.(nextUrl);
        setBusyAction(null);
        setIsClosing(true);
        setTimeout(() => {
          onClose?.();
        }, 150);
        return;
      }

      throw new Error(response.message || "Không nhận được ảnh đại diện mới.");
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "Không thể tải ảnh đại diện lên. Vui lòng thử lại."
      );
      setBusyAction(null);
    }
  };

  const handleDeleteAvatar = async () => {
    try {
      setErrorMsg(null);
      setBusyAction("delete");

      const response = await deleteAvatar();
      if (response.success) {
        const nextUrl =
          response.profilePicture ||
          response.user?.profilePicture ||
          DEFAULT_AVATAR_URL;

        updateCurrentUser({
          ...(response.user || {}),
          profilePicture: nextUrl,
        });
        onAvatarChange?.(nextUrl);
        setBusyAction(null);
        setIsClosing(true);
        setTimeout(() => {
          onClose?.();
        }, 150);
        return;
      }

      throw new Error(response.message || "Không thể gỡ ảnh đại diện.");
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "Không thể gỡ ảnh đại diện. Vui lòng thử lại."
      );
      setBusyAction(null);
    }
  };

  return (
    <div
      className={`${styles.overlay} ${isClosing ? styles.overlayClosing : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ig-avatar-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className={`${styles.dialog} ${isClosing ? styles.dialogClosing : ""}`}
      >
        <div className={styles.header}>
          <h3 id="ig-avatar-modal-title" className={styles.title}>
            Thay đổi ảnh đại diện
          </h3>

          {busyAction && (
            <div className={styles.statusRow} aria-live="polite">
              <span className={styles.spinner} />
              <span>
                {busyAction === "upload"
                  ? "Đang tải ảnh lên..."
                  : "Đang gỡ ảnh hiện tại..."}
              </span>
            </div>
          )}

          {errorMsg && (
            <p className={styles.errorText} role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept="image/*"
          className="hidden"
          aria-label="Chọn tệp ảnh đại diện"
        />

        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.actionBtn} ${styles.uploadBtn}`}
            disabled={busyAction !== null}
            onClick={() => fileInputRef.current?.click()}
          >
            Tải ảnh lên
          </button>

          {canRemoveCurrent && (
            <button
              type="button"
              className={`${styles.actionBtn} ${styles.removeBtn}`}
              disabled={busyAction !== null}
              onClick={handleDeleteAvatar}
            >
              Gỡ ảnh hiện tại
            </button>
          )}

          <button
            type="button"
            className={`${styles.actionBtn} ${styles.cancelBtn}`}
            disabled={busyAction !== null}
            onClick={handleClose}
          >
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
}
