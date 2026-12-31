"use client";

// Renders the real Messages / Profile UI inside the swipe preview before the first visit.
import { useEffect, useState } from "react";
import ConversationList from "@/components/messenger/ConversationList";
import messenger from "@/components/messenger/MessengerWorkspace.module.scss";
import ProfileView from "@/components/profile/ProfileView";
import { getNotes, type NoteItem } from "@/services/NoteService";
import { useGroupStore } from "@/store/groups";
import { useAppSelector } from "@/store/hooks";
import { useInboxStore } from "@/store/inbox";
import { getSessionUserId, getSessionUsername } from "@/utils/authSession";
import { readProfileFromCache } from "@/utils/profilePrefetch";

export const TAB_PREVIEW_EVENT = "ig:tab-preview";
const noop = () => {};

function MessagesPreview() {
  const ready = useInboxStore((s) => s.ready);
  const groups = useGroupStore((s) => s.groups);
  const availableUsers = useAppSelector((s) => s.messenger.availableUsers);
  const [notes, setNotes] = useState<{ ownNote: NoteItem | null; notes: NoteItem[] } | null>(null);
  useEffect(() => {
    let active = true;
    void getNotes()
      .then((res) => active && setNotes(res))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!ready) return null;
  return (
    <div className={`flex h-screen bg-[var(--ig-primary-background)] text-[var(--ig-primary-text)] ${messenger.container}`}>
      <ConversationList
        availableUsers={availableUsers}
        userId={getSessionUserId() || ""}
        selectedUser={null}
        setSelectedUser={noop}
        setShowMainChat={noop}
        groups={groups}
        ownNote={notes?.ownNote ?? null}
        peerNotes={notes?.notes ?? []}
      />
    </div>
  );
}

function ProfilePreview() {
  const username = getSessionUsername();
  const user = username ? readProfileFromCache(username)?.data : null;
  // A partial cached user would crash ProfileView outside any route error boundary.
  return typeof user?.profilePicture === "string" ? <ProfileView user={user} /> : null;
}

export default function TabLivePreview({ className }: { className: string }) {
  const [tab, setTab] = useState<number | null>(null);
  useEffect(() => {
    const onPreview = (e: Event) => setTab((e as CustomEvent<number | null>).detail);
    window.addEventListener(TAB_PREVIEW_EVENT, onPreview);
    return () => window.removeEventListener(TAB_PREVIEW_EVENT, onPreview);
  }, []);
  return (
    <div className={className} inert>
      {tab === 2 ? <MessagesPreview /> : tab === 4 ? <ProfilePreview /> : null}
    </div>
  );
}
