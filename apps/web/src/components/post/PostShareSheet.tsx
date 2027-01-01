"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Check, Link2, Mail, MoreHorizontal, Users, X } from "lucide-react";
import { FaFacebookF, FaFacebookMessenger, FaTelegram, FaWhatsapp, FaXTwitter } from "react-icons/fa6";
import { getRecentChats, sendMessage, type RecentChat } from "@/services/MessengerService";
import { hasClientAuthSession } from "@/utils/authSession";
import { sharePost, shareToStory, type ShareAudience } from "@/services/PostService";
import { getGroups, sendGroupMessage, type GroupConversation } from "@/services/GroupService";
import { useUser } from "@/hooks/useUser";

const circle = "flex h-14 w-14 items-center justify-center rounded-full bg-[var(--ig-hover-overlay)]";
const item = "flex w-[72px] shrink-0 flex-col items-center gap-2 text-center text-xs";

interface PostShareSheetProps {
  postId: string;
  url: string;
  text: string;
  onShared: () => void;
  onClose: () => void;
  onCopy: () => void;
}

export default function PostShareSheet({ postId, url, text, onShared, onClose, onCopy }: PostShareSheetProps) {
  const [chats, setChats] = useState<RecentChat[]>([]);
  const [status, setStatus] = useState<Record<string, "sending" | "sent" | "error">>({});

  useEffect(() => {
    if (!hasClientAuthSession()) return;
    let active = true;
    getRecentChats()
      .then((list) => active && setChats(list.slice(0, 20)))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const { user: me } = useUser();
  const [caption, setCaption] = useState("");
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");

  const [audience, setAudience] = useState<ShareAudience>("public");
  const [story, setStory] = useState<"idle" | "sending" | "sent">("idle");
  const [storyError, setStoryError] = useState("");
  const [groups, setGroups] = useState<GroupConversation[] | null>(null);
  const [groupError, setGroupError] = useState("");
  const [showGroups, setShowGroups] = useState(false);

  const addToStory = async () => {
    if (story !== "idle") return;
    setStory("sending");
    setStoryError("");
    try {
      await shareToStory(postId);
      setStory("sent");
    } catch (error) {
      setStory("idle");
      setStoryError((error as { message?: string })?.message || "Không đăng được lên tin, thử lại");
    }
  };

  const openGroups = () => {
    setShowGroups((open) => !open);
    if (groups) return;
    setGroupError("");
    getGroups()
      .then((data) => setGroups(data.groups))
      .catch(() => setGroupError("Không tải được danh sách nhóm, bấm Nhóm để thử lại"));
  };

  const sendToGroup = async (groupId: string) => {
    const key = `group:${groupId}`;
    if (status[key] === "sending" || status[key] === "sent") return;
    setStatus((prev) => ({ ...prev, [key]: "sending" }));
    try {
      await sendGroupMessage(groupId, url);
      setStatus((prev) => ({ ...prev, [key]: "sent" }));
    } catch {
      setStatus((prev) => ({ ...prev, [key]: "error" }));
    }
  };

  const shareNow = async () => {
    setSharing(true);
    setShareError("");
    try {
      await sharePost(postId, caption, audience);
      onShared();
    } catch {
      setShareError("Không chia sẻ được, thử lại");
      setSharing(false);
    }
  };

  const send = async (userId: string) => {
    if (status[userId] === "sending" || status[userId] === "sent") return;
    setStatus((prev) => ({ ...prev, [userId]: "sending" }));
    try {
      await sendMessage(userId, url);
      setStatus((prev) => ({ ...prev, [userId]: "sent" }));
    } catch {
      setStatus((prev) => ({ ...prev, [userId]: "error" }));
    }
  };

  const u = encodeURIComponent(url);
  const t = encodeURIComponent(text);
  const targets = [
    { name: "Facebook", icon: <FaFacebookF size={24} />, href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { name: "Telegram", icon: <FaTelegram size={26} />, href: `https://t.me/share/url?url=${u}&text=${t}` },
    { name: "X", icon: <FaXTwitter size={24} />, href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { name: "Email", icon: <Mail size={24} />, href: `mailto:?subject=${t}&body=${u}` },
  ];

  return createPortal(
    <div className="fixed inset-0 z-[1100] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chia sẻ"
        className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-xl bg-[var(--ig-elevated-background)] pb-[env(safe-area-inset-bottom)] text-[var(--ig-primary-text)] sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative border-b border-[var(--ig-elevated-separator)] px-14 py-4 text-center font-semibold">
          Chia sẻ
          <button type="button" aria-label="Đóng" onClick={onClose} className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center">
            <X size={22} />
          </button>
        </div>

        {me && (
          <section className="border-b border-[var(--ig-elevated-separator)] px-4 py-4">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={me.profilePicture || "/default-avatar.png"} alt="" className="h-10 w-10 rounded-full object-cover" />
              <div>
                <span className="block text-ig-body font-semibold">{me.fullName || me.username}</span>
                <div className="mt-1 flex items-center gap-2 text-xs font-semibold">
                  <span className="rounded-md bg-[var(--ig-hover-overlay)] px-2 py-1">Bảng feed</span>
                  <select aria-label="Đối tượng" value={audience} onChange={(e) => setAudience(e.target.value as ShareAudience)} className="rounded-md bg-[var(--ig-hover-overlay)] px-2 py-1 text-[var(--ig-primary-text)] [&>option]:bg-[var(--ig-elevated-background)]">
                    <option value="public">Công khai</option>
                    <option value="friends">Bạn bè</option>
                    <option value="only_me">Chỉ mình tôi</option>
                  </select>
                </div>
              </div>
            </div>
            <textarea
              value={caption}
              maxLength={500}
              onChange={(e) => setCaption(e.target.value)}
              aria-label="Lời chia sẻ"
              placeholder="Hãy nói gì đó về nội dung này..."
              className="mt-3 block h-20 w-full resize-none bg-transparent text-base outline-none"
            />
            <div className="flex items-center justify-end gap-3">
              {shareError && <span role="alert" className="text-sm text-red-500">{shareError}</span>}
              <button type="button" disabled={sharing} onClick={() => void shareNow()} className="min-h-11 rounded-lg bg-[#0095f6] px-6 text-sm font-semibold text-white disabled:opacity-60">
                {sharing ? "Đang chia sẻ…" : "Chia sẻ ngay"}
              </button>
            </div>
          </section>
        )}

        {chats.length > 0 && (
          <section className="border-b border-[var(--ig-elevated-separator)] px-4 py-4">
            <h3 className="mb-3 text-ig-body font-semibold">Gửi bằng tin nhắn</h3>
            <div className="flex gap-3 overflow-x-auto">
              {chats.map(({ user }) => (
                <button key={user._id} type="button" className={item} onClick={() => void send(user._id)}>
                  <span className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={user.profilePicture || "/default-avatar.png"} alt="" className="h-14 w-14 rounded-full object-cover" />
                    {status[user._id] === "sent" && (
                      <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 text-white">
                        <Check size={24} />
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 w-full break-words">
                    {status[user._id] === "sending"
                      ? "Đang gửi…"
                      : status[user._id] === "sent"
                        ? "Đã gửi"
                        : status[user._id] === "error"
                          ? "Lỗi, thử lại"
                          : user.nickname || user.fullName || user.username}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="px-4 py-4">
          <h3 className="mb-3 text-ig-body font-semibold">Chia sẻ lên</h3>
          <div className="flex gap-3 overflow-x-auto">
            {window.matchMedia("(pointer: coarse)").matches && (
              <a className={item} href={`fb-messenger://share?link=${u}`}>
                <span className={circle}><FaFacebookMessenger size={26} /></span>
                Messenger
              </a>
            )}
            <a className={item} href={`https://wa.me/?text=${t}%20${u}`} target="_blank" rel="noopener noreferrer">
              <span className={circle}><FaWhatsapp size={26} /></span>
              WhatsApp
            </a>
            {me && (
              <button type="button" className={item} disabled={story !== "idle"} onClick={() => void addToStory()}>
                <span className={circle}>{story === "sent" ? <Check size={24} /> : <BookOpen size={24} />}</span>
                {story === "sending" ? "Đang đăng…" : story === "sent" ? "Đã đăng tin" : "Tin của bạn"}
              </button>
            )}
            <button type="button" className={item} onClick={onCopy}>
              <span className={circle}><Link2 size={24} /></span>
              Sao chép liên kết
            </button>
            {me && (
              <button type="button" className={item} aria-expanded={showGroups} onClick={openGroups}>
                <span className={circle}><Users size={24} /></span>
                Nhóm
              </button>
            )}
            {targets.map(({ name, icon, href }) => (
              <a key={name} className={item} href={href} target="_blank" rel="noopener noreferrer" onClick={() => window.setTimeout(onClose, 0)}>
                <span className={circle}>{icon}</span>
                {name}
              </a>
            ))}
            {typeof navigator.share === "function" && (
              <button type="button" className={item} onClick={() => void navigator.share({ url, text }).catch(() => {}).finally(onClose)}>
                <span className={circle}><MoreHorizontal size={24} /></span>
                Ứng dụng khác
              </button>
            )}
          </div>
          {storyError && <p role="alert" className="mt-2 text-sm text-red-500">{storyError}</p>}
          {showGroups && (
            <ul className="mt-3">
              {groupError && <li role="alert" className="text-sm text-red-500">{groupError}</li>}
              {!groups && !groupError && <li className="text-sm">Đang tải nhóm…</li>}
              {groups?.length === 0 && <li className="text-sm">Bạn chưa có nhóm nào</li>}
              {groups?.map((group) => (
                <li key={group._id} className="flex min-h-11 items-center justify-between gap-3">
                  <span className="truncate text-sm">{group.name}</span>
                  <button type="button" onClick={() => void sendToGroup(group._id)} className="min-h-11 shrink-0 px-3 text-sm font-semibold text-[#0095f6]">
                    {status[`group:${group._id}`] === "sending" ? "Đang gửi…" : status[`group:${group._id}`] === "sent" ? "Đã gửi" : status[`group:${group._id}`] === "error" ? "Lỗi, thử lại" : "Gửi"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>,
    document.body,
  );
}
