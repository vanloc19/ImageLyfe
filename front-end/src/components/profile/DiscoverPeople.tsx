"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "@/store";
import {
  initializeFollowStatusForUser,
  toggleFollowState,
} from "@/store/followUnfollow";
import { suggestUsers } from "@/services/HomeService";
import { useUser } from "@/hooks/useUser";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import type { UserSuggestion } from "@/types/Suggestion";
import styles from "./DiscoverPeople.module.scss";

interface ExtendedSuggestion extends UserSuggestion {
  distanceKm?: number | null;
  locationLabel?: string;
}

export default function DiscoverPeople({
  visible,
  currentProfileId,
}: {
  visible: boolean;
  currentProfileId?: string;
}) {
  const dispatch = useDispatch<AppDispatch>();
  const { user: currentUser } = useUser();
  const handleUserClick = useHandleUserClick();
  const { userActionStates } = useSelector(
    (state: RootState) => state.followUnfollow
  );

  const [users, setUsers] = useState<ExtendedSuggestion[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [showAllModal, setShowAllModal] = useState(false);

  useEffect(() => {
    if (!visible || loaded) return;
    let cancelled = false;
    void suggestUsers()
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.users)
          ? (res.users as ExtendedSuggestion[])
          : [];
        setUsers(list);
        for (const u of list) {
          dispatch(
            initializeFollowStatusForUser({
              userId: u._id,
              isFollowing: Boolean(u.isFollowing),
            })
          );
        }
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, loaded, dispatch]);

  if (!visible) return null;

  const visibleList = users.filter(
    (u) =>
      u._id !== currentUser?._id &&
      u._id !== currentProfileId &&
      !dismissedIds.has(u._id)
  );

  if (loaded && visibleList.length === 0) return null;

  const renderVerifiedBadge = () => (
    <svg
      aria-label="Đã xác minh"
      fill="#0095F6"
      height="12"
      role="img"
      viewBox="0 0 40 40"
      width="12"
      className="flex-shrink-0"
    >
      <title>Đã xác minh</title>
      <path
        d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
        fillRule="evenodd"
      />
    </svg>
  );

  return (
    <>
      <section
        className={styles.discoverSection}
        aria-label="Khám phá mọi người gần bạn"
      >
        <div className={styles.headerRow}>
          <h3>Khám phá mọi người</h3>
          {visibleList.length > 0 && (
            <button
              type="button"
              className={styles.seeAllBtn}
              onClick={() => setShowAllModal(true)}
            >
              Xem tất cả
            </button>
          )}
        </div>

        <div className={styles.cardsStrip}>
          {visibleList.map((u) => {
            const state = userActionStates[u._id];
            const isFollowing = Boolean(state?.isFollowing);
            const busy = state?.status === "loading";
            const displayName = u.fullName?.trim() || u.username;

            return (
              <div key={u._id} className={styles.card}>
                <button
                  type="button"
                  className={styles.dismissBtn}
                  aria-label={`Ẩn gợi ý ${displayName}`}
                  onClick={() =>
                    setDismissedIds((prev) => new Set(prev).add(u._id))
                  }
                >
                  <X size={15} />
                </button>

                <button
                  type="button"
                  className={styles.avatarBtn}
                  onClick={() => handleUserClick(u.username)}
                  aria-label={`Xem trang cá nhân ${displayName}`}
                >
                  {u.profilePicture ? (
                    <Image
                      src={u.profilePicture}
                      alt={displayName}
                      fill
                      sizes="76px"
                      className="object-cover"
                    />
                  ) : (
                    <span>{displayName.charAt(0).toUpperCase()}</span>
                  )}
                </button>

                <button
                  type="button"
                  className={styles.nameBtn}
                  onClick={() => handleUserClick(u.username)}
                >
                  <span>{displayName}</span>
                  {u.checkMark && renderVerifiedBadge()}
                </button>

                <p className={styles.subLabel}>
                  {u.locationLabel || "Gợi ý cho bạn"}
                </p>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void dispatch(toggleFollowState(u._id))}
                  className={`${styles.followBtn} ${
                    isFollowing ? styles.followingBtn : ""
                  }`}
                >
                  {busy ? "Đang xử lý..." : isFollowing ? "Đang theo dõi" : "Theo dõi"}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {showAllModal && (
        <div
          className={styles.modalOverlay}
          role="dialog"
          aria-modal="true"
          aria-label="Khám phá mọi người"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAllModal(false);
          }}
        >
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <h4>Khám phá mọi người</h4>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setShowAllModal(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className={styles.modalList}>
              {visibleList.map((u) => {
                const state = userActionStates[u._id];
                const isFollowing = Boolean(state?.isFollowing);
                const busy = state?.status === "loading";
                const displayName = u.fullName?.trim() || u.username;

                return (
                  <div key={u._id} className={styles.modalRow}>
                    <button
                      type="button"
                      className={styles.modalAvatar}
                      onClick={() => {
                        setShowAllModal(false);
                        handleUserClick(u.username);
                      }}
                    >
                      {u.profilePicture ? (
                        <Image
                          src={u.profilePicture}
                          alt={displayName}
                          fill
                          sizes="46px"
                          className="object-cover"
                        />
                      ) : (
                        <span>{displayName.charAt(0).toUpperCase()}</span>
                      )}
                    </button>

                    <button
                      type="button"
                      className={styles.modalMeta}
                      onClick={() => {
                        setShowAllModal(false);
                        handleUserClick(u.username);
                      }}
                    >
                      <strong>{displayName}</strong>
                      <span>{u.locationLabel || `@${u.username}`}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void dispatch(toggleFollowState(u._id))}
                      className={`${styles.followBtn} ${styles.modalFollowBtn} ${
                        isFollowing ? styles.followingBtn : ""
                      }`}
                    >
                      {isFollowing ? "Đang theo dõi" : "Theo dõi"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
