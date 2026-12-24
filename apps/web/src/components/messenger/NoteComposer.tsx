"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { X, Smile, Users, ChevronDown, Check, UserRound } from "lucide-react";
import { upsertNote, type NoteAudience, type NoteItem } from "@/services/NoteService";
import styles from "./Notes.module.scss";

const QUICK_EMOJIS = [
  "😊", "😂", "❤️", "🔥", "✨", "🎵", "☕", "🌙",
  "😴", "😎", "🥳", "😭", "🫶", "💻", "🎮", "🍜",
];

const AUDIENCE_OPTIONS: { value: NoteAudience; label: string }[] = [
  { value: "mutual", label: "người theo dõi mà bạn theo dõi lại" },
  { value: "close_friends", label: "Bạn thân" },
  { value: "everyone", label: "mọi người" },
];

interface NoteComposerProps {
  currentUser?: {
    username?: string;
    fullName?: string;
    profilePicture?: string;
  } | null;
  initialNote?: NoteItem | null;
  onClose: () => void;
  onSaved: (note: NoteItem) => void;
}

export default function NoteComposer({
  currentUser,
  initialNote,
  onClose,
  onSaved,
}: NoteComposerProps) {
  const [content, setContent] = useState(initialNote?.content || "");
  const [audience, setAudience] = useState<NoteAudience>(
    initialNote?.audience || "mutual"
  );
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAudienceMenu, setShowAudienceMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const charCount = [...content].length;
  const trimmed = content.trim();
  const canShare = trimmed.length > 0 && charCount <= 60 && !saving;

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [content]);

  const handleShare = async () => {
    if (!canShare) return;
    setSaving(true);
    setError("");
    try {
      const { note } = await upsertNote(trimmed, audience);
      onSaved(note);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể chia sẻ ghi chú");
    } finally {
      setSaving(false);
    }
  };

  const insertEmoji = (emoji: string) => {
    const next = `${content}${emoji}`;
    if ([...next].length <= 60) {
      setContent(next);
      textareaRef.current?.focus();
    }
  };

  const activeAudienceLabel =
    AUDIENCE_OPTIONS.find((opt) => opt.value === audience)?.label ||
    AUDIENCE_OPTIONS[0].label;

  return (
    <section
      className={styles.composerPane}
      aria-label="Ghi chú mới"
      onClick={() => {
        if (showEmoji) setShowEmoji(false);
        if (showAudienceMenu) setShowAudienceMenu(false);
      }}
    >
      <header className={styles.composerHeader}>
        <button
          type="button"
          className={styles.closeIconBtn}
          onClick={onClose}
          disabled={saving}
          aria-label="Đóng ghi chú mới"
        >
          <X size={24} />
        </button>
        <h2>Ghi chú mới</h2>
        <button
          type="button"
          className={styles.shareBtn}
          disabled={!canShare}
          onClick={() => {
            void handleShare();
          }}
        >
          {saving ? "Đang chia sẻ..." : "Chia sẻ"}
        </button>
      </header>

      <div className={styles.composerStage}>
        <div className={styles.bigBubbleWrap}>
          <div className={styles.bigBubble}>
            <textarea
              ref={textareaRef}
              rows={1}
              value={content}
              placeholder="Có gì mới..."
              aria-label="Nội dung ghi chú"
              onChange={(e) => {
                const val = e.target.value;
                if ([...val].length <= 60) setContent(val);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleShare();
                }
              }}
            />
          </div>

          <div className={styles.bigAvatar}>
            {currentUser?.profilePicture ? (
              <Image
                src={currentUser.profilePicture}
                alt={currentUser.username || "Ảnh đại diện"}
                fill
                sizes="152px"
                className="object-cover"
              />
            ) : (
              <UserRound size={64} aria-hidden="true" />
            )}
          </div>
        </div>

        {charCount > 0 && (
          <span
            className={`${styles.charCounter} ${
              charCount >= 55 ? styles.charCounterWarn : ""
            }`}
          >
            {charCount}/60
          </span>
        )}

        <div
          className={styles.emojiWrap}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={styles.emojiTrigger}
            aria-label="Chọn biểu tượng cảm xúc"
            onClick={() => {
              setShowAudienceMenu(false);
              setShowEmoji((prev) => !prev);
            }}
          >
            <Smile size={22} />
          </button>

          {showEmoji && (
            <div className={styles.emojiPopover} role="listbox" aria-label="Biểu tượng cảm xúc">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertEmoji(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          className={styles.audienceWrap}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={styles.audienceTrigger}
            onClick={() => {
              setShowEmoji(false);
              setShowAudienceMenu((prev) => !prev);
            }}
          >
            <Users size={16} aria-hidden="true" />
            <span>
              Được chia sẻ với <strong>{activeAudienceLabel}</strong>
            </span>
            <ChevronDown size={15} aria-hidden="true" />
          </button>

          {showAudienceMenu && (
            <div className={styles.audienceMenu} role="menu">
              {AUDIENCE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={audience === opt.value}
                  onClick={() => {
                    setAudience(opt.value);
                    setShowAudienceMenu(false);
                  }}
                >
                  <span>{opt.label.charAt(0).toUpperCase() + opt.label.slice(1)}</span>
                  {audience === opt.value && <Check size={16} />}
                </button>
              ))}
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className={styles.composerError}>
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
