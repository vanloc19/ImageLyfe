"use client";

import React, { useEffect } from "react";
import { Check, AlertCircle, X } from "lucide-react";
import styles from "./LoadingOverlay.module.scss";

interface LoadingComponentProps {
  status?: "uploading" | "success" | "error" | null;
  errorMessage?: string;
  onClose?: () => void;
  uploadingText?: string;
  successTitle?: string;
  successText?: string;
  errorTitle?: string;
}

export default function LoadingComponent({
  status = "uploading",
  errorMessage = "Đăng bài thất bại",
  onClose,
  uploadingText = "Đang đăng bài viết...",
  successTitle = "Đã chia sẻ bài viết",
  successText = "Đã chia sẻ bài viết của bạn.",
  errorTitle = "Không thể đăng bài",
}: LoadingComponentProps) {
  const isLocked = status === "uploading";

  // Strictly block Escape key while uploading so user cannot dismiss or interrupt publishing
  useEffect(() => {
    if (!isLocked) return;
    const blockEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", blockEscape, true);
    return () => window.removeEventListener("keydown", blockEscape, true);
  }, [isLocked]);

  const headerTitle =
    status === "uploading"
      ? "Đang chia sẻ"
      : status === "success"
      ? successTitle
      : errorTitle;

  return (
    <div
      className={styles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-busy={isLocked}
      aria-label={headerTitle}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!isLocked && e.target === e.currentTarget && onClose) {
          onClose();
        }
      }}
    >
      <div
        className={styles.dialog}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className={styles.dialogHeader}>
          <span>{headerTitle}</span>
          {!isLocked && onClose && (
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              aria-label="Đóng"
            >
              <X size={20} />
            </button>
          )}
        </div>

        <div className={styles.dialogBody}>
          {status === "uploading" && (
            <>
              <div className={`${styles.ring} ${styles.ringSpin}`}>
                <div className={styles.ringInner} />
              </div>
              <p className={styles.statusText}>{uploadingText}</p>
              <p className={styles.subText}>
                Vui lòng giữ nguyên trang cho đến khi hoàn tất.
              </p>
            </>
          )}

          {status === "success" && (
            <>
              <div className={styles.ring}>
                <div className={styles.ringInner}>
                  <Check size={40} strokeWidth={2.4} className="text-[var(--ig-primary-text)]" />
                </div>
              </div>
              <p className={styles.statusText}>{successText}</p>
            </>
          )}

          {status === "error" && (
            <>
              <div className={styles.errorRing}>
                <AlertCircle size={36} strokeWidth={2} />
              </div>
              <p className={styles.statusText}>{errorMessage}</p>
              {onClose && (
                <button
                  type="button"
                  className={styles.retryBtn}
                  onClick={onClose}
                >
                  Đóng
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
