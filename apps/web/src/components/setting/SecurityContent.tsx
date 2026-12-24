"use client";

import React, { useEffect, useState } from "react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useUser } from "@/hooks/useUser";
import { updateProfile, changePassword } from "@/services/UserService";
import styles from "./SettingsView.module.scss";

export default function SecurityContent() {
  const { user, updateCurrentUser } = useUser();

  // Contact info state
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [savingContact, setSavingContact] = useState(false);
  const [contactStatus, setContactStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    setEmail(user.email || "");
    setPhoneNumber(user.phoneNumber ? String(user.phoneNumber) : "");
  }, [user]);

  const isOAuth = Boolean(user?.authType && user.authType !== "local");

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactStatus(null);
    try {
      setSavingContact(true);
      const response = await updateProfile({
        email: email.trim(),
        phoneNumber: phoneNumber.trim(),
      });
      if (response.success && response.user) {
        updateCurrentUser(response.user);
        setContactStatus({
          type: "success",
          text: "Đã cập nhật thông tin liên hệ.",
        });
      }
    } catch (error) {
      setContactStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể cập nhật thông tin liên hệ.",
      });
    } finally {
      setSavingContact(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordStatus(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordStatus({
        type: "error",
        text: "Vui lòng điền đầy đủ các trường mật khẩu.",
      });
      return;
    }

    if (newPassword.length < 6) {
      setPasswordStatus({
        type: "error",
        text: "Mật khẩu mới phải có ít nhất 6 ký tự.",
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordStatus({
        type: "error",
        text: "Xác nhận mật khẩu mới không khớp.",
      });
      return;
    }

    try {
      setSavingPassword(true);
      const response = await changePassword({
        currentPassword,
        newPassword,
      });
      if (response.success) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordStatus({
          type: "success",
          text: response.message || "Đổi mật khẩu thành công.",
        });
      }
    } catch (error) {
      setPasswordStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Đổi mật khẩu thất bại. Vui lòng thử lại.",
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className={styles.formStack}>
      {/* Personal Contact Information */}
      <form className={styles.card} onSubmit={handleSaveContact}>
        <div className={styles.formStack}>
          <div>
            <p className={styles.fieldLabel}>Thông tin liên hệ</p>
            <p className={styles.helperText} style={{ marginTop: 4 }}>
              Quản lý email và số điện thoại dùng để đăng nhập và khôi phục tài
              khoản.
            </p>
          </div>

          <div className={styles.fieldBlock}>
            <label htmlFor="security-email" className="text-ig-body font-medium text-[var(--ig-primary-text)]">
              Email
            </label>
            <input
              id="security-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className={styles.textInput}
            />
          </div>

          <div className={styles.fieldBlock}>
            <label htmlFor="security-phone" className="text-ig-body font-medium text-[var(--ig-primary-text)]">
              Số điện thoại
            </label>
            <input
              id="security-phone"
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="Nhập số điện thoại"
              className={styles.textInput}
            />
          </div>

          {contactStatus && (
            <div
              role="status"
              className={`${styles.statusBanner} ${
                contactStatus.type === "success"
                  ? styles.statusSuccess
                  : styles.statusError
              }`}
            >
              {contactStatus.text}
            </div>
          )}

          <div className={styles.submitRow}>
            <button
              type="submit"
              disabled={savingContact}
              className={styles.primarySmallBtn}
              style={{ height: 38, padding: "0 18px" }}
            >
              {savingContact ? "Đang lưu..." : "Lưu thông tin"}
            </button>
          </div>
        </div>
      </form>

      {/* Change Password */}
      <form className={styles.card} onSubmit={handleChangePassword}>
        <div className={styles.formStack}>
          <div>
            <p className={styles.fieldLabel}>Đổi mật khẩu</p>
            <p className={styles.helperText} style={{ marginTop: 4 }}>
              Mật khẩu nên có tối thiểu 6 ký tự và kết hợp chữ cái, chữ số để
              bảo vệ tài khoản.
            </p>
          </div>

          {isOAuth ? (
            <div className={`${styles.statusBanner} ${styles.statusError}`}>
              Tài khoản của bạn đăng nhập qua {user?.authType}, không sử dụng
              mật khẩu nội bộ.
            </div>
          ) : (
            <>
              <div className={styles.fieldBlock}>
                <label htmlFor="current-password" className="text-ig-body font-medium text-[var(--ig-primary-text)]">
                  Mật khẩu hiện tại
                </label>
                <div className={styles.passwordWrap}>
                  <input
                    id="current-password"
                    type={showCurrent ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Nhập mật khẩu hiện tại"
                    className={styles.textInput}
                    style={{ paddingRight: 42 }}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className={styles.passwordToggle}
                    onClick={() => setShowCurrent((v) => !v)}
                    aria-label="Hiện hoặc ẩn mật khẩu hiện tại"
                  >
                    {showCurrent ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className={styles.fieldBlock}>
                <label htmlFor="new-password" className="text-ig-body font-medium text-[var(--ig-primary-text)]">
                  Mật khẩu mới
                </label>
                <div className={styles.passwordWrap}>
                  <input
                    id="new-password"
                    type={showNew ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className={styles.textInput}
                    style={{ paddingRight: 42 }}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className={styles.passwordToggle}
                    onClick={() => setShowNew((v) => !v)}
                    aria-label="Hiện hoặc ẩn mật khẩu mới"
                  >
                    {showNew ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className={styles.fieldBlock}>
                <label htmlFor="confirm-password" className="text-ig-body font-medium text-[var(--ig-primary-text)]">
                  Nhập lại mật khẩu mới
                </label>
                <input
                  id="confirm-password"
                  type={showNew ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  className={styles.textInput}
                  autoComplete="new-password"
                />
              </div>

              {passwordStatus && (
                <div
                  role="status"
                  className={`${styles.statusBanner} ${
                    passwordStatus.type === "success"
                      ? styles.statusSuccess
                      : styles.statusError
                  }`}
                >
                  {passwordStatus.text}
                </div>
              )}

              <div className={styles.submitRow}>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className={styles.primarySubmitBtn}
                >
                  {savingPassword ? "Đang cập nhật..." : "Đổi mật khẩu"}
                </button>
              </div>
            </>
          )}
        </div>
      </form>

      {/* Account Security Summary */}
      <div className={styles.card}>
        <div className="flex items-start gap-3">
          <ShieldCheck size={20} className="text-[#4a5df9] shrink-0 mt-0.5" />
          <div>
            <p className={styles.toggleTitle}>Trạng thái đăng nhập</p>
            <p className={styles.toggleDesc}>
              Phương thức đăng nhập:{" "}
              <strong className="text-[var(--ig-primary-text)]">
                {user?.authType === "google"
                  ? "Google"
                  : user?.authType === "facebook"
                  ? "Facebook"
                  : "Email / Mật khẩu"}
              </strong>
              {" · "}Phiên hiện tại đang hoạt động trên trình duyệt này.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
