"use client";

import { useEffect, useState, useRef } from "react";
import styles from "./MessengerWorkspace.module.scss";
import { socketService } from "@/libs/SocketClient";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  fetchAvailableUsers,
  fetchMessages,
  setSelectedUser,
  markConversationEmpty,
  setMessage,
  addMessage,
  removeDirectMessageLocal,
  setShowMainChat,
  clearActiveConversation,
} from "@/store/messengerSlice";
import {
  compressImageIfNeeded,
  fileToDataUrl,
  getMediaDimensions,
  preloadImageUrl,
} from "@/utils/compressMedia";
import { enqueue, legacy } from '@/upload/engine';
import { optimizeVideoForUpload } from "@/utils/videoOptimize";
import { useRecentChatsStore } from "@/store/recentChatsStore";
import { useInboxStore } from "@/store/inbox";
import { getSessionUserId } from "@/utils/authSession";
import type { User } from "@/types/User";

import SiderBar from "./ConversationList";
import MainChat from "./MainChat";
import GroupConversation, { type GroupDraft } from "./GroupConversation";
import GroupPicker from "./GroupPicker";
import NoteComposer from "./NoteComposer";
import NoteViewerModal from "./NoteViewerModal";
import { createGroup } from "@/services/GroupService";
import { getNotes, type NoteItem } from "@/services/NoteService";
import { useGroupStore, updateGroup } from '@/store/groups';
import { useUser } from "@/hooks/useUser";

interface MessengerComponentProps {
  ringtoneRef: React.RefObject<HTMLAudioElement | null>;
  isModal?: boolean;
  preview?: boolean;
  onClose?: () => void;
  onSelectionChange?: (query: string) => void;
  initialUserId?: string | null;
  initialGroupId?: string | null;
}

function getId(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (
    typeof val === "object" &&
    val !== null &&
    "_id" in val &&
    typeof (val as { _id: unknown })._id === "string"
  ) {
    return (val as { _id: string })._id;
  }
  return "";
}

export default function MessengerComponent({
  ringtoneRef,
  isModal = false,
  preview = false,
  onClose,
  onSelectionChange,
  initialUserId = null,
  initialGroupId = null,
}: MessengerComponentProps) {
  const dispatch = useAppDispatch();
  const { user: currentUser } = useUser();
  const {
    availableUsers,
    selectedUser,
    messages,
    message,
    loading,
    loadingMore,
    hasMore,
    showMainChat,
    conversations,
  } = useAppSelector((state) => state.messenger);
  const updateRecentChat = useRecentChatsStore((s) => s.updateRecentChat);
  const recentChats = useRecentChatsStore((s) => s.recentChats);
  const inboxReady = useInboxStore((s) => s.ready);
  const inboxHasMore = useInboxStore((s) => s.hasMore);
  const inboxError = useInboxStore((s) => s.error);
  const inboxRecipients = useInboxStore((s) => s.recipients);

  const isKnownEmptyConversation = (targetId: string) =>
    inboxRecipients.some((r) => r._id === targetId) ||
    (inboxReady &&
      !inboxHasMore &&
      !inboxError &&
      !recentChats.some((c) => c.user?._id === targetId));

  const [userId, setUserId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [lastFetchReplace, setLastFetchReplace] = useState(false);
  const groups = useGroupStore(state => state.groups);
  const groupError = useGroupStore(state => state.error);
  const groupDrafts = useRef<Record<string, GroupDraft>>({});
  const [groupPicker, setGroupPicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<'new' | 'group'>('new');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(() =>
    !isModal && !preview ? initialGroupId || null : null
  );
  const [pendingUrlUserId, setPendingUrlUserId] = useState<string | null>(() =>
    !isModal && !preview && !initialGroupId ? initialUserId || null : null
  );
  const [availableUsersReady, setAvailableUsersReady] = useState<boolean>(
    () => availableUsers.length > 0
  );
  const [ownNote, setOwnNote] = useState<NoteItem | null>(null);
  const [peerNotes, setPeerNotes] = useState<NoteItem[]>([]);
  const [isComposingNote, setIsComposingNote] = useState(false);
  const [viewingNote, setViewingNote] = useState<{ note: NoteItem; isOwn: boolean } | null>(null);

  // Load active 24h Notes and subscribe to realtime note updates
  useEffect(() => {
    if (isModal || preview) return;
    let active = true;
    void getNotes()
      .then((res) => {
        if (!active) return;
        setOwnNote(res.ownNote || null);
        setPeerNotes(Array.isArray(res.notes) ? res.notes : []);
      })
      .catch(() => {});

    let socket: ReturnType<typeof socketService.getSocket> | null = null;
    try {
      socket = socketService.getSocket();
    } catch {
      socket = null;
    }

    const handleNoteUpdated = (payload: { note?: NoteItem }) => {
      const updated = payload?.note;
      if (!updated?.author?._id) return;
      const myId = getSessionUserId() || "";
      if (updated.author._id === myId) {
        setOwnNote(updated);
      } else {
        setPeerNotes((prev) => [
          updated,
          ...prev.filter((n) => n.author._id !== updated.author._id),
        ]);
      }
    };

    const handleNoteDeleted = (payload: { authorId?: string }) => {
      const authorId = payload?.authorId;
      if (!authorId) return;
      const myId = getSessionUserId() || "";
      if (authorId === myId) {
        setOwnNote(null);
      } else {
        setPeerNotes((prev) => prev.filter((n) => n.author._id !== authorId));
      }
    };

    socket?.on("note:updated", handleNoteUpdated);
    socket?.on("note:deleted", handleNoteDeleted);

    return () => {
      active = false;
      socket?.off("note:updated", handleNoteUpdated);
      socket?.off("note:deleted", handleNoteDeleted);
    };
  }, [isModal, preview]);

  const handleClickOwnNote = () => {
    if (ownNote) {
      setViewingNote({ note: ownNote, isOwn: true });
    } else {
      setIsComposingNote(true);
    }
  };

  const handleClickPeerNote = (note: NoteItem) => {
    setViewingNote({ note, isOwn: false });
  };
  useEffect(() => {
    if (isModal || preview) return;
    const readUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const urlGroupId = params.get("groupId");
      const urlUserId = params.get("id");
      if (urlGroupId) {
        setSelectedGroupId(urlGroupId);
        setPendingUrlUserId(null);
      } else if (urlUserId) {
        setSelectedGroupId(null);
        setPendingUrlUserId(urlUserId);
      } else {
        setSelectedGroupId(null);
        setPendingUrlUserId(null);
        dispatch(setShowMainChat(false));
      }
    };
    readUrl();
    window.addEventListener("popstate", readUrl);
    return () => {
      window.removeEventListener("popstate", readUrl);
    };
  }, [isModal, preview, dispatch]);
  const selectGroup = (id: string | null) => {
    setSelectedGroupId(id);
    if (id) setPendingUrlUserId(null);
    if (isModal || preview) return;
    const url = new URL(window.location.href);
    if (id) { url.searchParams.set('groupId', id); url.searchParams.delete('id'); }
    else url.searchParams.delete('groupId');
    window.history.replaceState(null, '', url.pathname + url.search);
  };

  const handleSetShowMainChat = (show: boolean) => {
    dispatch(setShowMainChat(show));
    if (!show && !isModal && !preview) {
      setPendingUrlUserId(null);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (url.searchParams.has("id")) {
          url.searchParams.delete("id");
          window.history.replaceState(null, "", url.pathname + url.search);
        }
      }
    }
  };

  const groupProps = {
    groups,
    selectedGroupId,
    onSelectGroup: (id: string) => {
      setIsComposingNote(false);
      selectGroup(id);
    },
    onCreateGroup: () => {
      setPickerMode('group');
      setGroupPicker(true);
    },
    onNewMessage: () => {
      setPickerMode('new');
      setGroupPicker(true);
    },
    groupError,
    ownNote,
    peerNotes,
    onClickOwnNote: handleClickOwnNote,
    onClickPeerNote: handleClickPeerNote,
  };
  const picker = groupPicker ? (
    <GroupPicker
      preview={isModal || preview}
      create
      mode={pickerMode}
      title={pickerMode === 'group' ? 'Tạo nhóm' : 'Tin nhắn mới'}
      users={availableUsers}
      excluded={[userId]}
      onClose={() => setGroupPicker(false)}
      onSelectSingleUser={(targetUser) => {
        setIsComposingNote(false);
        setPendingUrlUserId(null);
        selectGroup(null);
        if (isKnownEmptyConversation(targetUser._id)) {
          dispatch(markConversationEmpty(targetUser._id));
        }
        dispatch(
          setSelectedUser({
            ...targetUser,
            id: targetUser._id,
            fullName: targetUser.fullName || targetUser.username,
            profilePicture: targetUser.profilePicture || '',
            checkMark: false,
            email: '',
            phoneNumber: 0,
            bio: '',
            followers: [],
            following: [],
            isPrivate: false,
            authType: 'local',
            createdAt: '',
            updatedAt: '',
          })
        );
        if (!isModal && !preview && typeof window !== "undefined") {
          window.history.replaceState(null, "", `/messages?id=${encodeURIComponent(targetUser._id)}`);
        }
        if (isModal || preview) setShowMainChatModal(true);
        else dispatch(setShowMainChat(true));
      }}
      onSubmit={async (ids, name) => {
        const owner = getSessionUserId();
        const { group } = await createGroup(name, ids);
        if (getSessionUserId() !== owner) return;
        updateGroup(group);
        setIsComposingNote(false);
        selectGroup(group._id);
      }}
    />
  ) : null;


  const selectedUserRef = useRef(selectedUser);
  useEffect(() => { selectedUserRef.current = selectedUser; }, [selectedUser]);
  const handleClose = () => { onClose?.(); };

  // Keep userId in sync with authenticated user (never stale from URL query)
  useEffect(() => {
    if (currentUser?._id) {
      setUserId(currentUser._id);
    } else if (typeof window !== "undefined") {
      const storedId = getSessionUserId();
      if (storedId) setUserId(storedId);
    }
  }, [currentUser?._id]);

  // Initial mount: load available users ONCE (no re-fetch on URL changes!)
  useEffect(() => {
    if (typeof window !== "undefined" && !currentUser?._id) {
      const storedId = getSessionUserId();
      if (storedId) {
        setUserId(storedId);
      }
    }

    if (availableUsers.length > 0) {
      setAvailableUsersReady(true);
    } else {
      dispatch(fetchAvailableUsers())
        .unwrap()
        .catch(() => {})
        .finally(() => {
          setAvailableUsersReady(true);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  // Resolve active URL ?id=<userId> from availableUsers or recentChats without flashing empty state
  useEffect(() => {
    if (!pendingUrlUserId || isModal || preview) return;
    if (selectedUserRef.current?._id === pendingUrlUserId) {
      setPendingUrlUserId(null);
      dispatch(setShowMainChat(true));
      return;
    }

    const fromAvailable = availableUsers.find((u) => u._id === pendingUrlUserId);
    if (fromAvailable) {
      dispatch(setSelectedUser(fromAvailable));
      dispatch(setShowMainChat(true));
      setPendingUrlUserId(null);
      return;
    }

    const fromRecent = recentChats.find((c) => c.user?._id === pendingUrlUserId);
    if (fromRecent?.user) {
      const u = fromRecent.user;
      const resolvedUser: User = {
        _id: u._id,
        id: u._id,
        username: u.username,
        fullName: u.fullName || u.username,
        profilePicture: u.profilePicture || "",
        checkMark: Boolean(u.checkMark),
        lastActive: u.lastActive || "",
        lastOnline: u.lastOnline || "",
        email: "",
        phoneNumber: 0,
        bio: "",
        followers: [],
        following: [],
        isPrivate: false,
        authType: "local",
        createdAt: "",
        updatedAt: "",
      };
      dispatch(setSelectedUser(resolvedUser));
      dispatch(setShowMainChat(true));
      setPendingUrlUserId(null);
      return;
    }

    if (availableUsersReady && inboxReady) {
      setPendingUrlUserId(null);
    }
  }, [
    pendingUrlUserId,
    availableUsers,
    recentChats,
    availableUsersReady,
    inboxReady,
    isModal,
    preview,
    dispatch,
  ]);

  // Fetch initial messages ONLY when selectedUser is not yet cached/loaded and not already known empty
  useEffect(() => {
    const targetId = selectedUser?._id;
    if (!targetId || !userId) return;
    if (conversations[targetId]?.loaded) return;

    const isKnownEmpty =
      inboxRecipients.some((r) => r._id === targetId) ||
      (inboxReady &&
        !inboxHasMore &&
        !inboxError &&
        !recentChats.some((c) => c.user?._id === targetId));
    if (isKnownEmpty) {
      dispatch(markConversationEmpty(targetId));
      return;
    }

    setLastFetchReplace(true);
    dispatch(
      fetchMessages({
        userId: targetId,
        before: undefined,
        replace: true,
      })
    );
  }, [
    selectedUser?._id,
    userId,
    dispatch,
    conversations,
    inboxRecipients,
    inboxReady,
    inboxHasMore,
    inboxError,
    recentChats,
  ]);

  const replyTo = useAppSelector((state) => state.messenger.replyTo);

  useEffect(() => {
    const handleUpdateMessageMedia = (data: {
      messageId: string;
      mediaUrl: string;
    }) => {
      dispatch({
        type: "messenger/updateMessageMedia",
        payload: { messageId: data.messageId, mediaUrl: data.mediaUrl },
      });
    };
    socketService.onUpdateMessageMedia(handleUpdateMessageMedia);
    return () => {
      socketService.offUpdateMessageMedia(handleUpdateMessageMedia);
    };
  }, [dispatch]);

  const handleSendMessage = async () => {
    if ((!message.trim() && !file) || !selectedUser || !userId) return;

    let replyToId: string | undefined = undefined;
    if (replyTo) {
      if (typeof replyTo === "string") {
        replyToId = replyTo;
      } else if (
        typeof replyTo === "object" &&
        replyTo !== null &&
        "_id" in replyTo
      ) {
        replyToId = (replyTo as { _id: string })._id;
      }
    }

    const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    if (file && !legacy) {
      const currentFile = file;
      setFile(null);
      setFilePreview(null);
      return submitDirect(message, currentFile);
    }
    if (file) {
      const currentFile = file;
      const mediaType: "image" | "video" = currentFile.type.startsWith("image/")
        ? "image"
        : "video";
      const textVal = message.trim();
      setFile(null);
      setFilePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (mediaType === "video") {
        // Client 720p H.264/AAC faststart before upload (composer cap 10MB).
        const optimized = await optimizeVideoForUpload(currentFile);
        const reader = new FileReader();
        reader.onload = () => {
          socketService.sendMessage({
            senderId: userId,
            receiverId: selectedUser._id,
            message: textVal,
            tempId,
            replyTo: replyToId,
            media: reader.result as string,
            mediaType,
          });
        };
        reader.readAsDataURL(optimized.file);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = reader.result as string;
        socketService.sendMessage({
          senderId: userId,
          receiverId: selectedUser._id,
          message: textVal,
          tempId,
          replyTo: replyToId,
          media: base64,
          mediaType,
        });
      };
      reader.readAsDataURL(currentFile);
    } else {
      const textVal = message.trim();
      // Optimistic instant bubble + sidebar update (0ms perceived latency)
      dispatch(
        addMessage({
          id: tempId,
          _id: tempId,
          tempId,
          senderId: userId,
          receiverId: selectedUser._id,
          content: textVal,
          message: textVal,
          replyTo: replyToId || null,
          read: false,
          isOwnMessage: true,
          createdAt: nowIso,
          updatedAt: nowIso,
          partnerId: selectedUser._id,
        })
      );

      updateRecentChat({
        user: {
          _id: selectedUser._id,
          username: selectedUser.username,
          profilePicture: selectedUser.profilePicture || "",
          checkMark: Boolean(selectedUser.checkMark),
          isOnline: false,
          lastActive: String(selectedUser.lastActive || nowIso),
          lastOnline: String(selectedUser.lastOnline || nowIso),
        },
        lastMessage: {
          _id: tempId,
          message: textVal,
          senderId: userId,
          isOwnMessage: true,
          createdAt: nowIso,
          isRead: true,
        },
      });

      socketService.sendMessage({
        senderId: userId,
        receiverId: selectedUser._id,
        message: textVal,
        tempId,
        ...(replyToId ? { replyTo: replyToId } : {}),
      });
    }

    dispatch(setMessage(""));
    dispatch({ type: "messenger/clearReplyTo" });
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleSendMessage();
    }
  };

  const directAttachments = useRef<Record<string, import('./MessageInput').AttachmentDraft>>({});
  const submitDirect = async (text: string, attachment?: File, includeReply = true) => {
    const target = selectedUser;
    if (!target || !userId) throw new Error('Chưa chọn người nhận.');
    const currentSocket = socketService.getSocket();
    if ((!attachment || legacy) && !currentSocket.connected) throw new Error('Mất kết nối. Nội dung chưa gửi được giữ lại.');

    const tempId = `composer_${crypto.randomUUID()}`;
    const resolvedReplyId = includeReply && typeof replyTo === 'string' ? replyTo : null;
    const nowIso = new Date().toISOString();
    const rawKind = attachment?.type.split('/')[0];
    const mediaType: 'image' | 'video' | 'audio' | 'file' | undefined =
      rawKind === 'image' || rawKind === 'video' || rawKind === 'audio' ? rawKind : attachment ? 'file' : undefined;
    const localUrl = attachment ? URL.createObjectURL(attachment) : undefined;
    const dims =
      attachment && localUrl ? await getMediaDimensions(attachment, localUrl) : null;

    if (getSessionUserId() !== userId) {
      if (localUrl) URL.revokeObjectURL(localUrl);
      return;
    }
    // Show instant local preview bubble with vertical skeleton shimmer; recipient receives only after upload succeeds
    dispatch(
      addMessage({
        id: tempId,
        _id: tempId,
        tempId,
        clientKey: tempId,
        senderId: userId,
        receiverId: target._id,
        content: text,
        message: text,
        replyTo: resolvedReplyId,
        mediaUrl: localUrl,
        mediaType,
        fileName: attachment?.name,
        mediaWidth: dims?.width,
        mediaHeight: dims?.height,
        pendingUpload: Boolean(attachment),
        read: target._id === userId,
        isOwnMessage: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        partnerId: target._id,
      })
    );

    if (includeReply && typeof replyTo === 'string') {
      dispatch({ type: 'messenger/clearReplyTo', payload: { partnerId: target._id, replyTo } });
    }

    let result: { ok: boolean; error?: string; message: { _id: string; createdAt: string; message: string; senderId: unknown; receiverId: unknown; mediaUrl?: string; mediaType?: 'image' | 'video' | 'audio'; replyTo?: unknown } };
    try {
      if (attachment && !legacy) {
        result = await enqueue({id:tempId,purpose:'message',files:[attachment],data:{receiverId:target._id,message:text,replyTo:resolvedReplyId}}) as typeof result;
      } else {
      let media: string | undefined;
      if (attachment) {
        const prepared = await compressImageIfNeeded(attachment);
        media = await fileToDataUrl(prepared);
      }
      result = await currentSocket.timeout(60000).emitWithAck('composer:send', {
        receiverId: target._id,
        message: text,
        tempId,
        ...(resolvedReplyId ? { replyTo: resolvedReplyId } : {}),
        ...(media && mediaType ? { media, mediaType } : {}),
      });
      }
      if (getSessionUserId() !== userId) return;
      if (!result.ok) throw new Error(result.error || 'Gửi thất bại. Nội dung được giữ lại.');
    } catch (err) {
      if (localUrl) URL.revokeObjectURL(localUrl);
      dispatch(removeDirectMessageLocal({ messageId: tempId, partnerId: target._id }));
      throw err instanceof Error ? err : new Error('Chưa nhận được xác nhận gửi. Kiểm tra hội thoại trước khi thử lại để tránh gửi trùng.');
    }

    const saved = result.message;
    if (saved.mediaType === 'image' && saved.mediaUrl && !saved.mediaUrl.startsWith('/api/media/private/')) {
      await preloadImageUrl(saved.mediaUrl);
    }
    if (localUrl) URL.revokeObjectURL(localUrl);
    const pending = directAttachments.current[target._id];
    if (pending && pending.text === text) pending.text = '';
    dispatch(addMessage({
      ...saved,
      tempId,
      clientKey: tempId,
      id: saved._id,
      senderId: getId(saved.senderId),
      receiverId: target._id,
      content: saved.message,
      mediaWidth: dims?.width,
      mediaHeight: dims?.height,
      read: target._id === userId,
      updatedAt: saved.createdAt,
      replyTo: includeReply ? replyTo : null,
      isOwnMessage: true,
      pendingUpload: false,
      partnerId: target._id,
    }));
    updateRecentChat({
      user: { ...target, isOnline: false, lastActive: String(target.lastActive || saved.createdAt), lastOnline: String(target.lastOnline || saved.createdAt) },
      lastMessage: {
        _id: saved._id,
        message: saved.message || (attachment?.type.startsWith('audio/') ? 'Tin nhắn thoại' : 'Tệp đính kèm'),
        senderId: userId,
        isOwnMessage: true,
        createdAt: saved.createdAt,
        isRead: true,
      },
    });
  };

  const before = useAppSelector((state) => state.messenger.before);

  const handleLoadMore = () => {
    if (!loadingMore && hasMore && selectedUser && before) {
      setLastFetchReplace(false);
      dispatch(
        fetchMessages({
          userId: selectedUser._id,
          before,
          replace: false,
        })
      );
    }
  };

  // On unmount, only clear active selection while preserving conversations cache in Redux!
  useEffect(() => {
    return () => {
      dispatch(clearActiveConversation());
    };
  }, [dispatch]);

  const [isLargeScreen, setIsLargeScreen] = useState(true);

  useEffect(() => {
    const handleResize = () => {
      setIsLargeScreen(window.innerWidth > 768);
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const [showMainChatModal, setShowMainChatModal] = useState(Boolean(selectedUser));
  useEffect(() => {
    onSelectionChange?.(selectedGroupId ? `?groupId=${encodeURIComponent(selectedGroupId)}` : selectedUser && showMainChatModal ? `?id=${encodeURIComponent(selectedUser._id)}` : '');
  }, [selectedGroupId, selectedUser, showMainChatModal, onSelectionChange]);


  if (selectedGroupId && (isModal || preview)) return <div className={`flex h-full text-[var(--ig-primary-text)] ${styles.container} ${styles.modalContainer}`}><GroupConversation key={selectedGroupId} groupId={selectedGroupId} users={availableUsers} drafts={groupDrafts} onUpdated={updateGroup} preview onBack={() => selectGroup(null)}/>{picker}</div>;

  if (isLargeScreen && (isModal || preview)) {
    if (selectedUser && showMainChatModal) {
      return (
        <div
          className={`flex h-full bg-[var(--ig-elevated-background)] text-[var(--ig-primary-text)] ${styles.container} ${styles.modalContainer}`}
          style={{
            width: "100%",
            height: "100%",
            position: "static",
            padding: 0,
            margin: 0,
            left: "unset",
            top: "unset",
            transform: "none",
          }}
        >
          <MainChat
            key={selectedUser._id}
            attachmentDraft={directAttachments.current[selectedUser._id] ||= { files: [] }}
            onSubmit={submitDirect}
            selectedUser={selectedUser}
            messages={messages}
            message={directAttachments.current[selectedUser._id]?.text || ''}
            setMessage={(msg) => { (directAttachments.current[selectedUser._id] ||= { files: [] }).text = msg; dispatch(setMessage(msg)); }}
            handleSendMessage={handleSendMessage}
            handleKeyPress={handleKeyPress}
            loading={loading}
            conversationLoaded={Boolean(selectedUser && conversations[selectedUser._id]?.loaded)}
            expectingMessages={Boolean(selectedUser && recentChats.some((c) => c.user?._id === selectedUser._id))}
            inboxReady={inboxReady}
            userId={userId}
            onLoadMore={handleLoadMore}
            hasMore={hasMore}
            loadingMore={loadingMore}
            ringtoneRef={ringtoneRef}
            availableUsers={availableUsers}
            showMainChat={showMainChatModal}
            setShowMainChat={setShowMainChatModal}
            file={file}
            setFile={setFile}
            filePreview={filePreview}
            setFilePreview={setFilePreview}
            fileInputRef={fileInputRef}
            preview={true}
            replace={lastFetchReplace}
          />
        </div>
      );
    }
    return (
      <div
        className={`flex h-full bg-[var(--ig-elevated-background)] text-[var(--ig-primary-text)] ${styles.container} ${styles.modalContainer}`}
        style={{
          width: "100%",
          height: "100%",
          position: "static",
          padding: 0,
          margin: 0,
          left: "unset",
          top: "unset",
          transform: "none",
        }}
      >
        <SiderBar
          {...groupProps}
          availableUsers={availableUsers}
          selectedUser={selectedUser}
          setSelectedUser={(user) => {
            dispatch(setSelectedUser(user));
            setShowMainChatModal(true);
          }}
          userId={userId}
          setShowMainChat={setShowMainChatModal}
          preview={true}
          onClose={handleClose}
        />
        {picker}
      </div>
    );
  }

  return (
    <div
      className={`flex h-screen bg-[var(--ig-primary-background)] text-[var(--ig-primary-text)] ${styles.container}`}
      data-messenger-chat-open={
        showMainChat || Boolean(selectedGroupId) || Boolean(pendingUrlUserId)
          ? "true"
          : "false"
      }
    >
      <SiderBar
        {...groupProps}
        availableUsers={availableUsers}
        selectedUser={selectedGroupId ? null : selectedUser}
        setSelectedUser={(user) => {
          setIsComposingNote(false);
          setPendingUrlUserId(null);
          selectGroup(null);
          dispatch(setSelectedUser(user));
        }}
        userId={userId}
        setShowMainChat={handleSetShowMainChat}
      />
      {isComposingNote ? (
        <NoteComposer
          currentUser={currentUser}
          initialNote={ownNote}
          onClose={() => setIsComposingNote(false)}
          onSaved={(saved) => setOwnNote(saved)}
        />
      ) : selectedGroupId ? <GroupConversation key={selectedGroupId} groupId={selectedGroupId} users={availableUsers} drafts={groupDrafts} onUpdated={updateGroup} onBack={() => selectGroup(null)}/> : <MainChat
        key={selectedUser?._id || (pendingUrlUserId ? `resolving-${pendingUrlUserId}` : 'empty')}
        attachmentDraft={selectedUser ? (directAttachments.current[selectedUser._id] ||= { files: [] }) : undefined}
        onSubmit={submitDirect}
        selectedUser={selectedUser}
        messages={messages}
        message={selectedUser ? directAttachments.current[selectedUser._id]?.text || '' : ''}
        setMessage={(msg) => { if (selectedUser) (directAttachments.current[selectedUser._id] ||= { files: [] }).text = msg; dispatch(setMessage(msg)); }}
        handleSendMessage={handleSendMessage}
        handleKeyPress={handleKeyPress}
        loading={loading}
        conversationLoaded={Boolean(selectedUser && conversations[selectedUser._id]?.loaded)}
        expectingMessages={Boolean(selectedUser && recentChats.some((c) => c.user?._id === selectedUser._id))}
        resolvingConversation={Boolean(pendingUrlUserId && selectedUser?._id !== pendingUrlUserId)}
        inboxReady={inboxReady}
        userId={userId}
        onLoadMore={handleLoadMore}
        hasMore={hasMore}
        loadingMore={loadingMore}
        ringtoneRef={ringtoneRef}
        availableUsers={availableUsers}
        showMainChat={showMainChat || Boolean(pendingUrlUserId)}
        setShowMainChat={handleSetShowMainChat}
        file={file}
        setFile={setFile}
        filePreview={filePreview}
        setFilePreview={setFilePreview}
        fileInputRef={fileInputRef}
        replace={lastFetchReplace}
        onOpenNewMessage={() => {
          setPickerMode('new');
          setGroupPicker(true);
        }}
        onCreateGroup={groupProps.onCreateGroup}
      />}
      {picker}
      {viewingNote && (
        <NoteViewerModal
          note={viewingNote.note}
          isOwn={viewingNote.isOwn}
          currentUserId={userId}
          onClose={() => setViewingNote(null)}
          onReplaceOwn={() => setIsComposingNote(true)}
          onDeletedOwn={() => setOwnNote(null)}
        />
      )}
    </div>
  );
}
