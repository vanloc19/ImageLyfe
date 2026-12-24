"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  Settings,
  Activity,
  Bookmark,
  Moon,
  Sun,
  Monitor,
  ChevronLeft,
  Check,
  FileWarning,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useLogout } from "@/hooks/useLogout";
import { useUser } from "@/hooks/useUser";
import { useTheme, type ThemePreference } from "@/contexts/ThemeContext";
import type { NavItem } from "@/hooks/useNavItems";

const getAbsolutePath = (href: string | undefined) => {
  if (!href || href === "#") return "#";
  return href.startsWith("/") ? href : `/${href}`;
};

const THEME_OPTIONS: {
  value: ThemePreference;
  label: string;
  description: string;
  icon: typeof Monitor;
}[] = [
  {
    value: "system",
    label: "Theo thiết bị",
    description: "Tự động theo cài đặt hệ thống",
    icon: Monitor,
  },
  {
    value: "light",
    label: "Chế độ sáng",
    description: "Nền sáng, dễ nhìn ban ngày",
    icon: Sun,
  },
  {
    value: "dark",
    label: "Chế độ tối",
    description: "Nền tối dịu mắt",
    icon: Moon,
  },
];

export default function MoreMenu({
  onClose,
  overflowItems = [],
  onOpenActivity,
  onOpenReport,
  onOpenSwitchAccount,
}: {
  onClose: () => void;
  overflowItems?: NavItem[];
  onOpenActivity?: () => void;
  onOpenReport?: () => void;
  onOpenSwitchAccount?: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { user } = useUser();
  const [activeView, setActiveView] = useState<"main" | "appearance">("main");
  const { preference, resolvedTheme, setPreference } = useTheme();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-more-menu-trigger="true"]')) {
        return;
      }
      if (modalRef.current && !modalRef.current.contains(target as Node)) {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [onClose]);

  const { handleLogout: logout, isLoggingOut, logoutError } = useLogout();
  const handleLogout = () => {
    void logout();
  };

  const currentModeBadge =
    preference === "system"
      ? "Tự động"
      : preference === "light"
      ? "Sáng"
      : "Tối";

  const ActiveThemeIcon = resolvedTheme === "light" ? Sun : Moon;

  return (
    <div
      ref={modalRef}
      data-more-menu="true"
      className="fixed rounded-xl overflow-y-auto"
      style={{
        zIndex: 1000,
        left: "clamp(12px, 1vw, 24px)",
        bottom: "clamp(64px, 7.5dvh, 120px)",
        width: "min(290px, calc(100vw - 24px))",
        maxHeight: "calc(100dvh - 76px)",
        backgroundColor: "var(--ig-menu-background)",
        border: "1px solid var(--ig-elevated-separator)",
        boxShadow: "var(--ig-strong-shadow)",
        color: "var(--ig-menu-text)",
        scrollbarWidth: "none",
        animation: "moreMenuIn 160ms cubic-bezier(0.16, 1, 0.3, 1)",
        transformOrigin: "bottom left",
      }}
    >
      {activeView === "appearance" ? (
        <div className="py-1.5">
          <div
            className="flex items-center justify-between px-3 py-2.5"
            style={{ borderBottom: "1px solid var(--ig-elevated-separator)" }}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveView("main")}
                aria-label="Quay lại menu"
                className="w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                style={{ color: "var(--ig-menu-text)" }}
              >
                <ChevronLeft size={18} />
              </button>
              <span className="text-ig-body font-semibold">Chuyển chế độ</span>
            </div>
            <ActiveThemeIcon size={18} color="currentColor" />
          </div>

          <div className="py-1">
            {THEME_OPTIONS.map((option) => {
              const OptionIcon = option.icon;
              const isSelected = preference === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => setPreference(option.value)}
                  className="w-full text-left px-4 py-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] flex items-center justify-between gap-3 transition-colors"
                  style={{ color: "var(--ig-menu-text)" }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <OptionIcon size={18} color="currentColor" className="shrink-0" />
                    <div className="min-w-0">
                      <div className="text-ig-body font-medium leading-ig-heading">
                        {option.label}
                      </div>
                      <div
                        className="text-ig-meta leading-ig-heading mt-0.5"
                        style={{ color: "var(--ig-secondary-text)" }}
                      >
                        {option.description}
                      </div>
                    </div>
                  </div>
                  {isSelected && (
                    <Check
                      size={17}
                      color="var(--ig-primary-button)"
                      className="shrink-0"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {overflowItems.length > 0 && (
            <>
              <div>
                {overflowItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      onClose();
                      if (item.type === "link") {
                        router.push(getAbsolutePath(item.href));
                        if (item.onClick) item.onClick();
                      } else if (item.onClick) {
                        item.onClick();
                      }
                    }}
                    className="w-full text-left px-4 py-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] flex items-center gap-3 transition-colors"
                    style={{ color: "var(--ig-menu-text)" }}
                  >
                    <span className="w-6 h-6 inline-flex items-center justify-center flex-shrink-0">
                      {item.className === "avatar" &&
                      typeof item.icon === "string" ? (
                        <Image
                          src={item.icon}
                          alt={item.label}
                          width={22}
                          height={22}
                          className="rounded-full object-cover"
                        />
                      ) : (
                        item.icon
                      )}
                    </span>
                    <span className="text-ig-body">{item.label}</span>
                  </button>
                ))}
              </div>
              <div
                className="h-px my-1"
                style={{ backgroundColor: "var(--ig-elevated-separator)" }}
              />
            </>
          )}

          <div>
            {[
              {
                icon: Settings,
                label: "Cài đặt",
                onClick: () => {
                  onClose();
                  router.push("/setting");
                },
              },
              {
                icon: Activity,
                label: "Hoạt động của bạn",
                onClick: () => {
                  onClose();
                  onOpenActivity?.();
                },
              },
              {
                icon: Bookmark,
                label: "Đã lưu",
                onClick: () => {
                  onClose();
                  if (user?.username) {
                    router.push(`/${encodeURIComponent(user.username)}?tab=saved`);
                  } else {
                    router.push("/accounts/login");
                  }
                },
              },
              {
                icon: ActiveThemeIcon,
                label: "Chuyển chế độ",
                badge: currentModeBadge,
                onClick: () => setActiveView("appearance"),
              },
              {
                icon: FileWarning,
                label: "Báo cáo sự cố",
                onClick: () => {
                  onClose();
                  onOpenReport?.();
                },
              },
            ].map(({ icon: Icon, label, badge, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className="w-full text-left px-4 py-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] flex items-center justify-between gap-3 transition-colors"
                style={{ color: "var(--ig-menu-text)" }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon size={20} color="currentColor" />
                  <span className="text-ig-body">{label}</span>
                </span>
                {badge && (
                  <span
                    className="text-ig-meta px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: "var(--ig-secondary-background)",
                      color: "var(--ig-secondary-text)",
                    }}
                  >
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div
            className="h-px my-1"
            style={{ backgroundColor: "var(--ig-elevated-separator)" }}
          ></div>

          <button
            type="button"
            onClick={() => {
              onClose();
              router.push("/posts");
            }}
            className="w-full text-left px-4 py-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] flex items-center gap-3 transition-colors"
            style={{ color: "var(--ig-menu-text)" }}
          >
            <span className="text-ig-body">Threads</span>
          </button>

          <div
            className="h-px my-1"
            style={{ backgroundColor: "var(--ig-elevated-separator)" }}
          ></div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSwitchAccount?.();
            }}
            className="w-full text-left px-4 py-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
            style={{ color: "var(--ig-menu-text)" }}
          >
            <span className="text-ig-body">Chuyển tài khoản</span>
          </button>
          <button
            type="button"
            className="w-full text-left px-4 py-2.5 cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors disabled:opacity-50"
            onClick={handleLogout}
            disabled={isLoggingOut}
            style={{ color: "var(--ig-menu-text)" }}
          >
            <span className="text-ig-body">Đăng xuất</span>
          </button>
          {logoutError && (
            <p role="alert" className="px-4 py-2 text-ig-body text-[#ed4956]">
              {logoutError}
            </p>
          )}
        </>
      )}

      <style jsx>{`
        @keyframes moreMenuIn {
          from {
            opacity: 0;
            transform: translateY(6px) scale(0.97);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
      `}</style>
    </div>
  );
}
