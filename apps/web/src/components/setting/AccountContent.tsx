"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { getOptimizedImageUrl } from '@/utils/mediaUrl';
import { useUser } from "@/hooks/useUser";
import { updateProfile } from "@/services/UserService";
import UploadAvatar from "@/components/profile/UploadAvatarModal";
import styles from "./SettingsView.module.scss";
import ActionOverlay, { SUCCESS_HOLD_MS } from "@/components/common/ActionOverlay";

type GenderValue = "male" | "female" | "custom" | "prefer_not_to_say";

export default function AccountContent() {
  const { user, loading, updateCurrentUser } = useUser();
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [website, setWebsite] = useState("");
  const [bio, setBio] = useState("");
  const [gender, setGender] = useState<GenderValue>("prefer_not_to_say");
  const [showThreadsBadge, setShowThreadsBadge] = useState(true);
  const [showAvatarModal, setShowAvatarModal] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    setUsername(user.username || "");
    setFullName(user.fullName || "");
    setWebsite(user.website || "");
    setBio(user.bio || "");
    setGender((user.gender as GenderValue) || "prefer_not_to_say");
    setShowThreadsBadge(
      typeof user.showThreadsBadge === "boolean" ? user.showThreadsBadge : true
    );
  }, [user]);

  useEffect(() => {
    if (status?.type !== 'success') return;
    const timer = window.setTimeout(() => setStatus(null), SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [status]);

  if (loading && !user) {
    return (
      <div className={styles.formStack}>
        <div className="h-[88px] rounded-ig-card bg-[var(--ig-secondary-background)] animate-pulse" />
        <div className="h-[72px] rounded-ig-card bg-[#1a1e24] [html[data-theme='light']_&]:bg-[var(--ig-surface-subtle)] animate-pulse" />
        <div className="h-[112px] rounded-ig-card bg-[#1a1e24] [html[data-theme='light']_&]:bg-[var(--ig-surface-subtle)] animate-pulse" />
      </div>
    );
  }

  if (!user) return null;

  const normalizedUsername = username.trim().toLowerCase();
  const isDirty =
    normalizedUsername !== (user.username || "").trim().toLowerCase() ||
    fullName.trim() !== (user.fullName || "").trim() ||
    website.trim() !== (user.website || "").trim() ||
    bio !== (user.bio || "") ||
    gender !== ((user.gender as GenderValue) || "prefer_not_to_say") ||
    showThreadsBadge !==
      (typeof user.showThreadsBadge === "boolean"
        ? user.showThreadsBadge
        : true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !/^[a-z0-9._]{3,30}$/.test(normalizedUsername) ||
      normalizedUsername.startsWith(".") ||
      normalizedUsername.endsWith(".") ||
      normalizedUsername.includes("..")
    ) {
      setStatus({
        type: "error",
        text: "Tên người dùng chỉ gồm chữ thường, số, dấu chấm và gạch dưới (3–30 ký tự), không bắt đầu/kết thúc bằng dấu chấm.",
      });
      return;
    }

    if (!fullName.trim()) {
      setStatus({ type: "error", text: "Họ tên không được để trống." });
      return;
    }

    try {
      setIsSaving(true);
      setStatus(null);
      const response = await updateProfile({
        username: normalizedUsername,
        fullName: fullName.trim(),
        website: website.trim(),
        bio,
        gender,
        showThreadsBadge,
      });

      if (response.success && response.user) {
        updateCurrentUser(response.user);
        setStatus({
          type: "success",
          text: "Đã lưu trang cá nhân thành công.",
        });
      }
    } catch (error) {
      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Lưu thay đổi thất bại. Vui lòng thử lại.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <div className={styles.profileBanner}>
        <div className={styles.profileBannerLeft}>
          <button
            type="button"
            className={styles.profileBannerAvatarBtn}
            onClick={() => setShowAvatarModal(true)}
            aria-label="Thay đổi ảnh đại diện"
          >
            {user.profilePicture ? (
              <Image
                key={user.profilePicture}
                src={getOptimizedImageUrl(user.profilePicture, undefined, 'avatar')}
                alt={user.username}
                width={56}
                height={56}
                unoptimized={
                  user.profilePicture.startsWith("data:") ||
                  user.profilePicture.startsWith("blob:")
                }
                className={styles.profileBannerAvatarImg}
              />
            ) : null}
          </button>
          <div className={styles.profileBannerMeta}>
            <p className={styles.profileBannerUsername}>{user.username}</p>
            <p className={styles.profileBannerFullname}>{user.fullName}</p>
          </div>
        </div>

        <button
          type="button"
          className={styles.primarySmallBtn}
          onClick={() => setShowAvatarModal(true)}
        >
          Đổi ảnh
        </button>
      </div>

      <form className={styles.formStack} onSubmit={handleSubmit}>
        {isSaving && <ActionOverlay status="uploading" label="Cập nhật trang cá nhân" uploadingText="Đang lưu thay đổi..." />}
        {status?.type === 'success' && <ActionOverlay status="success" label="Đã lưu thay đổi" successText={status.text} onClose={() => setStatus(null)} />}
        {status?.type === 'error' && <ActionOverlay status="error" label="Không thể lưu thay đổi" errorMessage={status.text} onClose={() => setStatus(null)} />}
        <div className={styles.fieldBlock}>
          <label htmlFor="setting-username" className={styles.fieldLabel}>
            Tên người dùng
          </label>
          <input
            id="setting-username"
            type="text"
            maxLength={30}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ""))}
            placeholder="ten_nguoi_dung"
            className={styles.textInput}
          />
          <p className={styles.helperText}>
            Tên người dùng gồm 3–30 ký tự (chữ thường, số, dấu chấm hoặc gạch
            dưới). Đường dẫn trang cá nhân sẽ tự động cập nhật.
          </p>
        </div>

        <div className={styles.fieldBlock}>
          <label htmlFor="setting-fullname" className={styles.fieldLabel}>
            Họ tên
          </label>
          <input
            id="setting-fullname"
            type="text"
            maxLength={60}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Nhập họ tên của bạn"
            className={styles.textInput}
          />
        </div>

        <div className={styles.fieldBlock}>
          <label htmlFor="setting-website" className={styles.fieldLabel}>
            Trang web
          </label>
          <input
            id="setting-website"
            type="text"
            maxLength={200}
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://example.com"
            className={styles.textInput}
          />
          <p className={styles.helperText}>
            Liên kết trang web sẽ hiển thị trực tiếp trong phần tiểu sử trang cá
            nhân của bạn.
          </p>
        </div>

        <div className={styles.fieldBlock}>
          <label htmlFor="setting-bio" className={styles.fieldLabel}>
            Tiểu sử
          </label>
          <div className={styles.textareaWrap}>
            <textarea
              id="setting-bio"
              rows={3}
              maxLength={150}
              value={bio}
              onChange={(e) => setBio(e.target.value.slice(0, 150))}
              placeholder="Tiểu sử"
              className={styles.textarea}
            />
            <span className={styles.charCounter}>{bio.length} / 150</span>
          </div>
        </div>

        <div className={styles.card}>
          <div className={styles.toggleRow}>
            <div className={styles.toggleTextWrap}>
              <p className={styles.toggleTitle}>Hiển thị huy hiệu Threads</p>
              <p className={styles.toggleDesc}>
                Hiển thị liên kết hồ sơ Threads ngay dưới phần giới thiệu trên
                trang cá nhân của bạn.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showThreadsBadge}
              aria-label="Hiển thị huy hiệu Threads"
              onClick={() => setShowThreadsBadge((prev) => !prev)}
              className={`${styles.switchBtn} ${
                showThreadsBadge ? styles.switchBtnOn : ""
              }`}
            >
              <span className={styles.switchKnob} />
            </button>
          </div>
        </div>

        <div className={styles.fieldBlock}>
          <label htmlFor="setting-gender" className={styles.fieldLabel}>
            Giới tính
          </label>
          <select
            id="setting-gender"
            value={gender}
            onChange={(e) => setGender(e.target.value as GenderValue)}
            className={styles.selectInput}
          >
            <option value="male">Nam</option>
            <option value="female">Nữ</option>
            <option value="custom">Tùy chỉnh</option>
            <option value="prefer_not_to_say">Không muốn tiết lộ</option>
          </select>
          <p className={styles.helperText}>
            Thông tin này sẽ không hiển thị trên trang cá nhân công khai của
            bạn.
          </p>
        </div>

        <div className={styles.submitRow}>
          <button
            type="submit"
            disabled={isSaving || !isDirty}
            className={styles.primarySubmitBtn}
          >
            {isSaving ? "Đang lưu..." : "Gửi"}
          </button>
        </div>
      </form>

      {showAvatarModal && (
        <UploadAvatar
          currentAvatar={user.profilePicture}
          onClose={() => setShowAvatarModal(false)}
        />
      )}
    </>
  );
}
