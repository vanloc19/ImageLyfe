"use client";

import { useEffect } from "react";
import { Check, X } from "lucide-react";
import styles from "./LoadingOverlay.module.scss";

export const SUCCESS_HOLD_MS = 1200;

export interface LoadingOverlayProps {
  status?: "uploading" | "success" | "error" | null;
  errorMessage?: string;
  onClose?: () => void;
  onRetry?: () => void;
  uploadingText?: string;
  successTitle?: string;
  successText?: string;
  errorTitle?: string;
  label?: string;
}

export default function LoadingOverlay({
  status = "uploading",
  errorMessage = "Đăng bài thất bại",
  onClose,
  onRetry,
  uploadingText = "Đang đăng bài viết...",
  successTitle = "Đã chia sẻ bài viết",
  successText = "Đã chia sẻ bài viết của bạn.",
  errorTitle = "Không thể đăng bài",
  label,
}: LoadingOverlayProps) {
  const isLocked = status === "uploading";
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
    label || (status === "uploading" ? "Đang chia sẻ" : status === "success" ? successTitle : errorTitle);

  return (
    <div
      className={styles.modalOverlay}
      role="dialog"
      aria-modal="true"
      aria-busy={isLocked}
      aria-label={headerTitle}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!isLocked && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={styles.dialog} onMouseDown={(e) => e.stopPropagation()}>
        <div className={styles.dialogHeader}>
          <span>{headerTitle}</span>
          {!isLocked && onClose && (
            <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Đóng">
              <X size={20} />
            </button>
          )}
        </div>
        <div className={styles.dialogBody}>
          {status === "uploading" && (
            <>
              <div className={`${styles.ring} ${styles.ringSpin}`}><div className={styles.ringInner} /></div>
              <p className={styles.statusText}>{uploadingText}</p>
            </>
          )}
          {status === "success" && (
            <>
              <div className={styles.ring}><div className={styles.ringInner}><Check size={40} strokeWidth={2.4} className="text-[var(--ig-primary-text)]" /></div></div>
              <p className={styles.statusText}>{successText}</p>
            </>
          )}
          {status === "error" && (
            <>
              <div className={styles.errorRing}><X size={36} strokeWidth={2} /></div>
              <p className={styles.statusText}>{errorMessage}</p>
              {onClose && <button type="button" className={styles.retryBtn} onClick={onRetry ?? onClose}>{onRetry ? 'Thử lại' : 'Đóng'}</button>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
