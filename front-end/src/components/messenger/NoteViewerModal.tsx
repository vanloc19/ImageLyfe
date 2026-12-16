"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { X, UserRound } from "lucide-react";
import { deleteOwnNote, type NoteItem } from "@/services/NoteService";
import { sendMessage as sendMessageApi } from "@/services/MessengerService";
import { formatMessageTime } from "./messageTime";
import styles from "./Notes.module.scss";

const AUDIENCE_LABEL: Record<string, string> = {
  mutual: "Người theo dõi mà bạn theo dõi lại",
  close_friends: "Bạn thân",
  everyone: "Mọi người",
};

interface NoteViewerModalProps {
  note: NoteItem;
  isOwn: boolean;
  currentUserId: string;
  onClose: () => void;
  onReplaceOwn?: () => void;
  onDeletedOwn?: () => void;
  onRepliedPeer?: (author: NoteItem["author"]) => void;
}

export default function NoteViewerModal({
  note,
  isOwn,
  currentUserId,
  onClose,
  onReplaceOwn,
  onDeletedOwn,
  onRepliedPeer,
}: NoteViewerModalProps) {
  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, busy]);

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteOwnNote();
      onDeletedOwn?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa ghi chú");
    } finally {
      setBusy(false);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed || busy || !currentUserId) return;
    setBusy(true);
    setError("");
    try {
      const payloadText = `Đã trả lời ghi chú "${note.content}": ${trimmed}`;
      await sendMessageApi(note.author._id, payloadText);
      setReplyText("");
      setSent(true);
      onRepliedPeer?.(note.author);
      setTimeout(onClose, 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể gửi phản hồi");
    } finally {
      setBusy(false);
    }
  };

  const displayName = note.author.fullName?.trim() || note.author.username;

  return (
    <div
      className={styles.noteModalOverlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isOwn ? "Ghi chú của bạn" : `Ghi chú của ${displayName}`}
        className={styles.noteModalCard}
      >
        <header className={styles.noteModalHeader}>
          <h3>{isOwn ? "Ghi chú của bạn" : `Ghi chú của ${displayName}`}</h3>
          <button
            type="button"
            className={styles.closeIconBtn}
            onClick={onClose}
            disabled={busy}
            aria-label="Đóng"
          >
            <X size={20} />
          </button>
        </header>

        <div className={styles.noteModalBody}>
          <div className={styles.viewerBubble}>{note.content}</div>
          <div className={styles.viewerAvatar}>
            {note.author.profilePicture ? (
              <Image
                src={note.author.profilePicture}
                alt={displayName}
                fill
                sizes="96px"
                className="object-cover"
              />
            ) : (
              <UserRound size={42} aria-hidden="true" />
            )}
          </div>
          <p className={styles.viewerAuthor}>{displayName}</p>
          <p className={styles.viewerMeta}>
            {formatMessageTime(note.updatedAt || note.createdAt)} ·{" "}
            {AUDIENCE_LABEL[note.audience] || AUDIENCE_LABEL.mutual}
          </p>
          {error && (
            <p role="alert" className={styles.composerError}>
              {error}
            </p>
          )}
        </div>

        {isOwn ? (
          <div className={styles.ownNoteActions}>
            <button
              type="button"
              className={styles.primaryActionBtn}
              disabled={busy}
              onClick={() => {
                onClose();
                onReplaceOwn?.();
              }}
            >
              Để lại ghi chú mới
            </button>
            <button
              type="button"
              className={styles.dangerActionBtn}
              disabled={busy}
              onClick={() => {
                void handleDelete();
              }}
            >
              {busy ? "Đang xóa..." : "Xóa ghi chú"}
            </button>
          </div>
        ) : (
          <form className={styles.replyForm} onSubmit={handleReplySubmit}>
            <input
              type="text"
              placeholder={
                sent ? "Đã gửi phản hồi!" : `Trả lời ${displayName}...`
              }
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              disabled={busy || sent}
              autoFocus
            />
            <button type="submit" disabled={!replyText.trim() || busy || sent}>
              {sent ? "Đã gửi" : "Gửi"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
