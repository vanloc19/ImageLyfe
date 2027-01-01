"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import PostSetting from "./PostSettingModal";
import PostShareSheet from "./PostShareSheet";
import { updatePostSettings } from "@/services/PostService";
import { reportChatUser, updateChatPreferences } from "@/services/MessengerService";
import { hasClientAuthSession } from "@/utils/authSession";
import { emitPostUpdated, emitAuthorBlocked } from "./postEvents";
import type { Post } from "@/types/Home";

const REPORT_REASONS = ["Spam", "Nội dung không phù hợp", "Quấy rối hoặc bắt nạt", "Thông tin sai sự thật", "Lừa đảo"];
const AUTH_ACTIONS = new Set(["delete", "edit", "hide_likes", "disable_comments", "block", "report"]);
const rowClass = "w-full px-5 py-3 text-center text-ig-body border-t border-[var(--ig-elevated-separator)] hover:bg-[var(--ig-hover-overlay)]";

type View = "menu" | "edit" | "report" | "block" | "about" | "share" | "toast";

interface PostActionsProps {
  post: Post;
  onClose: () => void;
  onDelete: () => void;
  initialView?: "menu" | "report" | "share";
}

export default function PostActions({ post, onClose, onDelete, initialView = "menu" }: PostActionsProps) {
  const [view, setView] = useState<View>(initialView);
  const [caption, setCaption] = useState(post.caption || "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  // The menu calls onClose right after onAction; this keeps follow-up views mounted.
  const keepOpen = useRef(false);
  const author = post.author;
  const url = () => `${window.location.origin}/post/${post._id}`;

  const notify = (text: string) => {
    setMessage(text);
    setView("toast");
    window.setTimeout(onClose, 1800);
  };

  const run = async (task: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
      notify(done);
    } catch {
      notify("Không thực hiện được, vui lòng thử lại");
    } finally {
      setBusy(false);
    }
  };

  const save = (changes: { caption?: string; hideLikes?: boolean; commentsDisabled?: boolean }, done: string) =>
    run(async () => {
      await updatePostSettings(post._id, changes);
      emitPostUpdated(post._id, changes);
    }, done);

  const copy = (text: string, done: string) => run(() => navigator.clipboard.writeText(text), done);

  const handleAction = (action: string) => {
    keepOpen.current = true;
    if (AUTH_ACTIONS.has(action) && !hasClientAuthSession()) {
      window.location.assign("/accounts/login");
    } else if (action === "delete") {
      onDelete();
      onClose();
    } else if (action === "edit" || action === "report" || action === "block") {
      setView(action);
    } else if (action === "about_account") {
      setView("about");
    } else if (action === "hide_likes") {
      setView("toast");
      void save({ hideLikes: !post.hideLikes }, post.hideLikes ? "Đã hiện số lượt thích" : "Đã ẩn số lượt thích");
    } else if (action === "disable_comments") {
      setView("toast");
      void save({ commentsDisabled: !post.commentsDisabled }, post.commentsDisabled ? "Đã bật bình luận" : "Đã tắt bình luận");
    } else if (action === "go_to_post") {
      window.location.assign(url());
    } else if (action === "share") {
      setView("share");
    } else if (action === "copy_link") {
      setView("toast");
      void copy(url(), "Đã sao chép liên kết");
    } else if (action === "embed") {
      setView("toast");
      void copy(`<blockquote><a href="${url()}">Xem bài viết này trên Imagelyfe</a></blockquote>`, "Đã sao chép mã nhúng");
    } else {
      onClose();
    }
  };

  if (view === "menu") {
    return (
      <PostSetting
        profileId={author?.username}
        onAction={handleAction}
        onClose={() => {
          if (!keepOpen.current) onClose();
        }}
        labels={{
          ...(post.hideLikes ? { hide_likes: "Hiện số lượt thích" } : {}),
          ...(post.commentsDisabled ? { disable_comments: "Bật tính năng bình luận" } : {}),
        }}
      />
    );
  }

  if (view === "toast") {
    return message
      ? createPortal(
          <div role="status" className="fixed left-1/2 bottom-20 z-[1200] -translate-x-1/2 whitespace-nowrap rounded-lg bg-[var(--ig-elevated-background)] px-4 py-3 text-ig-body text-[var(--ig-primary-text)] shadow-lg">
            {message}
          </div>,
          document.body,
        )
      : null;
  }

  if (view === "share") {
    return (
      <PostShareSheet
        postId={post._id}
        onShared={() => notify("Đã chia sẻ lên bảng feed")}
        url={url()}
        text={`Bài viết của ${author?.username} trên Imagelyfe`}
        onClose={onClose}
        onCopy={() => {
          setView("toast");
          void copy(url(), "Đã sao chép liên kết");
        }}
      />
    );
  }

  const title = { edit: "Chỉnh sửa chú thích", report: "Báo cáo bài viết", block: `Chặn ${author?.username}?`, about: "Giới thiệu về tài khoản này" }[view as "edit" | "report" | "block" | "about"];

  return createPortal(
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm overflow-hidden rounded-xl bg-[var(--ig-elevated-background)] text-[var(--ig-primary-text)]" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 text-center font-semibold">{title}</div>
        {view === "edit" && (
          <>
            <textarea value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} aria-label="Chú thích" className="block h-32 w-full resize-none border-t border-[var(--ig-elevated-separator)] bg-transparent px-5 py-3 text-base outline-none" />
            <button type="button" disabled={busy} className={`${rowClass} font-semibold text-[#0095f6]`} onClick={() => void save({ caption }, "Đã cập nhật bài viết")}>Xong</button>
          </>
        )}
        {view === "report" &&
          REPORT_REASONS.map((reason) => (
            <button key={reason} type="button" disabled={busy} className={rowClass} onClick={() => void run(() => reportChatUser(author._id, reason, `post:${post._id}`), "Cảm ơn bạn đã báo cáo")}>
              {reason}
            </button>
          ))}
        {view === "block" && (
          <button
            type="button"
            disabled={busy}
            className={`${rowClass} font-semibold text-[#ed4956]`}
            onClick={() =>
              void run(async () => {
                await updateChatPreferences(author._id, { blocked: true });
                emitAuthorBlocked(author._id);
              }, `Đã chặn ${author.username}`)
            }
          >
            Chặn
          </button>
        )}
        {view === "about" && (
          <>
            <p className="px-5 pb-4 text-center text-ig-body">
              {author?.username}
              {author?.checkMark ? " · Đã xác minh" : ""}
              <br />
              Bài viết đăng ngày {new Date(post.createdAt).toLocaleDateString("vi-VN")}
            </p>
            <button type="button" className={rowClass} onClick={() => window.location.assign(`/${author?.username}`)}>Xem trang cá nhân</button>
          </>
        )}
        <button type="button" className={rowClass} onClick={onClose}>Hủy</button>
      </div>
    </div>,
    document.body,
  );
}
