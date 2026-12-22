"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import styles from "./ProfileHeader.module.scss";
import { User } from "@/types/User";
import {
  ChevronDown,
  ChevronLeft,
  Lock,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import IsProfile from "./ProfileOwnerOnly";

const AccountSwitcherModal = dynamic(
  () => import("@/components/auth/AccountSwitcherModal"),
  { ssr: false }
);

export default function HeaderProfile({
  user,
}: {
  user: User;
}) {
  const router = useRouter();
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);

  const handleShareProfile = async () => {
    if (typeof window === "undefined") return;
    const profileUrl = `${window.location.origin}/${encodeURIComponent(user.username)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: user.fullName?.trim() || user.username,
          url: profileUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(profileUrl);
    } catch {
      // ignore share/clipboard cancellation
    }
  };

  const verifiedBadge = user.checkMark ? (
    <svg
      aria-label="Đã xác minh"
      fill="rgb(0, 149, 246)"
      height="14"
      role="img"
      viewBox="0 0 40 40"
      width="14"
      className="flex-shrink-0"
    >
      <title>Đã xác minh</title>
      <path
        d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
        fillRule="evenodd"
      />
    </svg>
  ) : null;

  return (
    <div className={styles.headerProfile}>
      <IsProfile
        profileId={user.id || user.username}
        fallback={
          <div className={styles.content}>
            <div className={styles.leftVisitor}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Quay lại"
                onClick={() => router.back()}
              >
                <ChevronLeft size={26} />
              </button>
              <div className={styles.usernameContainer}>
                <h2 className={styles.username}>{user.username}</h2>
                {verifiedBadge}
              </div>
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Chia sẻ trang cá nhân"
                onClick={handleShareProfile}
              >
                <MoreHorizontal size={22} />
              </button>
            </div>
          </div>
        }
      >
        <div className={styles.content}>
          <div className={styles.leftOwner}>
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Tạo bài viết mới"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("ig:open-create-post"))
              }
            >
              <Plus size={25} strokeWidth={2} />
            </button>
          </div>

          <button
            type="button"
            className={styles.ownerUsernameButton}
            onClick={() => setIsSwitcherOpen(true)}
            aria-label={`Chuyển tài khoản, đang sử dụng ${user.username}`}
            aria-haspopup="dialog"
            aria-expanded={isSwitcherOpen}
          >
            <div className={styles.usernameContainer}>
              {user.isPrivate && (
                <Lock size={14} className={styles.lockIcon} aria-hidden="true" />
              )}
              <h2 className={styles.username}>{user.username}</h2>
              {verifiedBadge}
              <ChevronDown size={16} className={styles.chevronIcon} aria-hidden="true" />
            </div>
          </button>

          <div className={styles.actions}>
            <Link
              href="/messages"
              className={styles.iconButton}
              aria-label="Tin nhắn"
            >
              <MessageCircle size={22} />
            </Link>
            <Link
              href="/setting"
              className={styles.menuButton}
              aria-label="Cài đặt"
            >
              <Menu size={24} />
            </Link>
          </div>
        </div>
      </IsProfile>
      <AccountSwitcherModal
        open={isSwitcherOpen}
        onClose={() => setIsSwitcherOpen(false)}
      />
    </div>
  );
}
