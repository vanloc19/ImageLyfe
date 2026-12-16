"use client";

import { useEffect, useState, useRef } from "react";
import { usePathname } from "next/navigation";
import { DirectIcon as Send } from '@/components/common/ReferenceIcons';
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchAvailableUsers } from "@/store/messengerSlice";
import { useUser } from "@/hooks/useUser";
import MessengerModal from "./MessengerModal";
import Image from "next/image";
import styles from "./MessengerPreview.module.scss";

export default function MessengerPreview() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const { user } = useUser();
  const isAuthenticated = Boolean(user?._id);
  const hidden =
    !isAuthenticated ||
    pathname?.startsWith('/messages') ||
    pathname?.startsWith('/call') ||
    pathname?.startsWith('/setting') ||
    pathname === '/post' ||
    pathname?.startsWith('/post/');
  const dispatch = useAppDispatch();
  const availableUsers = useAppSelector(state => state.messenger.availableUsers);
  useEffect(() => {
    if (!hidden && isAuthenticated && availableUsers.length === 0) {
      dispatch(fetchAvailableUsers());
    }
  }, [dispatch, availableUsers.length, hidden, isAuthenticated]);
  const top3Users = availableUsers.filter(u => !u.isSelf).slice(0, 3);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isModalOpen && !hidden) launcher.current?.focus({ preventScroll: true });
    wasOpen.current = isModalOpen;
  }, [isModalOpen, hidden]);
  if (hidden) return null;
  return <>
    <button ref={launcher} type="button" aria-label="Mở tin nhắn" aria-expanded={isModalOpen}
      onClick={() => setIsModalOpen(true)}
      className={`${styles.messengerPreview} ${isModalOpen ? styles.floatingBtnHidden : ''}`}>
      <Send width={24} height={24} aria-hidden="true" /><span>Tin nhắn</span>
      <span className={styles.avatars} aria-hidden="true">
        {top3Users.map(user => <span key={user._id}>
          {user.profilePicture ? <Image src={user.profilePicture} alt="" width={30} height={30} /> : (user.fullName?.trim() || user.username).charAt(0)}
        </span>)}
      </span>
    </button>
    <MessengerModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
  </>;
}
