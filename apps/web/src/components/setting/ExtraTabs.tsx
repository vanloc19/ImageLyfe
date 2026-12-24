"use client";

import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Monitor, Moon, Sun } from "lucide-react";
import { useUser } from "@/hooks/useUser";
import { updateProfile } from "@/services/UserService";
import { useTheme, type ThemePreference } from "@/contexts/ThemeContext";
import styles from "./SettingsView.module.scss";

export function AppearanceContent() {
  const { preference, resolvedTheme, setPreference } = useTheme();

  const options: {
    value: ThemePreference;
    title: string;
    subtitle: string;
    icon: typeof Monitor;
  }[] = [
    {
      value: "system",
      title: "Theo thiết bị",
      subtitle: `Tự động đồng bộ theo hệ điều hành (hiện tại: ${
        resolvedTheme === "light" ? "Sáng" : "Tối"
      })`,
      icon: Monitor,
    },
    {
      value: "light",
      title: "Chế độ sáng",
      subtitle: "Nền trắng tinh gọn, rõ nét vào ban ngày",
      icon: Sun,
    },
    {
      value: "dark",
      title: "Chế độ tối",
      subtitle: "Nền tối dịu mắt chuẩn Imagelyfe",
      icon: Moon,
    },
  ];

  return (
    <div className={styles.formStack}>
      <p className={styles.helperText}>
        Chọn chế độ hiển thị cho Imagelyfe hoặc để ứng dụng tự động đi theo cài
        đặt thiết bị của bạn.
      </p>
      {options.map((opt) => {
        const active = preference === opt.value;
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => setPreference(opt.value)}
            className={`${styles.radioCard} ${
              active ? styles.radioCardActive : ""
            }`}
          >
            <div className="flex items-center gap-3">
              <Icon size={20} className="shrink-0" />
              <div>
                <p className={styles.toggleTitle}>{opt.title}</p>
                <p className={styles.toggleDesc}>{opt.subtitle}</p>
              </div>
            </div>
            <span
              className={`${styles.radioDot} ${
                active ? styles.radioDotActive : ""
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}

export function LanguageContent() {
  const { user, updateCurrentUser } = useUser();
  const [language, setLanguage] = useState<"vi" | "en">("vi");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (user?.language === "en" || user?.language === "vi") {
      setLanguage(user.language);
    } else if (typeof window !== "undefined") {
      const saved = localStorage.getItem("ig_language");
      if (saved === "en" || saved === "vi") setLanguage(saved);
    }
  }, [user]);

  const handleSelect = async (nextLang: "vi" | "en") => {
    if (nextLang === language || saving) return;
    const prev = language;
    setLanguage(nextLang);
    setSaving(true);
    setStatus(null);
    try {
      const response = await updateProfile({ language: nextLang });
      if (response.success && response.user) {
        updateCurrentUser(response.user);
      }
      if (typeof window !== "undefined") {
        localStorage.setItem("ig_language", nextLang);
      }
      setStatus({
        type: "success",
        text:
          nextLang === "vi"
            ? "Đã chuyển tùy chọn ngôn ngữ sang Tiếng Việt."
            : "Language preference saved as English.",
      });
    } catch (error) {
      setLanguage(prev);
      setStatus({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "Không thể cập nhật ngôn ngữ.",
      });
    } finally {
      setSaving(false);
    }
  };

  const options: { value: "vi" | "en"; title: string; subtitle: string }[] = [
    {
      value: "vi",
      title: "Tiếng Việt",
      subtitle: "Ngôn ngữ hiển thị mặc định cho giao diện và thông báo",
    },
    {
      value: "en",
      title: "English",
      subtitle: "English (United States)",
    },
  ];

  return (
    <div className={styles.formStack}>
      <p className={styles.helperText}>
        Chọn ngôn ngữ ưu tiên cho tài khoản của bạn.
      </p>
      {options.map((opt) => {
        const active = language === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={saving}
            onClick={() => handleSelect(opt.value)}
            className={`${styles.radioCard} ${
              active ? styles.radioCardActive : ""
            }`}
          >
            <div>
              <p className={styles.toggleTitle}>{opt.title}</p>
              <p className={styles.toggleDesc}>{opt.subtitle}</p>
            </div>
            <span
              className={`${styles.radioDot} ${
                active ? styles.radioDotActive : ""
              }`}
            />
          </button>
        );
      })}
      {status && (
        <div
          role="status"
          className={`${styles.statusBanner} ${
            status.type === "success"
              ? styles.statusSuccess
              : styles.statusError
          }`}
        >
          {status.text}
        </div>
      )}
    </div>
  );
}

const FAQ_LIST = [
  {
    q: "Làm cách nào để thay đổi ảnh đại diện?",
    a: "Bạn có thể nhấn vào ảnh đại diện trên Trang cá nhân hoặc nút 'Đổi ảnh' trong mục Chỉnh sửa trang cá nhân. Ảnh mới sẽ được cập nhật ngay lập tức mà không cần tải lại trang.",
  },
  {
    q: "Tài khoản riêng tư khác gì tài khoản công khai?",
    a: "Ở chế độ riêng tư, chỉ những người theo dõi bạn phê duyệt mới xem được bài viết và danh sách theo dõi. Bạn có thể bật hoặc tắt bất kỳ lúc nào tại mục Quyền riêng tư tài khoản.",
  },
  {
    q: "Làm sao để đổi mật khẩu an toàn?",
    a: "Vào mục Bảo mật & Thông tin cá nhân, nhập mật khẩu hiện tại và đặt mật khẩu mới dài ít nhất 6 ký tự. Tránh dùng lại mật khẩu từ dịch vụ khác.",
  },
  {
    q: "Tôi có thể đăng nhiều ảnh trong một bài viết không?",
    a: "Có. Khi tạo bài viết mới, bạn có thể chọn tối đa 10 ảnh/video, cắt riêng từng ảnh với tỷ lệ Gốc, 1:1, 4:5 hoặc 16:9 và áp dụng bộ lọc màu trước khi chia sẻ.",
  },
];

export function HelpContent() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className={styles.formStack}>
      <p className={styles.helperText}>
        Câu hỏi thường gặp về tài khoản, quyền riêng tư và bài viết.
      </p>
      {FAQ_LIST.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={item.q} className={styles.faqItem}>
            <button
              type="button"
              className={styles.faqTrigger}
              onClick={() => setOpenIdx(isOpen ? null : idx)}
              aria-expanded={isOpen}
            >
              <span>{item.q}</span>
              {isOpen ? (
                <ChevronUp size={18} className="text-[var(--ig-secondary-text)] shrink-0" />
              ) : (
                <ChevronDown size={18} className="text-[var(--ig-secondary-text)] shrink-0" />
              )}
            </button>
            {isOpen && <div className={styles.faqBody}>{item.a}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function AboutContent() {
  const { user } = useUser();
  const joinedDate = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString("vi-VN", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "—";

  return (
    <div className={styles.formStack}>
      <div className={styles.card}>
        <p className={styles.fieldLabel} style={{ marginBottom: 12 }}>
          Thông tin tài khoản
        </p>
        <div className="space-y-3 text-ig-body">
          <div className="flex justify-between gap-4 py-1 border-b border-[var(--ig-separator)]">
            <span className="text-[var(--ig-secondary-text)]">Tên người dùng</span>
            <span className="font-semibold text-[var(--ig-primary-text)]">
              {user?.username || "—"}
            </span>
          </div>
          <div className="flex justify-between gap-4 py-1 border-b border-[var(--ig-separator)]">
            <span className="text-[var(--ig-secondary-text)]">Ngày tham gia</span>
            <span className="text-[var(--ig-primary-text)]">{joinedDate}</span>
          </div>
          <div className="flex justify-between gap-4 py-1 border-b border-[var(--ig-separator)]">
            <span className="text-[var(--ig-secondary-text)]">Quyền riêng tư</span>
            <span className="text-[var(--ig-primary-text)]">
              {user?.isPrivate ? "Riêng tư" : "Công khai"}
            </span>
          </div>
          <div className="flex justify-between gap-4 py-1">
            <span className="text-[var(--ig-secondary-text)]">Trạng thái xác minh</span>
            <span className="text-[var(--ig-primary-text)]">
              {user?.checkMark ? "Đã xác minh" : "Chưa xác minh"}
            </span>
          </div>
        </div>
      </div>

      <div className={styles.card}>
        <p className={styles.toggleTitle}>Imagelyfe Web</p>
        <p className={styles.toggleDesc}>
          Giao diện sáng/tối chuẩn Imagelyfe 2026 hỗ trợ đăng bài nhiều ảnh, bộ
          lọc màu, tin nhắn trực tiếp và đồng bộ hồ sơ theo thời gian thực.
        </p>
      </div>
    </div>
  );
}
