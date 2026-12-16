"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Phone, PhoneOff, Video, UserRound, X } from "lucide-react";
import type { GroupMember } from "@/services/GroupService";
import { SkeletonBox } from "@/components/skeleton/FeedSkeleton";
import styles from "./IncomingCall.module.scss";

export default function IncomingCall({
  caller,
  groupName,
  type,
  onAccept,
  onReject,
  error,
  onEnableSound,
}: {
  caller: GroupMember;
  groupName?: string;
  type: "audio" | "video";
  onAccept: () => void;
  onReject: () => void;
  error?: string;
  onEnableSound?: () => void;
}) {
  const title = useId();
  const ref = useRef<HTMLDivElement>(null);
  const avatarImgRef = useRef<HTMLImageElement | null>(null);
  const [avatarLoaded, setAvatarLoaded] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const displayName =
    caller.fullName?.trim() || caller.username || "Người dùng";

  useEffect(() => {
    setAvatarError(false);
    const img = avatarImgRef.current;
    setAvatarLoaded(Boolean(img && img.complete && img.naturalWidth > 0));
  }, [caller.profilePicture]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onReject();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onReject]);

  return (
    <div className={styles.overlay} data-incoming-call-card>
      <div
        ref={ref}
        className={styles.card}
        role="dialog"
        aria-modal="false"
        aria-labelledby={title}
      >
        <div className={styles.topRow}>
          <p className={styles.eyebrow}>
            <span className={styles.liveDot} aria-hidden="true" />
            <span>Cuộc gọi đến</span>
          </p>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onReject}
            aria-label="Từ chối cuộc gọi"
            title="Từ chối"
          >
            <X size={15} />
          </button>
        </div>

        <div className={styles.identity}>
          <div className={styles.avatar}>
            {caller.profilePicture && !avatarError ? (
              <>
                {!avatarLoaded && (
                  <SkeletonBox className="absolute inset-0 w-full h-full rounded-full z-[1]" />
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  ref={avatarImgRef}
                  src={caller.profilePicture}
                  alt={displayName}
                  onLoad={() => setAvatarLoaded(true)}
                  onError={() => {
                    setAvatarError(true);
                    setAvatarLoaded(true);
                  }}
                  className={`transition-opacity duration-200 ${
                    avatarLoaded ? "opacity-100" : "opacity-0"
                  }`}
                />
              </>
            ) : (
              <UserRound size={26} />
            )}
          </div>
          <div className={styles.meta}>
            <h2 id={title}>{displayName}</h2>
            <p className={styles.subtitle}>
              {type === "video" ? <Video size={13} /> : <Phone size={13} />}
              <span>
                {groupName
                  ? `Nhóm ${groupName}`
                  : type === "video"
                  ? "Cuộc gọi video đến"
                  : "Cuộc gọi thoại đến"}
              </span>
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}

        {onEnableSound && (
          <button type="button" className={styles.btn} onClick={onEnableSound}>
            Bật chuông cuộc gọi
          </button>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.btn} ${styles.reject}`}
            onClick={onReject}
          >
            <PhoneOff size={16} />
            <span>Từ chối</span>
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.accept}`}
            onClick={onAccept}
          >
            {type === "video" ? <Video size={16} /> : <Phone size={16} />}
            <span>Trả lời</span>
          </button>
        </div>
      </div>
    </div>
  );
}
