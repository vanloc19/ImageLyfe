"use client";

import React, { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { User } from "@/types/User";
import IsProfile from "./ProfileOwnerOnly";
import styles from "./ProfileInfo.module.scss";
import Link from "next/link";
import { useChatRedirect } from "@/hooks/useChatRedirect";
import { useSelector, useDispatch } from "react-redux";
import type { RootState, AppDispatch } from "@/store";
import {
  toggleFollowState,
  resetUserActionState,
  initializeFollowStatusForUser,
  UserActionState,
} from "@/store/followUnfollow";
import {
  getSessionUserId,
  hasSessionHintCookie,
  isSessionAuthenticated,
} from "@/utils/authSession";

export default function Action({
  user,
  showDiscover = false,
  onToggleDiscover,
}: {
  user: User;
  showDiscover?: boolean;
  onToggleDiscover?: () => void;
}) {
  const dispatch = useDispatch<AppDispatch>();
  const redirectToChat = useChatRedirect();
  const [copiedToast, setCopiedToast] = useState(false);

  const userIdForAction = user._id;

  useEffect(() => {
    if (!userIdForAction) return;
    const currentUserId = getSessionUserId();
    const isFollowing =
      typeof user.isFollowing === "boolean"
        ? user.isFollowing
        : Boolean(user.followers?.includes(currentUserId ?? ""));

    dispatch(
      initializeFollowStatusForUser({
        userId: userIdForAction,
        isFollowing,
      })
    );
  }, [dispatch, userIdForAction, user.followers, user.isFollowing]);

  const actionStateForThisUser = useSelector(
    (state: RootState) =>
      state.followUnfollow.userActionStates[userIdForAction] ||
      ({
        status: "idle",
        error: null,
        isFollowing: false,
      } as UserActionState)
  );

  const displayAsFollowing = actionStateForThisUser.isFollowing;

  const hasGuestAuth = () =>
    typeof window !== "undefined" &&
    (isSessionAuthenticated() || hasSessionHintCookie());

  const redirectGuestToLogin = () => {
    if (typeof window !== "undefined") {
      window.location.assign("/accounts/login");
    }
  };

  const handleToggleFollow = async () => {
    if (!hasGuestAuth()) {
      redirectGuestToLogin();
      return;
    }
    if (!userIdForAction || actionStateForThisUser.status === "loading") return;
    await dispatch(toggleFollowState(userIdForAction));
  };

  const handleMessageClick = () => {
    if (!hasGuestAuth()) {
      redirectGuestToLogin();
      return;
    }
    redirectToChat(user);
  };

  const handleShareProfile = async () => {
    if (typeof window === "undefined") return;
    const profileUrl = `${window.location.origin}/${encodeURIComponent(user.username)}`;
    try {
      if (navigator.share && window.innerWidth <= 768) {
        await navigator.share({
          title: user.fullName?.trim() || user.username,
          url: profileUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(profileUrl);
    } catch {
      // Fallback copy handled silently
    }
    setCopiedToast(true);
    window.setTimeout(() => setCopiedToast(false), 1800);
  };

  let followButtonText = "Theo dõi";
  let buttonClasses = `${styles.edit} ${styles.followButton}`;

  if (displayAsFollowing) {
    followButtonText = "Đang theo dõi";
    buttonClasses = `${styles.edit} ${styles.followingButton}`;
  }

  if (actionStateForThisUser.status === "loading") {
    followButtonText = displayAsFollowing ? "Đang hủy..." : "Đang theo dõi...";
    buttonClasses += ` ${styles.disabled}`;
  }

  const discoverBtn = onToggleDiscover ? (
    <button
      type="button"
      onClick={onToggleDiscover}
      aria-label="Khám phá mọi người"
      aria-pressed={showDiscover}
      className={`${styles.discoverToggleBtn} ${
        showDiscover ? styles.discoverToggleActive : ""
      }`}
    >
      <UserPlus size={17} strokeWidth={2} />
    </button>
  ) : null;

  return (
    <IsProfile
      profileId={user.username}
      fallback={
        <div className={styles.action_btn_wrapper}>
          <div className={styles.action_btn}>
            <button
              type="button"
              className={buttonClasses}
              onClick={handleToggleFollow}
              disabled={actionStateForThisUser.status === "loading"}
            >
              {followButtonText}
            </button>
            <button
              type="button"
              className={styles.viewArchive}
              onClick={handleMessageClick}
            >
              Nhắn tin
            </button>
          </div>
          {actionStateForThisUser.status === "error" &&
            actionStateForThisUser.error && (
              <div className="w-full mt-2 text-center">
                <p className="text-[#ed4956] text-ig-meta m-0">
                  {actionStateForThisUser.error}
                  <button
                    type="button"
                    onClick={() =>
                      dispatch(resetUserActionState(userIdForAction))
                    }
                    className="ml-2 px-1.5 py-0.5 rounded border border-[var(--ig-input-border-secondary)] text-[var(--ig-primary-text)] cursor-pointer"
                  >
                    Bỏ qua
                  </button>
                </p>
              </div>
            )}
        </div>
      }
    >
      <div className={styles.action_btn}>
        <Link href="/setting" className={styles.edit}>
          Chỉnh sửa
        </Link>
        <button
          type="button"
          onClick={() => void handleShareProfile()}
          className={styles.viewArchive}
        >
          {copiedToast ? "Đã sao chép!" : "Chia sẻ trang..."}
        </button>
        {discoverBtn}
      </div>
    </IsProfile>
  );
}
