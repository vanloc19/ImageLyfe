"use client";

import React, { useMemo, useState, useEffect } from "react";
import { ArrowLeft, Search, X, Shield, Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import MobileSidebar from "./MobileSidebar";
import AccountContent from "./AccountContent";
import PrivacyContent from "./PrivacyContent";
import SecurityContent from "./SecurityContent";
import NotificationsContent from "./NotificationsContent";
import {
  AppearanceContent,
  LanguageContent,
  HelpContent,
  AboutContent,
} from "./ExtraTabs";
import { tabs, SettingTab } from "./SettingTabs";
import useLogout from "@/hooks/useLogout";
import styles from "./SettingsView.module.scss";

const GROUP_LABELS: { key: SettingTab["group"]; label: string }[] = [
  { key: "use", label: "Cách bạn dùng Imagelyfe" },
  { key: "audience", label: "Ai có thể xem nội dung của bạn" },
  { key: "app", label: "Ứng dụng và file phương tiện của bạn" },
  { key: "support", label: "Thông tin khác và hỗ trợ" },
];

export default function Setting() {
  const [activeTab, setActiveTab] = useState("account");
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const router = useRouter();
  const { handleLogout, isLoggingOut, logoutError } = useLogout();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && showLogoutModal && !isLoggingOut) {
        setShowLogoutModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showLogoutModal, isLoggingOut]);

  const handleTabClick = (tabId: string) => {
    if (tabId === "logout") {
      setShowLogoutModal(true);
    } else {
      setActiveTab(tabId);
    }
  };

  const onLogout = async () => {
    await handleLogout();
    setShowLogoutModal(false);
  };

  const filteredTabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        (t.keywords && t.keywords.toLowerCase().includes(q)),
    );
  }, [searchQuery]);

  const activeTabMeta = tabs.find((t) => t.id === activeTab);

  const renderTabContent = () => {
    switch (activeTab) {
      case "account":
        return <AccountContent />;
      case "notifications":
        return <NotificationsContent />;
      case "privacy":
        return <PrivacyContent />;
      case "security":
        return <SecurityContent />;
      case "appearance":
        return <AppearanceContent />;
      case "language":
        return <LanguageContent />;
      case "help":
        return <HelpContent />;
      case "about":
        return <AboutContent />;
      default:
        return <AccountContent />;
    }
  };

  return (
    <div className={styles.page}>
      {/* Mobile Header */}
      <div className={styles.mobileBar}>
        <button
          type="button"
          onClick={() => router.back()}
          className="text-[var(--ig-primary-text)] p-1"
          aria-label="Quay lại"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-ig-heading font-semibold text-[var(--ig-primary-text)] truncate">
          {activeTabMeta?.label || "Cài đặt"}
        </h1>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="text-[var(--ig-primary-text)] p-1"
          aria-label="Mở menu cài đặt"
        >
          <Menu size={22} />
        </button>
      </div>

      {/* Mobile Drawer */}
      <MobileSidebar
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        activeTab={activeTab}
        setActiveTab={handleTabClick}
        tabs={tabs}
      />

      {/* Official ImageLyfeDesktop Settings Sidebar */}
      <aside className={styles.sidebar} aria-label="Danh mục cài đặt">
        <h1 className={styles.sidebarTitle}>Cài đặt</h1>

        <div className={styles.searchWrap}>
          <Search size={15} className={styles.searchIcon} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm"
            className={styles.searchInput}
            aria-label="Tìm kiếm cài đặt"
          />
          {searchQuery && (
            <button
              type="button"
              className={styles.searchClear}
              onClick={() => setSearchQuery("")}
              aria-label="Xóa từ khóa"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Account Center Card */}
        {!searchQuery.trim() && (
          <div className={styles.navGroup}>
            <p className={styles.navGroupLabel}>Tài khoản của bạn</p>
            <button
              type="button"
              onClick={() => setActiveTab("security")}
              className={`${styles.metaCard} ${
                activeTab === "security" ? styles.metaCardActive : ""
              }`}
            >
              <div className={styles.metaCardBrand}>
                <Shield size={18} strokeWidth={2} />
                <span>Trung tâm tài khoản</span>
              </div>
              <p className={styles.metaCardDesc}>
                Mật khẩu, bảo mật, thông tin cá nhân, email và số điện thoại.
              </p>
            </button>
          </div>
        )}

        {/* Grouped Navigation Items */}
        {GROUP_LABELS.map((group) => {
          const groupItems = filteredTabs.filter((t) => t.group === group.key);
          if (groupItems.length === 0) return null;
          return (
            <div key={group.key} className={styles.navGroup}>
              <p className={styles.navGroupLabel}>{group.label}</p>
              {groupItems.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabClick(tab.id)}
                    className={`${styles.navItem} ${
                      isActive ? styles.navItemActive : ""
                    }`}
                  >
                    <span className={styles.navIcon}>{tab.icon}</span>
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}

        {/* Logout Item */}
        {filteredTabs.some((t) => t.id === "logout") && (
          <>
            <div className={styles.divider} />
            {filteredTabs
              .filter((t) => t.id === "logout")
              .map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabClick(tab.id)}
                  className={`${styles.navItem} ${styles.navItemDanger}`}
                >
                  <span className={styles.navIcon}>{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              ))}
          </>
        )}

        {filteredTabs.length === 0 && (
          <p className="text-ig-meta text-[var(--ig-secondary-text)] px-3 py-4 text-center">
            Không tìm thấy mục cài đặt phù hợp.
          </p>
        )}
      </aside>

      {/* Main Centered Content Column */}
      <section className={styles.main}>
        <div className={styles.mainInner}>
          <h2 className={styles.sectionHeading}>
            {activeTabMeta?.label || "Chỉnh sửa trang cá nhân"}
          </h2>
          {renderTabContent()}
        </div>
      </section>

      {/* ImageLyfe-style Stacked Logout Modal */}
      {showLogoutModal && (
        <div
          className={styles.logoutOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="ig-logout-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isLoggingOut) {
              setShowLogoutModal(false);
            }
          }}
        >
          <div className={styles.logoutDialog}>
            <div className={styles.logoutHeader}>
              <h3 id="ig-logout-modal-title" className={styles.logoutTitle}>
                Đăng xuất khỏi tài khoản?
              </h3>
              <p className={styles.logoutSubtitle}>
                Bạn sẽ cần đăng nhập lại để tiếp tục sử dụng Imagelyfe.
              </p>
              {logoutError && (
                <p className="mt-3 text-ig-meta text-[#ed4956]">{logoutError}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onLogout}
              disabled={isLoggingOut}
              className={`${styles.logoutAction} ${styles.logoutDanger}`}
            >
              {isLoggingOut ? "Đang đăng xuất..." : "Đăng xuất"}
            </button>
            <button
              type="button"
              onClick={() => setShowLogoutModal(false)}
              disabled={isLoggingOut}
              className={`${styles.logoutAction} ${styles.logoutCancel}`}
            >
              Hủy
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
