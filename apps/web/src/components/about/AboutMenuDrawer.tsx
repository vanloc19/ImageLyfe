"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import styles from "./AboutPage.module.scss";

const DRAWER_SECTIONS = [
  {
    title: "Về ImageLyfe",
    links: [
      { label: "Giới thiệu chung", href: "/about" },
      { label: "Câu chuyện của chúng tôi", href: "/about/about-us" },
      { label: "Trang chủ mạng xã hội", href: "/" },
    ],
  },
  {
    title: "Tính năng",
    links: [
      { label: "Tổng quan tính năng", href: "/about/features" },
      { label: "Video ngắn Reels", href: "/about/features/reels" },
      { label: "Story 24h & Highlights", href: "/about/features/stories" },
      { label: "Nhắn tin & Gọi video", href: "/about/features/direct" },
      { label: "Tìm kiếm & Khám phá", href: "/about/features/search-and-explore" },
    ],
  },
  {
    title: "An toàn",
    links: [
      { label: "Tổng quan an toàn", href: "/about/safety" },
      { label: "Công cụ an toàn", href: "/about/safety/account-safety" },
      { label: "Quyền riêng tư", href: "/about/safety/privacy" },
      { label: "Bảo mật tài khoản", href: "/about/safety/account-security" },
    ],
  },
  {
    title: "Cộng đồng",
    links: [
      { label: "Tổng quan cộng đồng", href: "/about/community" },
      { label: "Chống quấy rối", href: "/about/community/anti-bullying" },
      { label: "Hướng dẫn phụ huynh", href: "/about/community/parents" },
      { label: "Người trẻ an toàn", href: "/about/community/teen-accounts" },
      { label: "Không gian sáng tạo", href: "/about/community/programs" },
    ],
  },
];

export default function AboutMenuDrawer() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={styles.menuButton}
        onClick={() => setOpen(true)}
        aria-label="Mở menu điều hướng"
        aria-expanded={open}
      >
        <span className={styles.menuLine} />
        <span className={styles.menuLine} />
        <span className={styles.menuLine} />
      </button>

      {open && (
        <div
          className={styles.drawerBackdrop}
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Menu ImageLyfe"
        >
          <aside
            className={styles.drawerPanel}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.drawerHeader}>
              <Link
                href="/about"
                className={styles.drawerBrand}
                onClick={() => setOpen(false)}
              >
                <ImagelyfeLogo variant="full" iconSize={28} fontSize={22} forceTheme="light" />
              </Link>
              <button
                type="button"
                className={styles.drawerClose}
                onClick={() => setOpen(false)}
                aria-label="Đóng menu"
              >
                <X size={24} strokeWidth={1.75} />
              </button>
            </div>

            <nav className={styles.drawerNav} aria-label="Điều hướng mở rộng">
              {DRAWER_SECTIONS.map((section) => (
                <div key={section.title} className={styles.drawerGroup}>
                  <span className={styles.drawerGroupTitle}>{section.title}</span>
                  <ul>
                    {section.links.map((item) => (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          className={styles.drawerLink}
                          onClick={() => setOpen(false)}
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>

            <div className={styles.drawerFooter}>
              <Link
                href="/accounts/register"
                className={styles.gradientPill}
                onClick={() => setOpen(false)}
              >
                <span>TRẢI NGHIỆM NGAY</span>
              </Link>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
