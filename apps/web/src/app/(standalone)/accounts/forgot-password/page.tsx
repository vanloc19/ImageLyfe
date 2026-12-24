"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound } from "lucide-react";
import {
  requestPasswordResetApi,
  resetPasswordWithCodeApi,
} from "@/services/AuthService";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<"request" | "verify" | "done">("request");
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devResetCode, setDevResetCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !identifier.trim()) return;
    setSubmitting(true);
    setError(null);
    setInfoMessage(null);
    setDevResetCode(null);
    try {
      const res = await requestPasswordResetApi(identifier.trim());
      setInfoMessage(res.message);
      if (res.devResetCode) {
        setDevResetCode(res.devResetCode);
      }
      setStep("verify");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Không thể gửi yêu cầu đặt lại mật khẩu"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || code.trim().length < 6 || newPassword.length < 6) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await resetPasswordWithCodeApi({
        identifier: identifier.trim(),
        code: code.trim(),
        newPassword,
      });
      setInfoMessage(res.message);
      setStep("done");
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể đặt lại mật khẩu"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-dvh flex items-center justify-center px-4 py-10"
      style={{
        backgroundColor: "var(--ig-primary-background)",
        color: "var(--ig-primary-text)",
      }}
    >
      <div
        className="w-full max-w-[400px] rounded-xl p-6 space-y-4"
        style={{
          backgroundColor: "var(--ig-elevated-background)",
          border: "1px solid var(--ig-elevated-separator)",
          boxShadow: "var(--ig-strong-shadow)",
        }}
      >
        <div className="flex flex-col items-center text-center gap-2">
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center"
            style={{
              border: "1.5px solid var(--ig-primary-text)",
              color: "var(--ig-primary-text)",
            }}
          >
            {step === "done" ? (
              <CheckCircle2 size={24} color="var(--ig-success)" />
            ) : (
              <KeyRound size={22} />
            )}
          </div>
          <h1 className="text-ig-title font-semibold">
            {step === "done" ? "Đã cập nhật mật khẩu" : "Bạn gặp sự cố đăng nhập?"}
          </h1>
          <p
            className="text-ig-meta leading-ig-body"
            style={{ color: "var(--ig-secondary-text)" }}
          >
            {step === "request"
              ? "Nhập email hoặc tên người dùng của bạn để tạo mã xác nhận 6 chữ số đặt lại mật khẩu."
              : step === "verify"
              ? infoMessage || "Nhập mã xác nhận 6 chữ số và mật khẩu mới của bạn."
              : infoMessage || "Mật khẩu đã được đặt lại thành công."}
          </p>
        </div>

        {step === "request" && (
          <form onSubmit={handleRequest} className="space-y-3">
            <input
              type="text"
              placeholder="Tên người dùng hoặc email"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-ig-body outline-none"
              style={{
                backgroundColor: "var(--ig-secondary-background)",
                color: "var(--ig-input-text-primary)",
                border: "1px solid var(--ig-elevated-separator)",
              }}
              autoFocus
            />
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
              disabled={!identifier.trim() || submitting}
              className="w-full py-2.5 rounded-lg text-ig-body font-semibold cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--ig-primary-button)",
                color: "var(--ig-text-on-color)",
              }}
            >
              {submitting ? "Đang tạo mã..." : "Gửi mã xác nhận"}
            </button>
          </form>
        )}

        {step === "verify" && (
          <form onSubmit={handleReset} className="space-y-3">
            {devResetCode && (
              <p
                className="text-ig-meta px-3 py-2 rounded-lg"
                style={{
                  backgroundColor: "var(--ig-secondary-background)",
                  border: "1px solid var(--ig-elevated-separator)",
                }}
              >
                Mã xác nhận (môi trường thử nghiệm):{" "}
                <strong>{devResetCode}</strong>
              </p>
            )}
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="Mã xác nhận 6 chữ số"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-ig-body outline-none"
              style={{
                backgroundColor: "var(--ig-secondary-background)",
                color: "var(--ig-input-text-primary)",
                border: "1px solid var(--ig-elevated-separator)",
              }}
              autoFocus
            />
            <input
              type="password"
              placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-ig-body outline-none"
              style={{
                backgroundColor: "var(--ig-secondary-background)",
                color: "var(--ig-input-text-primary)",
                border: "1px solid var(--ig-elevated-separator)",
              }}
            />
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
              disabled={code.trim().length < 6 || newPassword.length < 6 || submitting}
              className="w-full py-2.5 rounded-lg text-ig-body font-semibold cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--ig-primary-button)",
                color: "var(--ig-text-on-color)",
              }}
            >
              {submitting ? "Đang cập nhật..." : "Đặt lại mật khẩu"}
            </button>
          </form>
        )}

        {step === "done" && (
          <button
            type="button"
            onClick={() => router.push("/accounts/login")}
            className="w-full py-2.5 rounded-lg text-ig-body font-semibold cursor-pointer"
            style={{
              backgroundColor: "var(--ig-primary-button)",
              color: "var(--ig-text-on-color)",
            }}
          >
            Quay lại đăng nhập
          </button>
        )}

        <div
          className="pt-3 text-center"
          style={{ borderTop: "1px solid var(--ig-separator)" }}
        >
          <Link
            href="/accounts/login"
            className="text-ig-meta font-semibold hover:underline"
            style={{ color: "var(--ig-borderless-button-text)" }}
          >
            Quay lại trang đăng nhập
          </Link>
        </div>
      </div>
    </div>
  );
}
