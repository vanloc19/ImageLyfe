"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { FaPlus } from "react-icons/fa6";
import { useUser } from "@/hooks/useUser";
import {
  getCachedUserAvatar,
  subscribeAuthSession,
} from "@/utils/authSession";

interface AddStoryItemProps {
  onClick?: () => void;
}

export default function AddStoryItem({ onClick }: AddStoryItemProps) {
  const { user } = useUser();
  const [cachedAvatar, setCachedAvatar] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string>("");
  const [failedSrc, setFailedSrc] = useState<string>("");
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const syncAvatar = () => {
      setCachedAvatar(getCachedUserAvatar());
    };
    syncAvatar();
    return subscribeAuthSession(syncAvatar);
  }, []);

  const rawAvatar = user?.profilePicture || cachedAvatar || "";
  const avatarSrc =
    rawAvatar && rawAvatar !== "/api/placeholder/60/60" ? rawAvatar : "";

  useEffect(() => {
    if (!avatarSrc) return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(avatarSrc);
    }
  }, [avatarSrc]);

  const isImageReady = Boolean(avatarSrc && loadedSrc === avatarSrc);
  const isImageFailed = Boolean(avatarSrc && failedSrc === avatarSrc);
  const showAvatarSkeleton = !avatarSrc || (!isImageReady && !isImageFailed);

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center space-y-1"
      style={{ cursor: "pointer" }}
      aria-label="Tạo tin mới"
    >
      {/* Avatar Container */}
      <div className="relative">
        {/* Avatar Image */}
        <div className="relative w-[4.5rem] h-[4.5rem] sm:w-16 sm:h-16 rounded-full overflow-hidden bg-[var(--ig-secondary-background)]">
          {showAvatarSkeleton && (
            <div
              data-testid="add-story-avatar-skeleton"
              className="absolute inset-0 rounded-full ig-skeleton"
              aria-hidden="true"
            />
          )}

          {avatarSrc && !isImageFailed ? (
            <Image
              ref={imgRef}
              src={avatarSrc}
              alt="Thêm tin"
              width={72}
              height={72}
              unoptimized={
                avatarSrc.startsWith("data:") || avatarSrc.startsWith("blob:")
              }
              onLoad={() => setLoadedSrc(avatarSrc)}
              onError={() => setFailedSrc(avatarSrc)}
              className={`w-full h-full object-cover transition-opacity duration-200 ${
                isImageReady ? "opacity-100" : "opacity-0"
              }`}
            />
          ) : isImageFailed ? (
            <div
              data-testid="add-story-avatar-fallback"
              className="w-full h-full flex items-center justify-center bg-[var(--ig-secondary-background)]"
              aria-hidden="true"
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--ig-secondary-text)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </div>
          ) : null}
        </div>

        {/* Add Story Button */}
        <div className="absolute -bottom-0.5 -right-0.5 z-10 w-6 h-6 sm:w-5 sm:h-5 bg-[var(--ig-primary-text)] rounded-full flex items-center justify-center border-2 border-[var(--ig-primary-background)]">
          <FaPlus size={12} className="text-[var(--ig-primary-background)] leading-none p-0" />
        </div>
      </div>

      {/* them tin */}
      <span className="text-[var(--ig-primary-text)] text-[0.75rem] leading-[0.9375rem] text-center max-w-[4.625rem] sm:max-w-16 truncate mt-1">
        Tin của bạn
      </span>
    </button>
  );
}
