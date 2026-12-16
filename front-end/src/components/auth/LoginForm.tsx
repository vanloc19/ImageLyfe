"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Eye, EyeOff, Heart, Star } from "lucide-react";
import LoginGoogle from "./LoginGoogle";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import styles from "./LoginForm.module.scss";

interface LoginProps {
  identifier: string;
  setIdentifier: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  error: string | null;
  handleLogin: () => void;
  handleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

export default function Login({
  identifier,
  setIdentifier,
  password,
  setPassword,
  error,
  handleLogin,
  handleKeyDown,
}: LoginProps) {
  const [showPassword, setShowPassword] = useState(false);
  const canSubmit = identifier.trim().length > 0 && password.length > 0;

  return (
    <div role="main" className={styles.page}>
      {/* Left showcase column */}
      <section
        className={styles.leftColumn}
        aria-label="Giới thiệu ImageLyfe"
      >
        <div className={styles.brandMark}>
          <ImagelyfeLogo
            variant="icon"
            iconSize={38}
          />
        </div>

        <div className={styles.heroCenter}>
          <h1 className={styles.heroHeading}>
            Hãy xem các khoảnh khắc thường ngày của{" "}
            <span className={styles.gradientText}>bạn thân</span> nhé.
          </h1>

          <div className={styles.collageStage} aria-hidden="true">
            <div className={styles.floatingReaction}>😍🔥✨</div>

            <div className={styles.floatingHeart}>
              <Heart size={20} fill="#ffffff" color="#ffffff" />
            </div>

            <div className={styles.floatingCloseFriends}>
              <Star size={17} fill="#ffffff" color="#ffffff" />
            </div>

            <div className={styles.cardLeft}>
              <div className={styles.cardLeftInner}>
                <div className={styles.storyBars}>
                  <span
                    className={`${styles.storyBar} ${styles.storyBarActive}`}
                  />
                  <span className={styles.storyBar} />
                </div>
              </div>
            </div>

            <div className={styles.cardRight}>
              <div className={styles.cardRightInner}>
                <div className={styles.storyBars}>
                  <span
                    className={`${styles.storyBar} ${styles.storyBarActive}`}
                  />
                  <span className={styles.storyBar} />
                </div>
              </div>
            </div>

            <div className={styles.cardCenter}>
              <Image
                src="/Images/filter-balloon.png"
                alt=""
                fill
                sizes="180px"
                className={styles.cardCenterImg}
              />
              <div className={styles.cardOverlayGradient}>
                <div className={styles.storyBars}>
                  <span
                    className={`${styles.storyBar} ${styles.storyBarActive}`}
                  />
                  <span className={styles.storyBar} />
                  <span className={styles.storyBar} />
                </div>
                <div className={styles.storyReplyRow}>
                  <div className={styles.storyReplyPill} />
                  <Heart size={18} color="#ffffff" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Right auth column */}
      <section className={styles.rightColumn}>
        <div className={styles.authBox}>
          <div className={styles.mobileBrand}>
            <ImagelyfeLogo variant="boxed-icon" boxSize={60} iconSize={38} />
          </div>

          <h2 className={styles.formHeading}>Đăng nhập vào ImageLyfe</h2>

          <div className={styles.formFields}>
            <div className={styles.inputWrap}>
              <input
                type="text"
                autoComplete="username"
                placeholder="Số di động, tên người dùng hoặc email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className={styles.input}
                onKeyDown={handleKeyDown}
              />
            </div>

            <div className={styles.inputWrap}>
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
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

            <button
              type="button"
              onClick={handleLogin}
              className={`${styles.primaryBtn} ${
                !canSubmit ? styles.primaryBtnMuted : ""
              }`}
            >
              Đăng nhập
            </button>

            {error && <div className={styles.errorBox}>{error}</div>}
          </div>

          <div className={styles.forgotLinkWrap}>
            <Link href="/accounts/forgot-password" className={styles.forgotLink}>
              Quên mật khẩu?
            </Link>
          </div>

          <div className={styles.secondaryGroup}>
            <LoginGoogle mode="signin" maxWidth={400} />

            <Link href="/accounts/register" className={styles.createAccountBtn}>
              Tạo tài khoản mới
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
