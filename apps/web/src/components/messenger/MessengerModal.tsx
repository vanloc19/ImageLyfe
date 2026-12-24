"use client";

import { useEffect, useRef, useState } from "react";
import Link from 'next/link';
import MessengerComponent from "./MessengerWorkspace";
import styles from "./MessengerPreview.module.scss";

type MessengerModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

export default function MessengerModal({
  isOpen,
  onClose,
}: MessengerModalProps) {
  const ringtoneRef = useRef<HTMLAudioElement | null>(null);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    if (isOpen) {
      setShouldRender(true);
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
    } else {
      setIsVisible(false);
      timer = setTimeout(() => {
        setShouldRender(false);
      }, 240);
    }

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (timer) clearTimeout(timer);
    };
  }, [isOpen]);

  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isVisible) closeRef.current?.focus();
  }, [isVisible]);

  const [selection, setSelection] = useState('');
  const fullPage = `/messages${selection}`;

  if (!shouldRender) return null;

  return (
    <div
      role="dialog" aria-label="Tin nhắn thu nhỏ"
      onKeyDown={event => { if (event.key === 'Escape' && !(event.target as HTMLElement).closest('[aria-modal="true"]')) { event.stopPropagation(); onClose(); } }}
      className={`${styles.modalWrapper} ${
        isVisible ? styles.modalOpen : styles.modalEnteringOrClosed
      }`}
    >
      <header className={`${styles.toolbar} ${selection ? styles.chatToolbar : ''}`}>
        {!selection && <h2>Tin nhắn</h2>}
        <Link href={fullPage} aria-label="Mở trang tin nhắn" onClick={onClose}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M14 3h7v7M10 21H3v-7"/></svg></Link>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Đóng Messenger"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 4 16 16M20 4 4 20"/></svg></button>
      </header>
      <div className="flex-1 min-h-0 overflow-hidden relative w-full h-full">
        <MessengerComponent
          isModal={true}
          preview={true}
          ringtoneRef={ringtoneRef}
          onSelectionChange={setSelection}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
