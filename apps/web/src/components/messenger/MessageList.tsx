"use client";
import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { MdOutlineReply } from "react-icons/md";
import { HiOutlineFaceSmile } from "react-icons/hi2";
import { IoMdMore } from "react-icons/io";
import { RotateCcw, Trash2 } from "lucide-react";
import { useTime } from "@/hooks/useTime";
import type { Message } from "@/types/User";
import { usePrivateMedia } from '@/upload/usePrivateMedia';
import { enqueue, useUploads } from '@/upload/engine';
import VideoPlayer from "@/components/common/VideoPlayer";
import { getVideoPosterUrl } from "@/utils/mediaUrl";
import { computeChatMediaBox } from "@/utils/compressMedia";
import { ReplyMessageDisplayText, ReplyMessageBubble } from "./ReplyMessage";
import { extractFirstUrl, MentionText } from "@/components/common/MentionText";
import MessageLinkPreview from "./MessageLinkPreview";
import styles from "./MessengerWorkspace.module.scss";
import {
  PhoneIcon,
  VideoIcon,
  CallMissedIcon,
  CallVideoMissedIcon,
} from "@/components/common/ReferenceIcons";
import { callLabel, callDuration } from "./callRecord";
const ImageVideoPreview = dynamic(
  () => import("@/components/common/MediaPreview"),
  { ssr: false },
);

function getId(id: unknown): string {
  if (!id) return "";
  if (typeof id === "string") return id;
  if (
    typeof id === "object" &&
    id !== null &&
    "_id" in id &&
    typeof (id as { _id: unknown })._id === "string"
  ) {
    return (id as { _id: string })._id;
  }
  return "";
}

type Props = {
  messages: Message[];
  replyMessages?: Message[];
  userId: string;
  senders: {
    _id: string;
    username: string;
    profilePicture?: string;
    fullName?: string;
  }[];
  preview?: boolean;
  showNames?: boolean;
  onReply: (id: string) => void;
  onRecallMessage?: (messageId: string) => void | Promise<void>;
  onDeleteMessageForMe?: (messageId: string) => void | Promise<void>;
  onCallBack?: (callType: "audio" | "video") => void;
};
export default function MessageList({
  messages: rows,
  replyMessages = rows,
  userId,
  senders,
  preview = false,
  showNames = false,
  onReply,
  onRecallMessage,
  onDeleteMessageForMe,
  onCallBack,
}: Props) {
  const messages = usePrivateMedia(rows, userId);
  const jobs = useUploads(state => state.jobs);
  const { formatTime } = useTime();
  const [previewMedia, setPreviewMedia] = useState<{
    src: string;
    type: "image" | "video";
    initialTime?: number;
  } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [swipeState, setSwipeState] = useState<{
    id: string;
    offset: number;
  } | null>(null);
  const swipeGestureRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    isOwn: boolean;
    locked: "h" | "v" | null;
    offset: number;
  } | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const close = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-message-menu]")) return;
      setOpenMenuId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenuId]);
  // Mobile: sent bubbles share one screen-wide gradient, so each needs its viewport offset.
  // (background-attachment: fixed does not work on iOS Safari.)
  const paintBubblesRef = useRef(() => {});
  useEffect(() => {
    let frame = 0;
    const paint = () => {
      frame = 0;
      if (window.innerWidth > 768) return;
      const bubbles = document.querySelectorAll<HTMLElement>(`.${styles.outgoingBubble}`);
      const tops = Array.from(bubbles, (el) => el.getBoundingClientRect().top);
      bubbles.forEach((el, i) => {
        el.style.backgroundPositionY = `${-tops[i]}px`;
      });
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(paint);
    };
    paintBubblesRef.current = schedule;
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, []);
  useLayoutEffect(() => paintBubblesRef.current());
  const handleReplyClick = (replyToId: string) => {
    const el = document.getElementById(`message-${replyToId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const messageBubble = el.querySelector(".message-bubble");
      if (messageBubble) {
        messageBubble.classList.add("ring-2", "ring-white");
        setTimeout(() => {
          messageBubble.classList.remove("ring-2", "ring-white");
        }, 1200);
      }
    }
  };

  const handleEmojiReaction = (_messageId: string) => {
    void _messageId;
  };

  return (
    <>
      {messages.map((msg, index) => {
        const msgSenderId = getId(msg.senderId);
        const msgReceiverId = getId(msg.receiverId);
        const sender = senders.find((user) => user._id === msgSenderId);
        const isCurrentUser = msgSenderId === userId;
        const failed = msg.pendingUpload && isCurrentUser && jobs.find(j => j.ownerId === userId && j.id === msg._id && j.error);
        const showSenderName =
          showNames &&
          !isCurrentUser &&
          (index === 0 || getId(messages[index - 1].senderId) !== msgSenderId);
        const nextMsg =
          index < messages.length - 1 ? messages[index + 1] : null;
        const isSameSenderAsNext = Boolean(
          nextMsg && getId(nextMsg.senderId) === msgSenderId,
        );
        const showPartnerAvatar = !isCurrentUser && !isSameSenderAsNext;
        const messageKey =
          msg.clientKey ||
          (msg._id ? `${msg._id}-${index}` : `temp-${msg.senderId}-${index}`);
        const mediaBox =
          msg.mediaType === "video" || msg.mediaType === "image"
            ? computeChatMediaBox(
                msg.mediaWidth,
                msg.mediaHeight,
                msg.mediaType === "video" ? 220 : 200,
                msg.mediaType === "video" ? 240 : 210,
              )
            : null;

        // Facebook/ImageLyfecentered system message (leave, kick, rename, add member)
        if (msg.type === "system") {
          return (
            <div
              key={messageKey}
              id={`message-${msg._id}`}
              className={styles.systemMessage}
              title={new Date(msg.createdAt).toLocaleString("vi-VN")}
            >
              <span>{msg.message}</span>
            </div>
          );
        }

        if (msg.call) {
          const isMissedIncoming =
            !isCurrentUser &&
            ["missed", "cancelled", "declined"].includes(msg.call.status);
          const isCancelledOutgoing =
            isCurrentUser &&
            ["cancelled", "declined"].includes(msg.call.status);
          const isRedCall = isMissedIncoming || isCancelledOutgoing;
          const Icon = isRedCall
            ? msg.call.type === "video"
              ? CallVideoMissedIcon
              : CallMissedIcon
            : msg.call.type === "video"
              ? VideoIcon
              : PhoneIcon;
          const titleText = isMissedIncoming
            ? msg.call.type === "video"
              ? "Cuộc gọi video nhỡ"
              : "Cuộc gọi nhỡ"
            : callLabel(msg.call);
          const subtitleText =
            msg.call.status === "completed"
              ? callDuration(msg.call.durationSeconds)
              : isCurrentUser
                ? "Cuộc gọi đi"
                : "Cuộc gọi đến";

          return (
            <div
              key={messageKey}
              id={`message-${msg._id}`}
              className={`flex mb-3 ${isCurrentUser ? "justify-end" : ""}`}
            >
              <button
                type="button"
                data-call-record={msg.call.id}
                onClick={() => onCallBack?.(msg.call!.type)}
                disabled={!onCallBack}
                className={`${styles.callRecord} ${
                  isMissedIncoming ? styles.missedCallCard : ""
                } ${isCancelledOutgoing ? styles.cancelledCallCard : ""} ${
                  onCallBack ? styles.callRecordClickable : ""
                }`}
                title={`${new Date(msg.createdAt).toLocaleString("vi-VN")} — Nhấn để gọi lại`}
              >
                <span className={isRedCall ? styles.missedCallIcon : ""}>
                  <Icon />
                </span>
                <div className="text-left min-w-0 flex-none">
                  <p className={isRedCall ? styles.missedCallTitle : ""}>
                    {titleText}
                  </p>
                  <small>{subtitleText}</small>
                </div>
                {onCallBack && msg.call.status !== "completed" && (
                  <span className={styles.callBackBadge}>Gọi lại</span>
                )}
              </button>
            </div>
          );
        }
        const tooltipTime = formatTime(
          typeof msg.createdAt === "number"
            ? new Date(msg.createdAt)
            : !isNaN(Number(msg.createdAt))
              ? new Date(Number(msg.createdAt))
              : msg.createdAt,
          "HH:mm",
        );

        const canSwipeReply = Boolean(
          !msg.isRecalled && !msg.pendingUpload && msg._id,
        );
        const firstLinkUrl =
          !msg.isRecalled && msg.message ? extractFirstUrl(msg.message) : null;
        const activeOffset = swipeState?.id === msg._id ? swipeState.offset : 0;
        const swipeProgress = Math.min(1, Math.abs(activeOffset) / 42);

        return (
          <div
            key={messageKey}
            id={`message-${msg._id}`}
            data-no-tab-swipe="true"
            className={`${styles.messageContainer} ${styles.swipeRowWrap} ${
              isSameSenderAsNext ? "mb-1" : "mb-3"
            } ${isCurrentUser ? "justify-end" : ""}`}
            onTouchStart={(e) => {
              if (!canSwipeReply || e.touches.length !== 1) return;
              const t = e.touches[0];
              swipeGestureRef.current = {
                id: msg._id,
                startX: t.clientX,
                startY: t.clientY,
                isOwn: isCurrentUser,
                locked: null,
                offset: 0,
              };
            }}
            onTouchMove={(e) => {
              const g = swipeGestureRef.current;
              if (!g || g.id !== msg._id || e.touches.length !== 1) return;
              const t = e.touches[0];
              const dx = t.clientX - g.startX;
              const dy = t.clientY - g.startY;
              if (!g.locked) {
                if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
                  g.locked = "v";
                  return;
                }
                if (Math.abs(dx) > 8) {
                  g.locked = "h";
                } else {
                  return;
                }
              }
              if (g.locked !== "h") return;
              const validDir = g.isOwn ? dx < 0 : dx > 0;
              const clamped = validDir
                ? g.isOwn
                  ? Math.max(-56, dx * 0.72)
                  : Math.min(56, dx * 0.72)
                : 0;
              g.offset = clamped;
              setSwipeState({ id: msg._id, offset: clamped });
            }}
            onTouchEnd={() => {
              const g = swipeGestureRef.current;
              swipeGestureRef.current = null;
              if (g && g.id === msg._id && Math.abs(g.offset) >= 40) {
                onReply(msg._id);
              }
              setSwipeState(null);
            }}
            onTouchCancel={() => {
              swipeGestureRef.current = null;
              setSwipeState(null);
            }}
          >
            {activeOffset !== 0 && (
              <span
                aria-hidden="true"
                className={styles.swipeReplyIndicator}
                style={{
                  [isCurrentUser ? "right" : "left"]: "6px",
                  opacity: swipeProgress,
                  transform: `translateY(-50%) scale(${0.75 + 0.25 * swipeProgress})`,
                }}
              >
                <MdOutlineReply size={16} />
              </span>
            )}
            <div
              className={`${styles.messageGroup} relative flex items-end w-fit max-w-full`}
              style={{
                transform: activeOffset
                  ? `translateX(${activeOffset}px)`
                  : undefined,
                transition:
                  activeOffset === 0
                    ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                    : "none",
              }}
            >
              {!isCurrentUser &&
                (showPartnerAvatar ? (
                  <div
                    className={`w-8 h-8 rounded-full overflow-hidden mr-2.5 relative flex-shrink-0 self-end ${styles.avatarContainer}`}
                  >
                    {sender?.profilePicture ? (
                      <Image
                        src={sender?.profilePicture}
                        alt={sender?.username || "Người dùng"}
                        fill
                        className="object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-[var(--ig-secondary-background)] flex items-center justify-center text-ig-meta text-[var(--ig-primary-text)]">
                        {(sender?.username || "?").charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-8 mr-2.5 flex-shrink-0" />
                ))}

              <div className={`min-w-0 max-w-full ${styles.action}`}>
                {showSenderName && (
                  <small className="block text-ig-meta text-[var(--ig-secondary-text)] mb-1 ml-2">
                    {sender?.username}
                  </small>
                )}
                <div
                  className={`${styles.messageActions} ${
                    isCurrentUser ? styles.currentUser : styles.otherUser
                  } ${preview ? styles.compactActions : ""} ${
                    openMenuId === msg._id ? styles.actionsPinned : ""
                  }`}
                >
                  <div className={styles.moreMenuWrap} data-message-menu>
                    <button
                      type="button"
                      className={`${styles.messageActionBtn} ${styles.emojiBtn}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId((prev) =>
                          prev === msg._id ? null : msg._id,
                        );
                      }}
                      title="Xem thêm"
                      aria-label="Xem thêm"
                      aria-expanded={openMenuId === msg._id}
                    >
                      <IoMdMore size={preview ? 16 : 20} />
                    </button>

                    {openMenuId === msg._id && (
                      <div
                        role="menu"
                        className={`${styles.morePopover} ${
                          isCurrentUser
                            ? styles.morePopoverRight
                            : styles.morePopoverLeft
                        } ${index < 2 ? styles.morePopoverBelow : ""}`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isCurrentUser &&
                          !msg.isRecalled &&
                          onRecallMessage && (
                            <button
                              type="button"
                              role="menuitem"
                              className={`${styles.moreMenuItem} ${styles.moreMenuDanger}`}
                              onClick={() => {
                                setOpenMenuId(null);
                                void onRecallMessage(msg._id);
                              }}
                            >
                              <RotateCcw size={15} />
                              <span>Thu hồi</span>
                            </button>
                          )}
                        {onDeleteMessageForMe && (
                          <button
                            type="button"
                            role="menuitem"
                            className={styles.moreMenuItem}
                            onClick={() => {
                              setOpenMenuId(null);
                              void onDeleteMessageForMe(msg._id);
                            }}
                          >
                            <Trash2 size={15} />
                            <span>Xóa ở phía bạn</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!msg.isRecalled && (
                    <button
                      type="button"
                      className={`${styles.messageActionBtn} ${styles.replyBtn}`}
                      onClick={() => onReply(msg._id)}
                      title="Trả lời tin nhắn"
                      aria-label="Trả lời tin nhắn này"
                    >
                      <MdOutlineReply size={preview ? 16 : 20} />
                    </button>
                  )}

                  {!msg.isRecalled && (
                    <button
                      type="button"
                      className={`${styles.messageActionBtn} ${styles.emojiBtn}`}
                      onClick={() => handleEmojiReaction(msg._id)}
                      title="Thêm emoji"
                      aria-label="Thêm emoji reaction"
                    >
                      <HiOutlineFaceSmile size={preview ? 16 : 20} />
                    </button>
                  )}
                </div>

                <div
                  className={`flex flex-col ${
                    isCurrentUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`flex flex-col ${styles.alo} ${
                      isCurrentUser ? "items-end" : "items-start"
                    } max-w-full gap-1`}
                  >
                    {msg.replyTo && (
                      <div
                        className="w-full flex flex-col mb-1"
                        style={{ marginTop: "20px" }}
                      >
                        <ReplyMessageDisplayText
                          replyTo={msg.replyTo}
                          availableUsers={senders}
                          messages={replyMessages}
                          userId={userId}
                          currentMessageSenderId={msgSenderId}
                        />
                        <div
                          className={`${styles.alo} cursor-pointer transition-opacity max-w-full`}
                          style={{
                            marginBottom: "-20px",
                            borderRadius: "18px",
                          }}
                          onClick={() => {
                            const repliedMsgId =
                              typeof msg.replyTo === "string"
                                ? msg.replyTo
                                : msg.replyTo &&
                                    typeof msg.replyTo === "object" &&
                                    "_id" in msg.replyTo
                                  ? (msg.replyTo as { _id: string })._id
                                  : undefined;
                            if (repliedMsgId) handleReplyClick(repliedMsgId);
                          }}
                        >
                          <ReplyMessageBubble
                            replyTo={msg.replyTo}
                            messages={replyMessages}
                            userId={userId}
                            sender={msgSenderId}
                            receiver={msgReceiverId}
                          />
                        </div>
                      </div>
                    )}

                    <div
                      className={`flex flex-col gap-1.5 ${
                        isCurrentUser ? "items-end" : "items-start"
                      }`}
                    >
                      {!msg.isRecalled && msg.storyReply && (
                        <p
                          className={`text-ig-meta text-[var(--ig-secondary-text)] font-medium px-1 ${
                            isCurrentUser ? "text-right" : "text-left"
                          }`}
                        >
                          {isCurrentUser
                            ? msg.storyReply.reaction
                              ? "Bạn đã bày tỏ cảm xúc về tin"
                              : "Bạn đã trả lời tin"
                            : msg.storyReply.reaction
                              ? `${sender?.fullName?.trim() || sender?.username || "Người dùng"} đã thả tim tin của bạn`
                              : `${sender?.fullName?.trim() || sender?.username || "Người dùng"} đã trả lời tin`}
                        </p>
                      )}
                      {!msg.isRecalled && msg.mediaUrl && (
                        <div
                          title={tooltipTime}
                          className="overflow-hidden w-fit relative group"
                          style={{
                            backgroundColor: "transparent",
                            zIndex: 1,
                            borderRadius: msg.message
                              ? isCurrentUser
                                ? "16px 16px 5px 16px"
                                : "16px 16px 16px 5px"
                              : "16px",
                          }}
                        >
                          {msg.mediaType === "file" ? (
                            <a href={msg.pendingUpload ? undefined : msg.mediaUrl} download={msg.fileName} target="_blank" rel="noopener noreferrer"
                              className={`block max-w-[240px] break-all px-3 py-2 underline ${msg.pendingUpload ? "opacity-50" : ""}`}>
                              📎 {msg.fileName || "Tệp đính kèm"}
                            </a>
                          ) : msg.mediaType === "audio" ? (
                            <div className="relative overflow-hidden rounded-full">
                              <audio src={msg.mediaUrl} controls preload="metadata" aria-label="Tin nhắn thoại"
                                className={`max-w-full ${msg.pendingUpload ? 'opacity-50 blur-sm' : ''}`} />
                              {msg.pendingUpload && <span className="absolute inset-0 ig-skeleton-vertical" role="status" aria-label="Đang gửi tin nhắn thoại" />}
                            </div>
                          ) : msg.mediaType === "image" ? (
                            <>
                              <div
                                className="absolute inset-0 pointer-events-none rounded-[inherit] opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                                style={{ background: "rgba(0,0,0,0.08)" }}
                              />
                              <div
                                className="transition-transform duration-200 group-hover:scale-[1.03]"
                                style={
                                  mediaBox
                                    ? {
                                        width: mediaBox.width,
                                        height: mediaBox.height,
                                      }
                                    : undefined
                                }
                              >
                                <Image
                                  src={msg.mediaUrl}
                                  alt="Shared image"
                                  width={mediaBox?.width || 200}
                                  height={mediaBox?.height || 150}
                                  unoptimized={msg.mediaUrl.startsWith("blob:")}
                                  className={`object-cover ${msg.pendingUpload ? "cursor-default" : "cursor-pointer"}`}
                                  style={{
                                    ...(mediaBox
                                      ? {
                                          width: mediaBox.width,
                                          height: mediaBox.height,
                                        }
                                      : {
                                          maxHeight: "210px",
                                          minHeight: "80px",
                                          maxWidth: "200px",
                                          width: "auto",
                                          height: "auto",
                                        }),
                                    display: "block",
                                    borderRadius: "inherit",
                                    background: "transparent",
                                    filter: msg.pendingUpload
                                      ? "blur(6px) brightness(0.56)"
                                      : "none",
                                    transition: "filter 180ms ease",
                                  }}
                                  loading={msg.pendingUpload ? "eager" : "lazy"}
                                  onClick={() => {
                                    if (msg.pendingUpload) return;
                                    setPreviewMedia({
                                      src: msg.mediaUrl || "",
                                      type: "image",
                                    });
                                  }}
                                />
                              </div>
                              {msg.pendingUpload && (
                                <div
                                  aria-label="Đang tải ảnh lên"
                                  className="absolute inset-0 pointer-events-none ig-skeleton-vertical rounded-[inherit] z-[3]"
                                />
                              )}
                            </>
                          ) : msg.mediaType === "video" ? (
                            <div
                              className="relative rounded-[inherit] overflow-hidden"
                              style={
                                mediaBox
                                  ? {
                                      width: mediaBox.width,
                                      height: mediaBox.height,
                                    }
                                  : undefined
                              }
                            >
                              <VideoPlayer
                                src={msg.mediaUrl}
                                posterUrl={
                                  msg.posterUrl ||
                                  getVideoPosterUrl(msg.mediaUrl, msg.posterUrl) ||
                                  undefined
                                }
                                compact
                                showProgressBar={false}
                                showVolumeSlider={false}
                                autoPlay={false}
                                containerStyle={
                                  mediaBox
                                    ? {
                                        width: mediaBox.width,
                                        height: mediaBox.height,
                                        maxWidth: mediaBox.width,
                                        maxHeight: mediaBox.height,
                                      }
                                    : undefined
                                }
                                style={{
                                  ...(mediaBox
                                    ? { width: "100%", height: "100%" }
                                    : {}),
                                  filter: msg.pendingUpload
                                    ? "blur(6px) brightness(0.56)"
                                    : "none",
                                  transition: "filter 180ms ease",
                                }}
                                onExpand={
                                  msg.pendingUpload
                                    ? undefined
                                    : (currentTime) => {
                                        setPreviewMedia({
                                          src: msg.mediaUrl || "",
                                          type: "video",
                                          initialTime: currentTime,
                                        });
                                      }
                                }
                              />
                              {msg.pendingUpload && (
                                <div
                                  aria-label="Đang tải video lên"
                                  className="absolute inset-0 pointer-events-none ig-skeleton-vertical rounded-[inherit] z-[6]"
                                />
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}

                      {failed && <span role="button" tabIndex={0} className="cursor-pointer text-ig-meta text-red-500"
                        onClick={() => void enqueue(failed).catch(() => undefined)}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.currentTarget.click(); }}>
                        {failed.error} Chạm để thử lại.
                      </span>}
                      {msg.isRecalled ? (
                        <div
                          title={tooltipTime}
                          className={styles.recalledBubble}
                        >
                          Tin nhắn đã được thu hồi
                        </div>
                      ) : (
                        msg.message && (
                          <>
                            <div
                              title={tooltipTime}
                              className={`message-bubble ${
                                isCurrentUser
                                  ? `bg-[#4a5df9] max-md:bg-[#7819eb] ${styles.outgoingBubble}`
                                  : "bg-[var(--ig-incoming-message-bubble)]"
                              } px-3 py-2 inline-block max-w-full w-fit`}
                              style={{
                                zIndex: 2,
                                marginTop: msg.mediaUrl ? "-4px" : "0",
                                borderRadius: msg.mediaUrl
                                  ? (isCurrentUser
                                      ? "var(--ig-radius-bubble) 6px var(--ig-radius-bubble) var(--ig-radius-bubble)"
                                      : "6px var(--ig-radius-bubble) var(--ig-radius-bubble) var(--ig-radius-bubble)")
                                  : "var(--ig-radius-bubble)",
                              }}
                            >
                              <p
                                className={`${styles.text} ${isCurrentUser ? "text-white" : "text-[var(--ig-primary-text)]"} text-ig-body leading-ig-body`}
                              >
                                <MentionText
                                  text={msg.message}
                                  tone={isCurrentUser ? "onAccent" : "default"}
                                  underlineUrls
                                />
                              </p>
                            </div>
                            {firstLinkUrl && (
                              <MessageLinkPreview
                                url={firstLinkUrl}
                                isOwn={isCurrentUser}
                                compact={preview}
                              />
                            )}
                          </>
                        )
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })}
      {previewMedia && (
        <ImageVideoPreview
          src={previewMedia.src}
          type={previewMedia.type}
          initialTime={previewMedia.initialTime}
          onClose={() => setPreviewMedia(null)}
        />
      )}
    </>
  );
}
