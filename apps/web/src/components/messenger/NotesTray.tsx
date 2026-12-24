"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import IgSlideArrow from "@/components/common/IgSlideArrow";
import Image from "next/image";
import { UserRound } from "lucide-react";
import type { NoteItem } from "@/services/NoteService";
import styles from "./Notes.module.scss";

interface NotesTrayProps {
  currentUser?: {
    username?: string;
    fullName?: string;
    profilePicture?: string;
  } | null;
  ownNote: NoteItem | null;
  notes: NoteItem[];
  onClickOwnNote: () => void;
  onClickPeerNote: (note: NoteItem) => void;
}

export default function NotesTray({
  currentUser,
  ownNote,
  notes,
  onClickOwnNote,
  onClickPeerNote,
}: NotesTrayProps) {
  const trayRef = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ prev: false, next: false });
  const updateEdges = useCallback(() => {
    const tray = trayRef.current;
    if (tray) setEdges({ prev: tray.scrollLeft > 1, next: tray.scrollLeft + tray.clientWidth < tray.scrollWidth - 1 });
  }, []);
  useEffect(() => {
    const tray = trayRef.current;
    if (!tray) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(tray);
    updateEdges();
    return () => observer.disconnect();
  }, [notes.length, updateEdges]);
  const slide = (direction: number) => {
    const tray = trayRef.current;
    tray?.scrollBy({ left: direction * tray.clientWidth * 0.8, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  return (
    <div className={styles.notesTrayWrap}>
    <section ref={trayRef} onScroll={updateEdges} className={styles.notesTray} aria-label="Ghi chú">
      {/* Own note slot */}
      <button
        type="button"
        className={styles.noteCard}
        onClick={onClickOwnNote}
        aria-label={ownNote ? "Xem ghi chú của bạn" : "Tạo ghi chú mới"}
      >
        <span
          className={`${styles.trayBubble} ${
            ownNote ? "" : styles.trayBubblePlaceholder
          }`}
        >
          <span>{ownNote ? ownNote.content : "Thử thêm sự thật thú vị..."}</span>
        </span>
        <span className={styles.trayAvatar}>
          {currentUser?.profilePicture ? (
            <Image
              src={currentUser.profilePicture}
              alt="Ảnh đại diện của bạn"
              fill
              sizes="64px"
              className="object-cover"
            />
          ) : (
            <UserRound size={34} aria-hidden="true" />
          )}
        </span>
        <span className={styles.trayLabel}>Ghi chú của bạn</span>
      </button>

      {/* Active notes from peers */}
      {notes.map((note) => {
        const displayName =
          note.author.fullName?.trim() || note.author.username;
        return (
          <button
            key={note._id}
            type="button"
            className={styles.noteCard}
            onClick={() => onClickPeerNote(note)}
            aria-label={`Ghi chú của ${displayName}`}
          >
            <span className={styles.trayBubble}>
              <span>{note.content}</span>
            </span>
            <span className={styles.trayAvatar}>
              {note.author.profilePicture ? (
                <Image
                  src={note.author.profilePicture}
                  alt={displayName}
                  fill
                  sizes="64px"
                  className="object-cover"
                />
              ) : (
                <span className="text-ig-title font-semibold text-[var(--ig-primary-text)]">
                  {displayName.charAt(0).toUpperCase()}
                </span>
              )}
            </span>
            <span className={styles.trayLabel}>{displayName}</span>
          </button>
        );
      })}
    </section>
    <IgSlideArrow direction="prev" ariaLabel="Ghi chú trước" className={styles.notesPrev} disabled={!edges.prev} onClick={() => slide(-1)} />
    <IgSlideArrow direction="next" ariaLabel="Ghi chú tiếp theo" className={styles.notesNext} disabled={!edges.next} onClick={() => slide(1)} />
    </div>
  );
}
