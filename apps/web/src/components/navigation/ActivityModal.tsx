"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  Clapperboard,
  Heart,
  MapPin,
  MessageCircle,
  Monitor,
  Smartphone,
  Tablet,
  X,
} from "lucide-react";
import { getUserActivityApi, type UserActivityData } from "@/services/UserService";
import { useUser } from "@/hooks/useUser";

interface ActivityModalProps {
  open: boolean;
  onClose: () => void;
}

export default function ActivityModal({ open, onClose }: ActivityModalProps) {
  const router = useRouter();
  const { user } = useUser();
  const [tab, setTab] = useState<"likes" | "comments" | "devices">("likes");
  const [data, setData] = useState<UserActivityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void getUserActivityApi()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Không thể tải hoạt động"
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const openPostTarget = (postId: string, type: "image" | "video") => {
    onClose();
    router.push(type === "video" ? `/reels/${postId}` : `/post/${postId}`);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Hoạt động của bạn"
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{
        zIndex: 1200,
        backgroundColor: "rgba(0, 0, 0, 0.65)",
      }}
      onClick={onClose}
    >
      <div
        data-activity-modal="true"
        className="w-full max-w-[540px] max-h-[82dvh] rounded-xl overflow-hidden flex flex-col"
        style={{
          backgroundColor: "var(--ig-elevated-background)",
          border: "1px solid var(--ig-elevated-separator)",
          boxShadow: "var(--ig-strong-shadow)",
          color: "var(--ig-primary-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3 shrink-0"
          style={{ borderBottom: "1px solid var(--ig-separator)" }}
        >
          <span className="w-8" />
          <h2 className="text-ig-body font-semibold">Hoạt động của bạn</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
            style={{ color: "var(--ig-primary-text)" }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Summary strip + quick jump to Saved */}
        {data && (
          <div
            className="flex items-center justify-between gap-3 px-4 py-2.5 text-ig-meta shrink-0"
            style={{
              borderBottom: "1px solid var(--ig-separator)",
              color: "var(--ig-secondary-text)",
            }}
          >
            <div className="flex items-center gap-4">
              <span>
                <strong style={{ color: "var(--ig-primary-text)" }}>
                  {data.likedPosts.length}
                </strong>{" "}
                lượt thích
              </span>
              <span>
                <strong style={{ color: "var(--ig-primary-text)" }}>
                  {data.comments.length}
                </strong>{" "}
                bình luận
              </span>
              <span>
                <strong style={{ color: "var(--ig-primary-text)" }}>
                  {data.savedCount}
                </strong>{" "}
                đã lưu
              </span>
            </div>
            {user?.username && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  router.push(`/${encodeURIComponent(user.username)}?tab=saved`);
                }}
                className="inline-flex items-center gap-1 font-semibold cursor-pointer"
                style={{ color: "var(--ig-borderless-button-text)" }}
              >
                <Bookmark size={13} />
                <span>Xem mục đã lưu</span>
              </button>
            )}
          </div>
        )}

        {/* Tabs */}
        <div
          className="grid grid-cols-3 shrink-0"
          style={{ borderBottom: "1px solid var(--ig-separator)" }}
        >
          <button
            type="button"
            onClick={() => setTab("likes")}
            className="py-2.5 text-ig-body font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            style={{
              color:
                tab === "likes"
                  ? "var(--ig-primary-text)"
                  : "var(--ig-secondary-text)",
              borderBottom:
                tab === "likes"
                  ? "2px solid var(--ig-primary-text)"
                  : "2px solid transparent",
            }}
          >
            <Heart size={15} />
            <span>Lượt thích</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("comments")}
            className="py-2.5 text-ig-body font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            style={{
              color:
                tab === "comments"
                  ? "var(--ig-primary-text)"
                  : "var(--ig-secondary-text)",
              borderBottom:
                tab === "comments"
                  ? "2px solid var(--ig-primary-text)"
                  : "2px solid transparent",
            }}
          >
            <MessageCircle size={15} />
            <span>Bình luận</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("devices")}
            className="py-2.5 text-ig-body font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            style={{
              color:
                tab === "devices"
                  ? "var(--ig-primary-text)"
                  : "var(--ig-secondary-text)",
              borderBottom:
                tab === "devices"
                  ? "2px solid var(--ig-primary-text)"
                  : "2px solid transparent",
            }}
          >
            <Smartphone size={15} />
            <span>Thiết bị</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3 min-h-[260px]">
          {loading ? (
            <div className="grid grid-cols-3 gap-1.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="aspect-square rounded ig-skeleton" />
              ))}
            </div>
          ) : error ? (
            <div
              className="py-12 text-center text-ig-body"
              style={{ color: "var(--ig-error-or-destructive)" }}
            >
              {error}
            </div>
          ) : tab === "likes" ? (
            data && data.likedPosts.length > 0 ? (
              <div className="grid grid-cols-3 gap-1.5">
                {data.likedPosts.map((item) => (
                  <button
                    key={item._id}
                    type="button"
                    onClick={() => openPostTarget(item._id, item.type)}
                    className="relative aspect-square rounded overflow-hidden cursor-pointer group"
                    style={{ backgroundColor: "var(--ig-secondary-background)" }}
                    aria-label={item.caption || `Bài viết của ${item.authorUsername}`}
                  >
                    {item.thumbnailUrl ? (
                      <Image
                        src={item.thumbnailUrl}
                        alt={item.caption || "Bài viết đã thích"}
                        fill
                        className="object-cover group-hover:opacity-85 transition-opacity"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center text-ig-meta px-2 text-center"
                        style={{ color: "var(--ig-secondary-text)" }}
                      >
                        {item.caption || "Bài viết"}
                      </div>
                    )}
                    {item.type === "video" && (
                      <span className="absolute top-1.5 right-1.5 text-white drop-shadow">
                        <Clapperboard size={15} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <div
                className="py-14 text-center text-ig-body"
                style={{ color: "var(--ig-secondary-text)" }}
              >
                Bạn chưa thích bài viết nào gần đây.
              </div>
            )
          ) : tab === "comments" ? (
            data && data.comments.length > 0 ? (
              <div className="space-y-1">
                {data.comments.map((c) => (
                  <button
                    key={c._id}
                    type="button"
                    onClick={() => openPostTarget(c.postId, c.postType)}
                    className="w-full text-left p-2.5 rounded-lg flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-ig-body line-clamp-2">{c.text}</p>
                      <p
                        className="text-ig-meta mt-0.5 truncate"
                        style={{ color: "var(--ig-secondary-text)" }}
                      >
                        {c.postAuthorUsername
                          ? `Trên bài viết của @${c.postAuthorUsername}`
                          : "Trên bài viết"}
                      </p>
                    </div>
                    {c.postThumbnail && (
                      <div className="w-11 h-11 rounded overflow-hidden shrink-0 relative">
                        <Image
                          src={c.postThumbnail}
                          alt=""
                          fill
                          className="object-cover"
                        />
                      </div>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <div
                className="py-14 text-center text-ig-body"
                style={{ color: "var(--ig-secondary-text)" }}
              >
                Bạn chưa bình luận vào bài viết nào.
              </div>
            )
          ) : (
            <div className="space-y-2.5">
              {data?.currentLocationLabel && (
                <div
                  className="px-3 py-2.5 rounded-lg flex items-center gap-2.5 text-ig-meta"
                  style={{
                    backgroundColor: "var(--ig-secondary-background)",
                    border: "1px solid var(--ig-separator)",
                    color: "var(--ig-secondary-text)",
                  }}
                >
                  <MapPin size={15} style={{ color: "var(--ig-primary-text)" }} />
                  <span>
                    Khu vực gần nhất:{" "}
                    <strong style={{ color: "var(--ig-primary-text)" }}>
                      {data.currentLocationLabel}
                    </strong>
                  </span>
                </div>
              )}

              {data?.deviceHistory && data.deviceHistory.length > 0 ? (
                <div className="space-y-1.5">
                  {data.deviceHistory.map((dev, idx) => {
                    const DeviceIcon =
                      dev.deviceType === "mobile"
                        ? Smartphone
                        : dev.deviceType === "tablet"
                        ? Tablet
                        : Monitor;
                    return (
                      <div
                        key={`${dev.deviceLabel}-${idx}`}
                        className="p-2.5 rounded-lg flex items-center gap-3"
                        style={{
                          backgroundColor:
                            idx === 0
                              ? "var(--ig-secondary-background)"
                              : "transparent",
                          border: "1px solid var(--ig-separator)",
                        }}
                      >
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: "var(--ig-hover-overlay)",
                            color: "var(--ig-primary-text)",
                          }}
                        >
                          <DeviceIcon size={17} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="text-ig-body font-medium truncate">
                              {dev.deviceLabel || dev.deviceModel || "Thiết bị"}
                            </p>
                            {idx === 0 && (
                              <span
                                className="text-ig-micro font-semibold px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: "var(--ig-hover-overlay)",
                                  color: "var(--ig-success)",
                                }}
                              >
                                Hiện tại
                              </span>
                            )}
                          </div>
                          <p
                            className="text-ig-meta truncate mt-0.5"
                            style={{ color: "var(--ig-secondary-text)" }}
                          >
                            {[
                              dev.locationLabel,
                              dev.lastSeenAt
                                ? new Date(dev.lastSeenAt).toLocaleString("vi-VN")
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ") || "Đã ghi nhận"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="py-12 text-center text-ig-body"
                  style={{ color: "var(--ig-secondary-text)" }}
                >
                  Chưa ghi nhận thiết bị đăng nhập nào.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
