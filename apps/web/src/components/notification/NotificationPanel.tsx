"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { X, Play } from "lucide-react";
import {
  fetchNotificationsPage,
  markNotificationsAsRead,
} from "@/services/NotificationService";
import { followUserApi } from "@/services/UserService";
import { socketService } from "@/libs/SocketClient";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import { getVideoPosterUrl } from "@/utils/mediaUrl";
import { NotificationListSkeleton } from "@/components/skeleton/FeedSkeleton";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { notifyNotificationsRead } from "@/hooks/useUnreadNotifications";
import { readSWR, writeSWR } from "@/utils/fastCache";

type CachedNotifState = {
  notifications: NotificationType[];
  hasMore: boolean;
  nextCursor: string | null;
};

const NOTIF_CACHE_TTL_MS = 60_000;

type FilterTab = "all" | "like" | "comment" | "follow";

type NotificationPost = {
  _id: string;
  fileUrl?: string;
  type?: string;
  caption?: string;
  posterUrl?: string;
  media?: Array<{ url?: string; type?: string; posterUrl?: string }>;
};

type NotificationType = {
  _id: string;
  type: "like" | "comment" | "reply" | "follow" | string;
  fromUser?: {
    _id?: string;
    username?: string;
    fullName?: string;
    profilePicture?: string;
    checkMark?: boolean;
  };
  post?: NotificationPost | string | boolean | null;
  comment?: {
    _id: string;
    text?: string;
    parentId?: string | null;
  } | null;
  isRead: boolean;
  createdAt: string;
};

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "like", label: "Lượt thích" },
  { id: "comment", label: "Bình luận" },
  { id: "follow", label: "Theo dõi" },
];

function formatImageLyfeTime(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const diffSec = Math.max(
    0,
    Math.floor((now.getTime() - date.getTime()) / 1000),
  );

  if (diffSec < 60) return "vừa xong";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ`;

  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays < 7) return `${diffDays} ngày`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} tuần`;

  const day = date.getDate();
  const month = date.getMonth() + 1;
  return `${day} thg ${month}`;
}

function getTimeCategory(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffInDays = Math.floor(
    (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24),
  );

  if (diffInDays <= 0) return "Hôm nay";
  if (diffInDays === 1) return "Hôm qua";
  if (diffInDays <= 7) return "Tuần này";
  if (diffInDays <= 30) return "Tháng này";
  return "Trước đó";
}

function groupNotificationsByTime(notifications: NotificationType[]) {
  const groups: Record<string, NotificationType[]> = {};

  notifications.forEach((notification) => {
    const category = getTimeCategory(notification.createdAt);
    if (!groups[category]) groups[category] = [];
    groups[category].push(notification);
  });

  const order = ["Hôm nay", "Hôm qua", "Tuần này", "Tháng này", "Trước đó"];
  const sorted: Array<[string, NotificationType[]]> = [];

  order.forEach((category) => {
    if (groups[category]?.length) {
      sorted.push([category, groups[category]]);
    }
  });

  return sorted;
}

function getPostId(post: NotificationType["post"]): string | null {
  if (!post || typeof post === "boolean") return null;
  if (typeof post === "string") return post;
  return post._id || null;
}

function getPostThumb(post: NotificationType["post"]): {
  src: string | null;
  isVideo: boolean;
} {
  if (!post || typeof post !== "object") return { src: null, isVideo: false };
  const firstMedia =
    Array.isArray(post.media) && post.media.length > 0 ? post.media[0] : null;
  const rawUrl = firstMedia?.url || post.fileUrl || "";
  if (!rawUrl) return { src: null, isVideo: false };

  const isVideo =
    firstMedia?.type === "video" ||
    post.type === "video" ||
    /\.(mp4|webm|mov|m4v)(\?|$)/i.test(rawUrl);

  if (isVideo) {
    const poster = getVideoPosterUrl(rawUrl, firstMedia?.posterUrl || post.posterUrl);
    return { src: poster || null, isVideo: true };
  }
  return { src: rawUrl, isVideo: false };
}

function getActionCopy(n: NotificationType): string {
  const snippet = n.comment?.text?.trim();
  const truncated =
    snippet && snippet.length > 68
      ? `${snippet.slice(0, 68).trim()}…`
      : snippet;

  switch (n.type) {
    case "like":
      return "đã thích bài viết của bạn.";
    case "comment":
      return truncated
        ? `đã bình luận: ${truncated}`
        : "đã bình luận bài viết của bạn.";
    case "reply":
      return truncated
        ? `đã trả lời bình luận của bạn: ${truncated}`
        : "đã trả lời bình luận của bạn.";
    case "follow":
      return "đã bắt đầu theo dõi bạn.";
    default:
      return "có hoạt động mới.";
  }
}

export default function Notification({
  onClose,
}: { onClose?: () => void } = {}) {
  const initialCache = readSWR<CachedNotifState>("notif:tab:all", NOTIF_CACHE_TTL_MS);
  const [notifications, setNotifications] = useState<NotificationType[]>(
    () => initialCache?.data?.notifications || []
  );
  const [loading, setLoading] = useState(() => !initialCache?.data);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(() => Boolean(initialCache?.data?.hasMore));
  const [nextCursor, setNextCursor] = useState<string | null>(
    () => initialCache?.data?.nextCursor ?? null
  );
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const loadingMoreRef = useRef(false);
  const markedReadOnceRef = useRef(false);
  const [followingMap, setFollowingMap] = useState<Record<string, boolean>>({});
  const [followBusyMap, setFollowBusyMap] = useState<Record<string, boolean>>(
    {},
  );
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>(
    {},
  );
  const [failedAvatarIds, setFailedAvatarIds] = useState<
    Record<string, boolean>
  >({});
  const [notice, setNotice] = useState<string | null>(null);

  const handleUserClick = useHandleUserClick();
  const router = useRouter();
  const showSkeleton = useDelayedLoading(
    loading && notifications.length === 0,
    180,
  );

  const closePanel = () => {
    onClose?.();
    window.dispatchEvent(new CustomEvent("close-panel"));
  };

  useEffect(() => {
    const cacheKey = `notif:tab:${activeTab}`;
    const cached = readSWR<CachedNotifState>(cacheKey, NOTIF_CACHE_TTL_MS);
    if (cached?.data) {
      setNotifications(cached.data.notifications);
      setHasMore(cached.data.hasMore);
      setNextCursor(cached.data.nextCursor);
      setLoading(false);
      setError(null);
      if (cached.isFresh) {
        return;
      }
    } else {
      setLoading(true);
      setError(null);
    }

    const controller = new AbortController();
    let ignore = false;
    loadingMoreRef.current = false;

    fetchNotificationsPage<NotificationType>({
      limit: 20,
      type: activeTab,
      signal: controller.signal,
    })
      .then((page) => {
        if (ignore) return;
        const list = page.notifications;
        setNotifications(list);
        setHasMore(page.hasMore);
        setNextCursor(page.nextCursor);
        writeSWR<CachedNotifState>(cacheKey, {
          notifications: list,
          hasMore: page.hasMore,
          nextCursor: page.nextCursor,
        });
        if (!markedReadOnceRef.current) {
          markedReadOnceRef.current = true;
          if (list.some((n) => !n.isRead)) {
            notifyNotificationsRead();
            markNotificationsAsRead()
              .then(() => {
                if (!ignore) {
                  setNotifications((prev) => {
                    const next = prev.map((item) => ({ ...item, isRead: true }));
                    writeSWR<CachedNotifState>(cacheKey, {
                      notifications: next,
                      hasMore: page.hasMore,
                      nextCursor: page.nextCursor,
                    });
                    return next;
                  });
                }
              })
              .catch(() => {});
          } else {
            notifyNotificationsRead();
          }
        }
      })
      .catch(() => {
        if (!ignore && !controller.signal.aborted && !cached?.data) {
          setError("Không thể tải thông báo");
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [activeTab]);

  const loadMoreNotifications = useCallback(async () => {
    if (loading || !hasMore || !nextCursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchNotificationsPage<NotificationType>({
        limit: 20,
        before: nextCursor,
        type: activeTab,
      });
      setNotifications((prev) => {
        const seen = new Set(prev.map((n) => n._id));
        const merged = [...prev];
        for (const item of page.notifications) {
          if (!seen.has(item._id)) {
            seen.add(item._id);
            merged.push(item);
          }
        }
        return merged;
      });
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
    } catch {
      setHasMore(false);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [loading, hasMore, nextCursor, activeTab]);

  useEffect(() => {
    const handleNewNotification = (data: { notification: unknown }) => {
      const incoming = data?.notification as NotificationType | undefined;
      if (!incoming?._id) return;
      setNotifications((prev) => {
        if (prev.some((n) => n._id === incoming._id)) return prev;
        const next = [incoming, ...prev];
        writeSWR<CachedNotifState>(`notif:tab:all`, {
          notifications: next,
          hasMore,
          nextCursor,
        });
        return next;
      });
    };
    socketService.onNotificationNew(handleNewNotification);
    return () => {
      socketService.offNotificationNew(handleNewNotification);
    };
  }, [hasMore, nextCursor]);

  const filteredNotifications = useMemo(() => {
    if (activeTab === "all") return notifications;
    if (activeTab === "like") {
      return notifications.filter((n) => n.type === "like");
    }
    if (activeTab === "comment") {
      return notifications.filter(
        (n) => n.type === "comment" || n.type === "reply",
      );
    }
    return notifications.filter((n) => n.type === "follow");
  }, [notifications, activeTab]);

  const grouped = useMemo(
    () => groupNotificationsByTime(filteredNotifications),
    [filteredNotifications],
  );

  const handleFollowToggle = async (
    e: React.MouseEvent,
    targetUserId?: string,
  ) => {
    e.stopPropagation();
    if (!targetUserId || followBusyMap[targetUserId]) return;
    const prevFollowed = Boolean(followingMap[targetUserId]);
    setFollowBusyMap((prev) => ({ ...prev, [targetUserId]: true }));
    setFollowingMap((prev) => ({ ...prev, [targetUserId]: !prevFollowed }));
    try {
      const res = await followUserApi(targetUserId);
      if (res?.action === "followed" || res?.action === "unfollowed") {
        setFollowingMap((prev) => ({
          ...prev,
          [targetUserId]: res.action === "followed",
        }));
      }
    } catch {
      setFollowingMap((prev) => ({ ...prev, [targetUserId]: prevFollowed }));
    } finally {
      setFollowBusyMap((prev) => ({ ...prev, [targetUserId]: false }));
    }
  };

  const handleRowClick = (n: NotificationType) => {
    if (n.type === "follow") {
      if (n.fromUser?.username) {
        handleUserClick(n.fromUser.username);
        closePanel();
      }
      return;
    }

    const postId = getPostId(n.post);
    if (!postId) {
      setNotice("Bài viết hoặc bình luận này không còn tồn tại.");
      setTimeout(() => setNotice(null), 2600);
      return;
    }

    if ((n.type === "comment" || n.type === "reply") && n.comment?._id) {
      router.push(
        `/post/${postId}?commentId=${encodeURIComponent(n.comment._id)}`,
      );
      closePanel();
      return;
    }

    if (n.type === "like" || n.type === "comment" || n.type === "reply") {
      router.push(`/post/${postId}`);
      closePanel();
    }
  };

  const handleOpenProfile = (e: React.MouseEvent, username?: string) => {
    e.stopPropagation();
    if (!username) return;
    handleUserClick(username);
    closePanel();
  };

  return (
    <div className="flex flex-col h-full text-[var(--ig-primary-text)] select-none">
      {/* Header matching Imagelyfe Notifications drawer */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3 flex-shrink-0">
        <h1 className="text-ig-title leading-ig-title font-bold tracking-[-0.01em] text-[var(--ig-primary-text)] m-0">
          Thông báo
        </h1>
        <button
          type="button"
          onClick={closePanel}
          aria-label="Đóng thông báo"
          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ig-primary-text)] hover:bg-[var(--ig-hover-overlay)] transition-colors cursor-pointer"
        >
          <X size={20} strokeWidth={2} />
        </button>
      </div>

      {/* Horizontal Filter Pills */}
      <div className="flex items-center gap-2 px-5 pb-3.5 overflow-x-auto flex-shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {FILTER_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 h-8 rounded-full text-ig-meta font-semibold whitespace-nowrap transition-colors cursor-pointer flex-shrink-0 border ${
                isActive
                  ? "bg-[var(--ig-elevated-highlight-background)] text-[var(--ig-primary-text)] border-transparent"
                  : "bg-transparent text-[var(--ig-primary-text)] border-[var(--ig-border-light)] hover:bg-[var(--ig-border-subtle)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="mx-5 mb-2.5 px-3 py-2 rounded-lg bg-[var(--ig-secondary-background)] border border-[var(--ig-border-light)] text-ig-meta text-[var(--ig-primary-text)]">
          {notice}
        </div>
      )}

      {/* Body */}
      <div
        className={`relative flex-1 min-h-0 pb-6 [scrollbar-width:thin] [scrollbar-color:var(--ig-scroll-thumb)_transparent] ${loading && notifications.length === 0 ? "overflow-hidden" : "overflow-y-auto"}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) {
            void loadMoreNotifications();
          }
        }}
      >
        {showSkeleton ? (
          <div className="h-full overflow-hidden px-0 pt-0">
            <NotificationListSkeleton count={6} />
          </div>
        ) : error && grouped.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-[var(--ig-error-or-destructive)] text-ig-body leading-ig-body">{error}</p>
          </div>
        ) : grouped.length === 0 ? (
          loading ? null : (
            <div className="px-6 py-14 text-center">
              <p className="text-[var(--ig-primary-text)] text-ig-body font-semibold mb-1">
                Chưa có thông báo nào
              </p>
              <p className="text-[var(--ig-secondary-text)] text-ig-meta">
                Khi có người thích, bình luận hoặc theo dõi bạn, thông báo sẽ hiện
                ở đây.
              </p>
            </div>
          )
        ) : (
          <div>
            {grouped.map(([timeCategory, items], groupIdx) => (
              <section
                key={timeCategory}
                className={
                  groupIdx > 0
                    ? "border-t border-[var(--ig-border-subtle)] mt-2 pt-1"
                    : "border-t border-[var(--ig-border-subtle)] pt-1"
                }
              >
                <h2 className="px-5 pt-3.5 pb-2 text-ig-heading leading-ig-heading font-bold text-[var(--ig-primary-text)] m-0">
                  {timeCategory}
                </h2>

                <div>
                  {items.map((n, idx) => {
                    const postId = getPostId(n.post);
                    const isDeletedPost = n.type !== "follow" && !postId;
                    const isClickable =
                      (n.type === "follow" && Boolean(n.fromUser?.username)) ||
                      n.type !== "follow";
                    const username = n.fromUser?.username || "Người dùng";
                    const avatarUrl = n.fromUser?.profilePicture;
                    const showAvatarFallback =
                      !avatarUrl || failedAvatarIds[n._id];
                    const thumb = getPostThumb(n.post);
                    const showThumbImg =
                      Boolean(thumb.src) && !failedThumbIds[n._id];
                    const fromUserId = n.fromUser?._id;
                    const isFollowing = Boolean(
                      fromUserId && followingMap[fromUserId],
                    );

                    return (
                      <div
                        key={n._id || idx}
                        role={isClickable ? "button" : undefined}
                        tabIndex={isClickable ? 0 : undefined}
                        onClick={
                          isClickable ? () => handleRowClick(n) : undefined
                        }
                        onKeyDown={
                          isClickable
                            ? (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  handleRowClick(n);
                                }
                              }
                            : undefined
                        }
                        className={`flex items-center gap-3 px-5 py-2.5 transition-colors ${
                          isClickable
                            ? "cursor-pointer hover:bg-[var(--ig-hover-subtle)] active:bg-[var(--ig-hover-overlay)]"
                            : ""
                        } ${!n.isRead ? "bg-[#4a5df9]/[0.08]" : ""} ${
                          isDeletedPost ? "opacity-65" : ""
                        }`}
                      >
                        {/* 44x44 Avatar */}
                        <button
                          type="button"
                          onClick={(e) =>
                            handleOpenProfile(e, n.fromUser?.username)
                          }
                          aria-label={`Xem trang cá nhân ${username}`}
                          className="relative w-11 h-11 rounded-full overflow-hidden flex-shrink-0 bg-[var(--ig-secondary-background)] border border-[var(--ig-border-light)] flex items-center justify-center cursor-pointer p-0"
                        >
                          {!showAvatarFallback && avatarUrl ? (
                            <Image
                              src={avatarUrl}
                              alt={username}
                              width={44}
                              height={44}
                              unoptimized={
                                avatarUrl.startsWith("data:") ||
                                avatarUrl.startsWith("blob:")
                              }
                              onError={() =>
                                setFailedAvatarIds((prev) => ({
                                  ...prev,
                                  [n._id]: true,
                                }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-ig-body font-semibold text-[var(--ig-primary-text)] uppercase">
                              {username.charAt(0)}
                            </span>
                          )}
                        </button>

                        {/* Flowing text + inline compact timestamp */}
                        <div className="flex-1 min-w-0 text-ig-body leading-ig-body text-[var(--ig-primary-text)] break-words">
                          <span
                            onClick={(e) =>
                              handleOpenProfile(e, n.fromUser?.username)
                            }
                            className="font-semibold text-[var(--ig-primary-text)] hover:underline cursor-pointer inline-flex items-center gap-1 align-baseline"
                          >
                            {username}
                            {n.fromUser?.checkMark && (
                              <svg
                                aria-label="Đã xác minh"
                                fill="#0095F6"
                                height="12"
                                role="img"
                                viewBox="0 0 40 40"
                                width="12"
                                className="inline-block flex-shrink-0"
                              >
                                <title>Đã xác minh</title>
                                <path
                                  d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                                  fillRule="evenodd"
                                />
                              </svg>
                            )}
                          </span>{" "}
                          <span className="text-[var(--ig-primary-text)] opacity-90">
                            {getActionCopy(n)}
                          </span>
                          <span className="text-[var(--ig-secondary-text)] ml-1.5 whitespace-nowrap">
                            {formatImageLyfeTime(n.createdAt)}
                          </span>
                        </div>

                        {/* Unread dot */}
                        {!n.isRead && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#4a5df9] flex-shrink-0"
                            aria-label="Chưa đọc"
                          />
                        )}

                        {/* Right accessory: Follow button OR 44x44 Post thumbnail */}
                        {n.type === "follow" && fromUserId ? (
                          <button
                            type="button"
                            disabled={Boolean(followBusyMap[fromUserId])}
                            onClick={(e) => handleFollowToggle(e, fromUserId)}
                            className={`h-8 px-3.5 rounded-lg text-ig-meta font-semibold flex-shrink-0 transition-colors cursor-pointer ${
                              isFollowing
                                ? "bg-[var(--ig-secondary-button-background)] hover:bg-[var(--ig-secondary-button-hover)] text-[var(--ig-secondary-button-text)]"
                                : "bg-[#4a5df9] hover:bg-[#4150f7] text-white"
                            }`}
                          >
                            {isFollowing ? "Đang theo dõi" : "Theo dõi"}
                          </button>
                        ) : postId && (showThumbImg || thumb.isVideo) ? (
                          <div className="relative w-11 h-11 rounded-ig-button overflow-hidden flex-shrink-0 bg-[var(--ig-secondary-background)] border border-[var(--ig-border-light)] flex items-center justify-center">
                            {showThumbImg && thumb.src ? (
                              <Image
                                src={thumb.src}
                                alt="Bài viết"
                                width={44}
                                height={44}
                                unoptimized
                                onError={() =>
                                  setFailedThumbIds((prev) => ({
                                    ...prev,
                                    [n._id]: true,
                                  }))
                                }
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Play
                                size={16}
                                className="text-white/80 fill-white/80"
                              />
                            )}
                            {thumb.isVideo && showThumbImg && (
                              <span className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-black/60 flex items-center justify-center">
                                <Play
                                  size={9}
                                  className="text-white fill-white ml-0.5"
                                />
                              </span>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
            {loadingMore && (
              <p className="text-ig-meta leading-ig-meta text-[var(--ig-secondary-text)] text-center py-4">
                Đang tải thêm thông báo...
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
