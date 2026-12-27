"use client";

import React from "react";
import Link from "next/link";
import styles from "./Footer.module.scss";
import { usePathname } from "next/navigation";

interface FooterProps {
  type?: "login" | "home";
}

const FOOTER_LINKS: Array<{ label: string; href: string }> = [
  { label: "ImageLyfe", href: "/" },
  { label: "Giới thiệu", href: "/about" },
  { label: "Khám phá", href: "/explore" },
  { label: "Bài viết", href: "/posts" },
  { label: "Reels", href: "/reels" },
  { label: "Quyền riêng tư", href: "/privacy" },
  { label: "Điều khoản", href: "/terms" },
  { label: "Đăng nhập", href: "/accounts/login" },
  { label: "Đăng ký", href: "/accounts/register" },
];

const Footer: React.FC<FooterProps> = ({ type = "home" }) => {
  const pathname = usePathname();

  if (
    pathname &&
    (pathname === "/about" ||
      pathname.startsWith("/about/") ||
      pathname === "/setting" ||
      pathname.includes("call-modal") ||
      pathname.includes("post") ||
      pathname.startsWith("/reels"))
  ) {
    return null;
  }

  const containerClass =
    type === "login" ? styles.container : styles["container-home"];

  return (
    <footer className={containerClass}>
      <nav className={styles.linksList} aria-label="Liên kết chân trang">
        {FOOTER_LINKS.map((link) => (
          <Link key={link.href} href={link.href} className={styles.linkItem}>
            {link.label}
          </Link>
        ))}
      </nav>
      <div className={styles.metaRow}>
        <span>Tiếng Việt</span>
        <span>© 2026 ImageLyfe</span>
      </div>
    </footer>
  );
};

export default Footer;
