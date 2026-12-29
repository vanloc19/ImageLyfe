"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { reportProblemApi } from "@/services/UserService";
import ActionOverlay, { SUCCESS_HOLD_MS } from "@/components/common/ActionOverlay";

interface ReportProblemModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORIES: Array<{
  value: "ui" | "feature" | "account" | "performance" | "other";
  label: string;
}> = [
  { value: "ui", label: "Lỗi giao diện" },
  { value: "feature", label: "Lỗi tính năng" },
  { value: "account", label: "Tài khoản & bảo mật" },
  { value: "performance", label: "Hiệu năng / tải chậm" },
  { value: "other", label: "Khác" },
];

export default function ReportProblemModal({
  open,
  onClose,
}: ReportProblemModalProps) {
  const [category, setCategory] = useState<
    "ui" | "feature" | "account" | "performance" | "other"
  >("feature");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !submittedMsg) return;
    const timer = window.setTimeout(onClose, SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [open, submittedMsg, onClose]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmittedMsg(null);
    setDescription("");
    setCategory("feature");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, submitting]);

  if (!open || typeof document === "undefined") return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || description.trim().length < 3) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await reportProblemApi({
        category,
        description: description.trim(),
        pageUrl: typeof window !== "undefined" ? window.location.pathname : "",
      });
      setSubmittedMsg(res.message);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể gửi báo cáo sự cố"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Báo cáo sự cố"
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{
        zIndex: 1200,
        backgroundColor: "rgba(0, 0, 0, 0.65)",
      }}
      onClick={onClose}
    >
      <div
        data-report-problem-modal="true"
        className="w-full max-w-[440px] rounded-xl overflow-hidden"
        style={{
          backgroundColor: "var(--ig-elevated-background)",
          border: "1px solid var(--ig-elevated-separator)",
          boxShadow: "var(--ig-strong-shadow)",
          color: "var(--ig-primary-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {submitting && <ActionOverlay status="uploading" label="Đang gửi báo cáo" uploadingText="Đang gửi báo cáo..." />}
        {error && <ActionOverlay status="error" label="Không thể gửi báo cáo" errorMessage={error} onClose={() => setError(null)} />}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: "1px solid var(--ig-separator)" }}
        >
          <span className="w-8" />
          <h2 className="text-ig-body font-semibold">Báo cáo sự cố</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
            style={{ color: "var(--ig-primary-text)" }}
          >
            <X size={20} />
          </button>
        </div>

        {submittedMsg ? (
          <ActionOverlay status="success" label="Đã gửi báo cáo" successText={submittedMsg} onClose={onClose} />
        ) : (
          <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
            <div>
              <span
                className="block text-ig-meta font-medium mb-2"
                style={{ color: "var(--ig-secondary-text)" }}
              >
                Loại sự cố
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((item) => {
                  const selected = category === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setCategory(item.value)}
                      className="px-3 py-1.5 rounded-full text-ig-meta font-medium cursor-pointer transition-colors"
                      style={{
                        backgroundColor: selected
                          ? "var(--ig-primary-button)"
                          : "var(--ig-secondary-background)",
                        color: selected
                          ? "var(--ig-text-on-color)"
                          : "var(--ig-primary-text)",
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <textarea
                rows={4}
                maxLength={2000}
                placeholder="Hãy mô tả chi tiết sự cố bạn gặp phải hoặc tính năng cần cải thiện..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-ig-body outline-none resize-none"
                style={{
                  backgroundColor: "var(--ig-secondary-background)",
                  color: "var(--ig-input-text-primary)",
                  border: "1px solid var(--ig-elevated-separator)",
                }}
                autoFocus
              />
            </div>

            {error && (
              <p
                role="alert"
                className="text-ig-meta"
                style={{ color: "var(--ig-error-or-destructive)" }}
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || description.trim().length < 3}
              className="w-full py-2.5 rounded-lg text-ig-body font-semibold cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--ig-primary-button)",
                color: "var(--ig-text-on-color)",
              }}
            >
              {submitting ? "Đang gửi báo cáo..." : "Gửi báo cáo"}
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
