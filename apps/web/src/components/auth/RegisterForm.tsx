"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Eye, EyeOff, HelpCircle } from "lucide-react";
import LoginGoogle from "./LoginGoogle";
import styles from "./RegisterForm.module.scss";

type RegisterProps = {
  email: string;
  setEmail: (email: string) => void;
  password: string;
  setPassword: (password: string) => void;
  fullName: string;
  setFullName: (fullName: string) => void;
  username: string;
  setUsername: (username: string) => void;
  error: string | null;
  setError: (error: string | null) => void;
  handleRegister: () => Promise<void>;
  handleKeyDown: (e: React.KeyboardEvent) => void;
};

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const CURRENT_YEAR = 2026;
const YEARS = Array.from({ length: 96 }, (_, i) => CURRENT_YEAR - i);

export default function Register({
  email,
  setEmail,
  password,
  setPassword,
  fullName,
  setFullName,
  username,
  setUsername,
  error,
  handleRegister,
  handleKeyDown,
}: RegisterProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [birthDay, setBirthDay] = useState("");
  const [birthMonth, setBirthMonth] = useState("");
  const [birthYear, setBirthYear] = useState("");

  return (
    <div role="main" className={styles.page}>
      <div className={styles.wrapper}>
        <div className={styles.topBar}>
          <Link
            href="/accounts/login"
            className={styles.backLink}
            aria-label="Quay lại đăng nhập"
          >
            <ArrowLeft size={20} />
          </Link>
        </div>

        <h1 className={styles.heading}>Bắt đầu trên ImageLyfe</h1>
        <p className={styles.subtitle}>
          Tạo tài khoản miễn phí để chia sẻ ảnh, video, Reels và nhắn tin
          cùng bạn bè trên ImageLyfe.
        </p>

        <div className={styles.formStack}>
          <div className={styles.fieldGroup}>
            <label htmlFor="reg-email" className={styles.labelRow}>
              Số di động hoặc email
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="Số di động hoặc email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={styles.input}
              onKeyDown={handleKeyDown}
            />
            <p className={styles.helperText}>
              Bạn có thể nhận được thông báo từ chúng tôi.{" "}
              <a href="#" className={styles.inlineLink}>
                Tìm hiểu vì sao chúng tôi yêu cầu thông tin liên hệ của bạn
              </a>
            </p>
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="reg-password" className={styles.labelRow}>
              Mật khẩu
            </label>
            <div className={styles.inputWrap}>
              <input
                id="reg-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Mật khẩu"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${styles.input} ${styles.passwordInput}`}
                onKeyDown={handleKeyDown}
              />
              {password.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className={styles.togglePassBtn}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              )}
            </div>
          </div>

          <div className={styles.fieldGroup}>
            <span className={styles.labelRow}>
              Ngày sinh
              <HelpCircle
                size={15}
                className={styles.helpIcon}
                aria-hidden="true"
              />
            </span>
            <div className={styles.dobGrid}>
              <div className={styles.selectWrap}>
                <select
                  aria-label="Ngày"
                  value={birthDay}
                  onChange={(e) => setBirthDay(e.target.value)}
                  className={styles.select}
                >
                  <option value="">Ngày</option>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} className={styles.selectChevron} />
              </div>

              <div className={styles.selectWrap}>
                <select
                  aria-label="Tháng"
                  value={birthMonth}
                  onChange={(e) => setBirthMonth(e.target.value)}
                  className={styles.select}
                >
                  <option value="">Tháng</option>
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      Tháng {m}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} className={styles.selectChevron} />
              </div>

              <div className={styles.selectWrap}>
                <select
                  aria-label="Năm"
                  value={birthYear}
                  onChange={(e) => setBirthYear(e.target.value)}
                  className={styles.select}
                >
                  <option value="">Năm</option>
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} className={styles.selectChevron} />
              </div>
            </div>
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="reg-fullname" className={styles.labelRow}>
              Tên
            </label>
            <input
              id="reg-fullname"
              type="text"
              autoComplete="name"
              placeholder="Tên đầy đủ"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={styles.input}
              onKeyDown={handleKeyDown}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="reg-username" className={styles.labelRow}>
              Tên người dùng
            </label>
            <input
              id="reg-username"
              type="text"
              autoComplete="username"
              placeholder="Tên người dùng"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={styles.input}
              onKeyDown={handleKeyDown}
            />
          </div>

          <p className={styles.termsBlock}>
            Bằng cách đăng ký, bạn đồng ý với{" "}
            <Link href="/terms" className={styles.inlineLink}>
              Điều khoản
            </Link>
            ,{" "}
            <Link href="/privacy" className={styles.inlineLink}>
              Chính sách quyền riêng tư
            </Link>{" "}
            và{" "}
            <Link href="/privacy" className={styles.inlineLink}>
              Chính sách cookie
            </Link>{" "}
            của chúng tôi.
          </p>

          {error && <div className={styles.errorBox}>{error}</div>}

          <div className={styles.actionsStack}>
            <button
              type="button"
              onClick={handleRegister}
              className={styles.primaryBtn}
            >
              Đăng ký
            </button>

            <div className={styles.divider}>HOẶC</div>

            <LoginGoogle mode="signup" maxWidth={400} />

            <Link href="/accounts/login" className={styles.secondaryBtn}>
              Tôi đã có tài khoản rồi
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
