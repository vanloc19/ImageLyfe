"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Play, Plus, Send, X } from "lucide-react";
import { useSelector } from "react-redux";
import { RootState } from "@/store";
import { User } from "@/types/User";
import { OnlineIndicator } from "@/components/common/OnlineIndicator";
import { useCheckOnline } from "@/hooks/useCheckOnline";
import { getVideoPosterUrl } from "@/utils/mediaUrl";
import styles from "./ViewStoryUi.module.scss";

interface RealViewer {
  _id: string;
  username: string;
  fullName: string;
  profilePicture?: string;
  viewedAt: string;
}

interface StoryThumbItem {
  _id: string;
  mediaUrl: string;
  posterUrl?: string | null;
  mediaType: "image" | "video";
}

interface UserWithStatus extends User {
  _id: string;
  isOnline?: boolean;
  lastActive?: string | number | null;
  lastOnline?: string | number | null;
}

const ViewerRow = ({
  viewer,
  onNavigate,
}: {
  viewer: RealViewer;
  onNavigate: () => void;
}) => {
  const router = useRouter();
  const { availableUsers } = useSelector((state: RootState) => state.messenger);
  const { isUserOnline } = useCheckOnline(availableUsers as UserWithStatus[]);
  const isOnline = isUserOnline(viewer._id);

  const secondaryText = isOnline
    ? "Đang hoạt động"
    : viewer.fullName?.trim() || viewer.username;

  return (
    <div className={styles.viewerRow}>
      <Link
        href={`/${encodeURIComponent(viewer.username)}`}
        className={styles.viewerLink}
        onClick={onNavigate}
      >
        <div className={styles.avatarWrap}>
          {viewer.profilePicture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={viewer.profilePicture}
              alt={viewer.fullName || viewer.username}
              className={styles.avatarImg}
            />
          ) : (
            <div className={styles.avatarFallback}>
              {(viewer.username || "U").charAt(0).toUpperCase()}
            </div>
          )}
          <OnlineIndicator isOnline={isOnline} size="sm" />
        </div>
        <div className={styles.viewerInfo}>
          <span className={styles.viewerUsername}>{viewer.username}</span>
          <span className={styles.viewerSub}>{secondaryText}</span>
        </div>
      </Link>

      <button
        type="button"
        className={styles.messageBtn}
        aria-label={`Nhắn tin cho ${viewer.username}`}
        onClick={() => {
          onNavigate();
          router.push(`/messages?id=${encodeURIComponent(viewer._id)}`);
        }}
      >
        <Send size={15} strokeWidth={2} />
      </button>
    </div>
  );
};

export default function ViewStoryUi({
  onClose,
  viewers = [],
  stories = [],
  currentIndex = 0,
  onSelectStory,
  sidePanel = false,
}: {
  onClose: () => void;
  viewers?: RealViewer[];
  stories?: StoryThumbItem[];
  currentIndex?: number;
  onSelectStory?: (idx: number) => void;
  sidePanel?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setVisible(false);
        window.setTimeout(onClose, 220);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const handleClose = () => {
    setVisible(false);
    window.setTimeout(onClose, 220);
  };

  return (
    <div
      className={`${styles.backdrop} ${sidePanel ? styles.sidePanel : ""} ${visible ? styles.backdropVisible : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết về tin"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className={`${styles.sheet} ${visible ? styles.sheetVisible : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.dragHandle} aria-hidden="true" />

        {/* Header */}
        <div className={styles.header}>
          <h3 className={styles.headerTitle}>Chi tiết về tin</h3>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={handleClose}
            aria-label="Đóng chi tiết về tin"
          >
            <X size={20} />
          </button>
        </div>

        {/* Real Story thumbnails strip */}
        <div className={styles.thumbStrip}>
          {stories.map((st, idx) => {
            const thumbSrc =
              st.mediaType === "video"
                ? getVideoPosterUrl(st.mediaUrl, st.posterUrl) || ""
                : st.mediaUrl;
            const isActive = idx === currentIndex;
            return (
              <button
                key={st._id || idx}
                type="button"
                className={`${styles.storyThumbBtn} ${
                  isActive ? styles.storyThumbActive : ""
                }`}
                aria-label={`Chọn tin số ${idx + 1}`}
                onClick={() => onSelectStory?.(idx)}
              >
                {thumbSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbSrc}
                    alt={`Tin ${idx + 1}`}
                    className={styles.storyThumbImg}
                  />
                ) : (
                  <div className="w-full h-full bg-[#252930] grid place-items-center text-white/70">
                    <Play size={18} />
                  </div>
                )}
              </button>
            );
          })}

          <button
            type="button"
            className={styles.addThumbBtn}
            aria-label="Thêm tin mới"
            onClick={() => {
              handleClose();
              window.dispatchEvent(new CustomEvent("ig:open-create-story"));
            }}
          >
            <Plus size={20} strokeWidth={2} />
            <span className="text-ig-micro font-medium">Mới</span>
          </button>
        </div>

        {/* Viewer Count */}
        <div className={styles.countBar}>
          <Eye size={18} strokeWidth={2} className="text-white/90" />
          <span>{viewers.length} người xem</span>
        </div>

        {/* Viewers List */}
        <div className={styles.viewList}>
          {viewers.length === 0 ? (
            <div className={styles.emptyState}>
              <Eye size={28} strokeWidth={1.6} className="text-white/35" />
              <span>Chưa có người xem nào</span>
            </div>
          ) : (
            viewers.map((viewer, idx) => (
              <ViewerRow
                key={viewer._id || idx}
                viewer={viewer}
                onNavigate={handleClose}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
