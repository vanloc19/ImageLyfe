"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import {
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import {
  addAccountSession,
  getSavedAccounts,
  removeSavedAccount,
  requestPasswordResetApi,
  resetPasswordWithCodeApi,
  switchAccountSession,
  type SavedAccountSummary,
} from "@/services/AuthService";
import { useUser } from "@/hooks/useUser";
import { invalidateSWR } from "@/utils/fastCache";
import { beginAccountSwitch } from "@/utils/authSession";
import Loading from "@/components/common/LoadingSpinner";

const GOOGLE_G_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84Z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      fill="#EA4335"
    />
  </svg>
);

const MAX_ACCOUNTS_PER_DEVICE = 2;

interface AccountSwitcherModalProps {
  open: boolean;
  onClose: () => void;
}

export default function AccountSwitcherModal({
  open,
  onClose,
}: AccountSwitcherModalProps) {
  const { user } = useUser();
  const userRef = useRef(user);
  userRef.current = user;
  const [accounts, setAccounts] = useState<SavedAccountSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [view, setView] = useState<"list" | "add" | "forgot">("list");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleRedirecting, setGoogleRedirecting] = useState(false);
  const [switchingToId, setSwitchingToId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotStep, setForgotStep] = useState<"request" | "verify">("request");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [forgotInfo, setForgotInfo] = useState<string | null>(null);
  const [devResetHint, setDevResetHint] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setView("list");
    setError(null);
    setIdentifier("");
    setPassword("");
    setShowPassword(false);
    setGoogleRedirecting(false);
    setForgotIdentifier("");
    setForgotStep("request");
    setResetCode("");
    setNewPassword("");
    setForgotInfo(null);
    setDevResetHint(null);

    let cancelled = false;
    setLoadingList(true);
    void getSavedAccounts()
      .then((res) => {
        if (cancelled) return;
        const currentUser = userRef.current;
        if (res.accounts.length > 0) {
          setAccounts(res.accounts);
        } else if (currentUser?._id) {
          setAccounts([
            {
              _id: currentUser._id,
              username: currentUser.username,
              fullName: currentUser.fullName || "",
              profilePicture: currentUser.profilePicture || "",
              checkMark: Boolean(currentUser.checkMark),
              isActive: true,
            },
          ]);
        }
      })
      .catch(() => {
        if (cancelled) return;
        const currentUser = userRef.current;
        if (currentUser?._id) {
          setAccounts([
            {
              _id: currentUser._id,
              username: currentUser.username,
              fullName: currentUser.fullName || "",
              profilePicture: currentUser.profilePicture || "",
              checkMark: Boolean(currentUser.checkMark),
              isActive: true,
            },
          ]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !switchingToId && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, switchingToId, submitting]);

  if (!open || typeof document === "undefined") return null;

  const completeSwitchNavigation = () => {
    invalidateSWR("");
    window.location.assign("/");
  };

  const handleSelectAccount = async (account: SavedAccountSummary) => {
    if (account.isActive) {
      onClose();
      return;
    }
    if (switchingToId) return;
    setError(null);
    setSwitchingToId(account._id);
    try {
      await switchAccountSession(account._id);
      completeSwitchNavigation();
    } catch (err: unknown) {
      setSwitchingToId(null);
      setError(
        err instanceof Error
          ? err.message
          : "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại."
      );
    }
  };

  const handleRemoveAccount = async (
    e: React.MouseEvent,
    account: SavedAccountSummary
  ) => {
    e.stopPropagation();
    if (account.isActive || removingId) return;
    setRemovingId(account._id);
    setError(null);
    try {
      await removeSavedAccount(account._id);
      setAccounts((prev) => prev.filter((item) => item._id !== account._id));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể gỡ tài khoản");
    } finally {
      setRemovingId(null);
    }
  };

  const handleAddAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !identifier.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      await addAccountSession({
        identifier: identifier.trim(),
        password,
      });
      completeSwitchNavigation();
    } catch (err: unknown) {
      setSubmitting(false);
      setError(
        err instanceof Error ? err.message : "Đăng nhập tài khoản mới thất bại"
      );
    }
  };

  const handleGoogleAddAccount = () => {
    if (googleRedirecting || typeof window === "undefined") return;
    beginAccountSwitch();
    setGoogleRedirecting(true);
    const apiBase = (process.env.NEXT_PUBLIC_API_URL || "")
      .trim()
      .replace(/\/+$/, "");
    const frontendOrigin = encodeURIComponent(window.location.origin);
    const targetUrl = apiBase
      ? `${apiBase}/api/auth/google/start?frontendOrigin=${frontendOrigin}&mode=add_account`
      : `/api/v1/auth/google/start?frontendOrigin=${frontendOrigin}&mode=add_account`;
    window.requestAnimationFrame(() => {
      window.location.assign(targetUrl);
    });
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !forgotIdentifier.trim()) return;
    setSubmitting(true);
    setError(null);
    setForgotInfo(null);
    setDevResetHint(null);
    try {
      const res = await requestPasswordResetApi(forgotIdentifier.trim());
      setForgotInfo(res.message);
      if (res.devResetCode) {
        setDevResetHint(res.devResetCode);
      }
      setForgotStep("verify");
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

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !resetCode.trim() || newPassword.length < 6) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await resetPasswordWithCodeApi({
        identifier: forgotIdentifier.trim(),
        code: resetCode.trim(),
        newPassword,
      });
      setIdentifier(forgotIdentifier.trim());
      setPassword("");
      setForgotInfo(res.message);
      setDevResetHint(null);
      setView("add");
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Không thể đặt lại mật khẩu"
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (switchingToId || googleRedirecting || (view === "add" && submitting)) {
    return createPortal(<Loading />, document.body);
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chuyển tài khoản"
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{
        zIndex: 1200,
        backgroundColor: "rgba(0, 0, 0, 0.65)",
      }}
      onClick={onClose}
    >
      <div
        data-account-switcher-modal="true"
        className="w-full max-w-[400px] rounded-xl overflow-hidden"
        style={{
          backgroundColor: "var(--ig-elevated-background)",
          border: "1px solid var(--ig-elevated-separator)",
          boxShadow: "var(--ig-strong-shadow)",
          color: "var(--ig-primary-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: "1px solid var(--ig-separator)" }}
        >
          <div className="w-8 flex items-center justify-start">
            {view !== "list" && (
              <button
                type="button"
                onClick={() => {
                  setView(view === "forgot" ? "add" : "list");
                  setError(null);
                }}
                aria-label="Quay lại"
                className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                style={{ color: "var(--ig-primary-text)" }}
              >
                <ChevronLeft size={20} />
              </button>
            )}
          </div>
          <h2 className="text-[15px] font-semibold text-center">
            {view === "add"
              ? "Đăng nhập tài khoản khác"
              : view === "forgot"
              ? "Quên mật khẩu"
              : "Chuyển tài khoản"}
          </h2>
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

        {/* Body */}
        {view === "list" ? (
          <div className="py-2">
            {loadingList ? (
              <div className="px-4 py-3 space-y-3">
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full ig-skeleton shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-28 rounded ig-skeleton" />
                      <div className="h-3 w-20 rounded ig-skeleton" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto">
                {accounts.map((acc) => (
                  <div
                    key={acc._id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleSelectAccount(acc)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void handleSelectAccount(acc);
                      }
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center shrink-0"
                        style={{ backgroundColor: "var(--ig-secondary-background)" }}
                      >
                        {acc.profilePicture ? (
                          <Image
                            src={acc.profilePicture}
                            alt={acc.username}
                            width={44}
                            height={44}
                            className="w-11 h-11 object-cover rounded-full"
                          />
                        ) : (
                          <UserIcon size={20} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold truncate">
                            {acc.username}
                          </span>
                          {acc.checkMark && (
                            <svg
                              aria-label="Đã xác minh"
                              fill="rgb(0, 149, 246)"
                              height="13"
                              role="img"
                              viewBox="0 0 40 40"
                              width="13"
                              className="shrink-0"
                            >
                              <path
                                d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                                fillRule="evenodd"
                              />
                            </svg>
                          )}
                        </div>
                        {acc.fullName && (
                          <div
                            className="text-xs truncate"
                            style={{ color: "var(--ig-secondary-text)" }}
                          >
                            {acc.fullName}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {acc.isActive ? (
                        <span
                          className="w-6 h-6 rounded-full inline-flex items-center justify-center"
                          style={{
                            backgroundColor: "var(--ig-primary-button)",
                            color: "var(--ig-text-on-color)",
                          }}
                          aria-label="Đang sử dụng"
                        >
                          <Check size={14} strokeWidth={2.5} />
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => void handleRemoveAccount(e, acc)}
                          disabled={removingId === acc._id}
                          aria-label={`Gỡ tài khoản ${acc.username}`}
                          title="Gỡ khỏi danh sách chuyển nhanh"
                          className="w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                          style={{ color: "var(--ig-secondary-text)" }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="px-4 pt-2 text-xs"
                style={{ color: "var(--ig-error-or-destructive)" }}
              >
                {error}
              </p>
            )}

            <div
              className="mt-2 pt-2 px-4 pb-2"
              style={{ borderTop: "1px solid var(--ig-separator)" }}
            >
              {accounts.length >= MAX_ACCOUNTS_PER_DEVICE ? (
                <p
                  className="py-2 text-center text-xs leading-relaxed"
                  style={{ color: "var(--ig-secondary-text)" }}
                >
                  Đã đạt tối đa {MAX_ACCOUNTS_PER_DEVICE} tài khoản trên thiết bị
                  này. Hãy gỡ bớt 1 tài khoản để thêm tài khoản khác.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView("add");
                  }}
                  className="w-full py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm font-semibold cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                  style={{ color: "var(--ig-borderless-button-text)" }}
                >
                  <Plus size={18} />
                  <span>Đăng nhập vào tài khoản khác</span>
                </button>
              )}
            </div>
          </div>
        ) : view === "add" ? (
          <form onSubmit={handleAddAccountSubmit} className="p-4 space-y-3">
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--ig-secondary-text)" }}
            >
              Đăng nhập thêm tài khoản để chuyển đổi nhanh mà không cần đăng xuất
              khỏi tài khoản hiện tại.
            </p>

            {forgotInfo && (
              <p
                className="text-xs px-3 py-2 rounded-lg"
                style={{
                  backgroundColor: "var(--ig-secondary-background)",
                  color: "var(--ig-success)",
                  border: "1px solid var(--ig-elevated-separator)",
                }}
              >
                {forgotInfo}
              </p>
            )}

            <div>
              <input
                type="text"
                autoComplete="username"
                placeholder="Tên người dùng, email hoặc số điện thoại"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg text-sm outline-none"
                style={{
                  backgroundColor: "var(--ig-secondary-background)",
                  color: "var(--ig-input-text-primary)",
                  border: "1px solid var(--ig-elevated-separator)",
                }}
                autoFocus
              />
            </div>

            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Mật khẩu"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 pr-10 rounded-lg text-sm outline-none"
                style={{
                  backgroundColor: "var(--ig-secondary-background)",
                  color: "var(--ig-input-text-primary)",
                  border: "1px solid var(--ig-elevated-separator)",
                }}
              />
              {password.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                  style={{ color: "var(--ig-secondary-text)" }}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              )}
            </div>

            {error && (
              <p
                role="alert"
                className="text-xs"
                style={{ color: "var(--ig-error-or-destructive)" }}
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={!identifier.trim() || !password || submitting}
              className="w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--ig-primary-button)",
                color: "var(--ig-text-on-color)",
              }}
            >
              Đăng nhập &amp; thêm tài khoản
            </button>

            <div className="text-center pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setForgotInfo(null);
                  setDevResetHint(null);
                  setForgotIdentifier(identifier);
                  setForgotStep("request");
                  setView("forgot");
                }}
                className="text-xs font-medium cursor-pointer hover:underline"
                style={{ color: "var(--ig-borderless-button-text)" }}
              >
                Quên mật khẩu?
              </button>
            </div>

            <div className="flex items-center gap-3 py-0.5">
              <div
                className="flex-1 h-px"
                style={{ backgroundColor: "var(--ig-separator)" }}
              />
              <span
                className="text-[11px] uppercase tracking-wide"
                style={{ color: "var(--ig-secondary-text)" }}
              >
                hoặc
              </span>
              <div
                className="flex-1 h-px"
                style={{ backgroundColor: "var(--ig-separator)" }}
              />
            </div>

            <button
              type="button"
              onClick={handleGoogleAddAccount}
              disabled={googleRedirecting}
              className="w-full py-2.5 px-3.5 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
              style={{
                backgroundColor: "var(--ig-secondary-background)",
                color: "var(--ig-primary-text)",
                border: "1px solid var(--ig-elevated-separator)",
              }}
            >
              {GOOGLE_G_ICON}
              <span>Đăng nhập bằng Google</span>
            </button>
          </form>
        ) : forgotStep === "request" ? (
          <form onSubmit={handleRequestReset} className="p-4 space-y-3">
            <p
              className="text-xs leading-relaxed"
              style={{ color: "var(--ig-secondary-text)" }}
            >
              Nhập tên người dùng hoặc email tài khoản cần đặt lại mật khẩu để
              nhận mã xác nhận 6 chữ số.
            </p>
            <input
              type="text"
              placeholder="Tên người dùng hoặc email"
              value={forgotIdentifier}
              onChange={(e) => setForgotIdentifier(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-sm outline-none"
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
                className="text-xs"
                style={{ color: "var(--ig-error-or-destructive)" }}
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!forgotIdentifier.trim() || submitting}
              className="w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--ig-primary-button)",
                color: "var(--ig-text-on-color)",
              }}
            >
              {submitting ? "Đang tạo mã..." : "Gửi mã xác nhận"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleConfirmReset} className="p-4 space-y-3">
            {forgotInfo && (
              <p
                className="text-xs leading-relaxed"
                style={{ color: "var(--ig-secondary-text)" }}
              >
                {forgotInfo}
              </p>
            )}
            {devResetHint && (
              <p
                className="text-xs px-3 py-2 rounded-lg"
                style={{
                  backgroundColor: "var(--ig-secondary-background)",
                  color: "var(--ig-primary-text)",
                  border: "1px solid var(--ig-elevated-separator)",
                }}
              >
                Mã xác nhận (môi trường thử nghiệm):{" "}
                <strong>{devResetHint}</strong>
              </p>
            )}
            <input
              type="text"
              inputMode="numeric"
              placeholder="Mã xác nhận 6 chữ số"
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value)}
              maxLength={6}
              className="w-full px-3.5 py-2.5 rounded-lg text-sm outline-none"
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
              className="w-full px-3.5 py-2.5 rounded-lg text-sm outline-none"
              style={{
                backgroundColor: "var(--ig-secondary-background)",
                color: "var(--ig-input-text-primary)",
                border: "1px solid var(--ig-elevated-separator)",
              }}
            />
            {error && (
              <p
                role="alert"
                className="text-xs"
                style={{ color: "var(--ig-error-or-destructive)" }}
              >
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={
                resetCode.trim().length < 6 ||
                newPassword.length < 6 ||
                submitting
              }
              className="w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                backgroundColor: "var(--ig-primary-button)",
                color: "var(--ig-text-on-color)",
              }}
            >
              {submitting ? "Đang cập nhật..." : "Đặt lại mật khẩu"}
            </button>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
