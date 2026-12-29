"use client";

import Image from "next/image";
import { Info, Send } from "lucide-react";
import ConversationHeader from './ConversationHeader';
import Link from 'next/link';
import styles from "./MessengerWorkspace.module.scss";
import ChatDetailsPanel from "./ChatDetailsPanel";
import type { User, Message } from "@/types/User";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import Call from "./call";
import { useCheckOnline } from "@/hooks/useCheckOnline";
import { useTimeOffline } from "@/hooks/useTimeOffline";
import { OnlineIndicator } from "@/components/common/OnlineIndicator";
import StoryAvatar from "@/components/story/StoryAvatar";
import { useStory } from "@/contexts/StoryContext";
import { useHandleUserClick } from "@/hooks/useHandleUserClick";
import MessageInput from "./MessageInput";
import MessageList from "./MessageList";
import { usePendingMessages } from '@/upload/usePendingMessages';
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  markMessagesAsRead,
  getChatPreferences,
  updateChatPreferences,
  recallDirectMessage,
  deleteDirectMessageForMe,
  type ChatPreferences,
} from '@/services/MessengerService';
import {
  clearReplyTo,
  setReplyTo,
  clearConversationMessages,
  markDirectMessageRecalled,
  removeDirectMessageLocal,
  setInCall,
} from "@/store/messengerSlice";
import { useRecentChatsStore } from "@/store/recentChatsStore";
import { socketService } from "@/libs/SocketClient";
import { announceCallWindow, callAck, isMobileCallClient, openCallWindow } from "@/components/call/group/lifecycle";
import { pauseAllNonCallMedia } from "@/utils/callMediaLock";
import {
  MessengerChatSkeleton,
  MessengerConversationSkeleton,
  MessengerEmptyStateSkeleton,
} from "@/components/skeleton/MessengerSkeleton";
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

export type MainChatProps = {
  selectedUser: (User & { hasStory?: boolean }) | null;
  messages: Message[];
  message: string;
  setMessage: (msg: string) => void;
  handleSendMessage: () => void;
  handleKeyPress: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  loading: boolean;
  userId: string;
  onLoadMore: () => void;
  hasMore: boolean;
  loadingMore: boolean;
  ringtoneRef: React.RefObject<HTMLAudioElement | null>;
  availableUsers: User[];
  showMainChat: boolean;
  setShowMainChat: (show: boolean) => void;
  file?: File | null;
  setFile?: (f: File | null) => void;
  filePreview?: string | null;
  setFilePreview?: (url: string | null) => void;
  fileInputRef?: React.RefObject<HTMLInputElement | null>;
  attachmentDraft?: import('./MessageInput').AttachmentDraft;
  onSubmit?: (text: string, file?: File, includeReply?: boolean) => Promise<void>;
  preview?: boolean;
  replace?: boolean;
  onOpenNewMessage?: () => void;
  onCreateGroup?: () => void;
  conversationLoaded?: boolean;
  expectingMessages?: boolean;
  resolvingConversation?: boolean;
  inboxReady?: boolean;
};

export default function MainChat({
  selectedUser,
  messages,
  message,
  setMessage,
  handleSendMessage,
  handleKeyPress,
  loading,
  userId,
  onLoadMore,
  hasMore,
  loadingMore,
  ringtoneRef,
  availableUsers,
  showMainChat,
  setShowMainChat,
  file,
  setFile,
  filePreview,
  setFilePreview,
  fileInputRef,
  attachmentDraft,
  onSubmit,
  preview = false,
  onOpenNewMessage,
  onCreateGroup,
  conversationLoaded = false,
  expectingMessages = false,
  resolvingConversation = false,
  inboxReady = true,
}: MainChatProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const [shouldMaintainScrollPosition, setShouldMaintainScrollPosition] =
    useState(false);
  const [previousScrollHeight, setPreviousScrollHeight] = useState(0);
  const [previousMessageCount, setPreviousMessageCount] = useState(0);

  const handleUserClick = useHandleUserClick();
  const { isUserOnline, getUserLastSeen } = useCheckOnline(availableUsers);
  const liveSeen = selectedUser ? getUserLastSeen(selectedUser._id) : undefined;
  const effectiveLastActive =
    liveSeen?.lastActive ??
    (selectedUser?.lastActive !== null && selectedUser?.lastActive !== undefined
      ? String(selectedUser.lastActive)
      : null);
  const effectiveLastOnline =
    liveSeen?.lastOnline ??
    (selectedUser?.lastOnline !== null && selectedUser?.lastOnline !== undefined
      ? String(selectedUser.lastOnline)
      : null);
  const { timeOffline } = useTimeOffline(
    effectiveLastActive,
    effectiveLastOnline,
    effectiveLastActive,
    effectiveLastOnline,
    isUserOnline(selectedUser?._id || "") ? "online" : "offline"
  );
  const dispatch = useAppDispatch();
  const replyTo = useAppSelector((state) => state.messenger.replyTo);
  const inCall = useAppSelector((state) => state.messenger.inCall);
  const [showDetails, setShowDetails] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [preferences, setPreferences] = useState<ChatPreferences>({
    muted: false,
    nickname: "",
    isBlockedByMe: false,
    hasBlockedMe: false,
  });
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const syncViewport = () => setIsMobile(window.innerWidth <= 768);
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  useEffect(() => {
    setShowDetails(false);
    setActionError("");
    if (!selectedUser?._id || !userId) {
      setPreferences({ muted: false, nickname: "", isBlockedByMe: false, hasBlockedMe: false });
      return;
    }
    let active = true;
    void getChatPreferences(selectedUser._id)
      .then((data) => {
        if (!active) return;
        setPreferences(data);
        useRecentChatsStore.getState().updateChatUserMeta(selectedUser._id, {
          nickname: data.nickname || undefined,
          muted: data.muted,
        });
      })
      .catch(() => {
        if (active) {
          setPreferences({ muted: false, nickname: "", isBlockedByMe: false, hasBlockedMe: false });
        }
      });
    return () => {
      active = false;
    };
  }, [selectedUser?._id, userId]);

  const handleCallBack = useCallback(
    async (callType: "audio" | "video") => {
      if (!selectedUser || !userId || selectedUser._id === userId || inCall) return;
      const socket = socketService.getSocket();
      if (!socket.connected) {
        setActionError("Mất kết nối. Vui lòng thử lại.");
        return;
      }
      pauseAllNonCallMedia();
      const mobile = isMobileCallClient();
      const child = openCallWindow("about:blank", "CallWindow");
      if (!child && !mobile) {
        setActionError("Hãy cho phép cửa sổ bật lên để gọi lại.");
        return;
      }
      dispatch(setInCall(true));
      try {
        const result = await callAck<{ ok: boolean; directCallId: string }>(socket, "callUser", {
          calleeId: selectedUser._id,
          callType,
        });
        if (!result.directCallId) throw new Error("Máy chủ chưa tạo được cuộc gọi.");
        const targetUrl = `/call-modal?${new URLSearchParams({
          userId,
          calleeId: selectedUser._id,
          callType,
          role: "caller",
          directCallId: result.directCallId,
        })}`;
        if (!child) {
          window.location.assign(targetUrl);
          return;
        }
        if (child.closed) {
          socket.emit("endCall", { directCallId: result.directCallId, to: selectedUser._id });
          dispatch(setInCall(false));
          return;
        }
        announceCallWindow(child, { directCallId: result.directCallId, peerId: selectedUser._id });
        child.location.replace(targetUrl);
      } catch (err) {
        child?.close();
        dispatch(setInCall(false));
        setActionError(err instanceof Error ? err.message : "Không thể gọi lại.");
      }
    },
    [selectedUser, userId, inCall, dispatch]
  );

  const handleRecallMessage = useCallback(
    async (messageId: string) => {
      if (!selectedUser) return;
      setActionError("");
      try {
        const res = await recallDirectMessage(messageId);
        dispatch(
          markDirectMessageRecalled({
            messageId,
            partnerId: selectedUser._id,
            recalledAt: res.recalledAt,
          })
        );
        useRecentChatsStore.getState().markLastMessageRecalled(messageId);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Không thể thu hồi tin nhắn");
      }
    },
    [selectedUser, dispatch]
  );

  const handleDeleteForMe = useCallback(
    async (messageId: string) => {
      if (!selectedUser) return;
      setActionError("");
      try {
        await deleteDirectMessageForMe(messageId);
        dispatch(removeDirectMessageLocal({ messageId, partnerId: selectedUser._id }));
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Không thể xóa tin nhắn");
      }
    },
    [selectedUser, dispatch]
  );

  const readRequests = useRef(new Set<string>());
  useEffect(() => {
    if (!showMainChat || !selectedUser || !userId || loading) return;
    const ids = messages.filter(item => getId(item.senderId) === selectedUser._id && getId(item.receiverId) === userId && !item.read)
      .map(item => item._id || item.id).filter((id): id is string => !!id && !readRequests.current.has(id));
    if (!ids.length) return;
    ids.forEach(id => readRequests.current.add(id));
    void markMessagesAsRead(ids, selectedUser._id).catch(() => { ids.forEach(id => readRequests.current.delete(id)); });
  }, [messages, selectedUser, userId, loading, showMainChat]);

  const handleScroll = useCallback(() => {
    if (!messagesContainerRef.current || loadingMore) return;
    const { scrollTop, scrollHeight } = messagesContainerRef.current;
    if (scrollTop === 0 && hasMore) {
      setPreviousScrollHeight(scrollHeight);
      setShouldMaintainScrollPosition(true);
      onLoadMore();
    }
  }, [hasMore, loadingMore, onLoadMore]);

  useEffect(() => {
    if (
      shouldMaintainScrollPosition &&
      messagesContainerRef.current &&
      !loadingMore
    ) {
      const { scrollHeight } = messagesContainerRef.current;
      messagesContainerRef.current.scrollTop = scrollHeight - previousScrollHeight;
      setShouldMaintainScrollPosition(false);
    }
  }, [loadingMore, shouldMaintainScrollPosition, previousScrollHeight]);

  // Instant scroll to bottom when switching conversation or finishing initial load (0ms jump)
  const lastScrolledUserRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const container = messagesContainerRef.current;
    const currentId = selectedUser?._id || null;
    if (!container || !currentId) return;

    if (lastScrolledUserRef.current !== currentId && !loading) {
      container.scrollTop = container.scrollHeight;
      lastScrolledUserRef.current = currentId;
      setPreviousMessageCount(messages.length);
    }
  }, [selectedUser?._id, loading, messages.length]);

  // Smooth scroll when new message arrives in active conversation
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || loadingMore || loading) return;

    if (messages.length > previousMessageCount) {
      const { scrollTop, scrollHeight, clientHeight } = container;
      const isNearBottom = scrollHeight - scrollTop - clientHeight < 700;
      if (isNearBottom) {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }
      setPreviousMessageCount(messages.length);
    }
  }, [messages.length, loadingMore, loading, previousMessageCount]);

  // Reset message count tracker on user switch
  useEffect(() => {
    lastScrolledUserRef.current = null;
    setPreviousMessageCount(0);
  }, [selectedUser?._id]);

  // Lọc chặt chẽ CHỈ hiển thị tin nhắn giữa userId và selectedUser._id (không bao giờ lọt tin nhắn người khác!)
  const isSelfChat = Boolean(
    selectedUser && userId && selectedUser._id === userId
  );

  const selectedPartnerFromList = selectedUser
    ? (availableUsers.find(
        (u) => u._id === selectedUser._id || u.username === selectedUser.username
      ) as (User & { hasStory?: boolean; hasViewedStories?: boolean }) | undefined)
    : undefined;
  const { openStory } = useStory();
  const partnerHasStory = Boolean(
    selectedUser?.hasStory || selectedPartnerFromList?.hasStory
  );
  const partnerHasViewedStories = Boolean(
    selectedUser?.hasViewedStories ?? selectedPartnerFromList?.hasViewedStories
  );
  const handlePartnerAvatarClick = () => {
    if (!selectedUser) return;
    if (partnerHasStory) {
      void openStory(selectedUser, 0);
      return;
    }
    handleUserClick(selectedUser.username);
  };

  const visibleMessages = selectedUser
    ? messages.filter((msg) => {
        const msgSenderId = getId(msg.senderId);
        const msgReceiverId = getId(msg.receiverId);
        return (
          (msgSenderId === userId && msgReceiverId === selectedUser._id) ||
          (msgSenderId === selectedUser._id && msgReceiverId === userId)
        );
      })
    : [];

  const conversationMessages = usePendingMessages(visibleMessages, userId, 'message', selectedUser?._id);
  const isConversationLoading =
    Boolean(selectedUser) &&
    conversationMessages.length === 0 &&
    !conversationLoaded &&
    loading &&
    expectingMessages;

  if (resolvingConversation && !preview) {
    return (
      <div
        className={`flex-1 flex flex-col bg-[var(--ig-primary-background)] ${styles.mainChat} ${
          showMainChat ? styles.showMainChat : ""
        }`}
      >
        <MessengerConversationSkeleton />
      </div>
    );
  }

  return (
    <div
      className={`flex-1 flex min-w-0 bg-[var(--ig-primary-background)] ${styles.mainChat} ${
        showMainChat ? styles.showMainChat : ""
      } ${preview ? "w-full h-full" : ""}`}
      style={
        preview
          ? {
              width: "100%",
              height: "100%",
              maxWidth: "100%",
              maxHeight: "100%",
            }
          : {}
      }
    >
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      {selectedUser && <ConversationHeader
        preview={preview}
        showMobileChevron={isMobile && !preview}
        onBack={() => setShowMainChat(false)}
        onAvatarClick={handlePartnerAvatarClick}
        avatarAriaLabel={
          partnerHasStory
            ? `Xem tin của ${preferences.nickname?.trim() || selectedUser.fullName?.trim() || selectedPartnerFromList?.fullName?.trim() || selectedUser.username}`
            : undefined
        }
        onTitleClick={() => {
          if (isMobile && !preview) {
            setShowDetails(true);
          } else {
            handleUserClick(selectedUser.username);
          }
        }}
        onMetaClick={() => {
          if (isMobile && !preview) {
            setShowDetails(true);
          } else {
            handleUserClick(selectedUser.username);
          }
        }}
        title={preferences.nickname?.trim() || selectedUser.fullName?.trim() || selectedPartnerFromList?.fullName?.trim() || selectedUser.username}
        avatar={<>
                <StoryAvatar
                  author={selectedUser}
                  hasStories={partnerHasStory}
                  hasViewed={partnerHasViewedStories}
                  variant="messenger"
                  size="large"
                  showUsername={false}
                  initialIndex={0}
                  onClick={handlePartnerAvatarClick}
                />
                {!isSelfChat && (
                  <OnlineIndicator
                    isOnline={isUserOnline(selectedUser._id)}
                    size="sm"
                    className={styles.headerOnlineIndicator}
                  />
                )}
        </>}
        badge={<>
                  {selectedUser.checkMark && (
                    <svg
                      aria-label="Đã xác minh"
                      fill="#0095F6"
                      height="12"
                      role="img"
                      viewBox="0 0 40 40"
                      width="12"
                    >
                      <title>Đã xác minh</title>
                      <path
                        d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                        fillRule="evenodd"
                      />
                    </svg>
                  )}
                  {isSelfChat && <span className="text-ig-meta font-normal text-[#708dff] shrink-0">(Bạn)</span>}
        </>}
        metadata={
          isMobile ? (
            !isSelfChat && timeOffline ? (
              <span className={styles.headerActivity}>{timeOffline}</span>
            ) : undefined
          ) : (
            <>
              <span className={styles.headerHandle}>{selectedUser.username}</span>
              {!isSelfChat && timeOffline && (
                <>
                  <span className={styles.headerMetaSep} aria-hidden="true">·</span>
                  <span className={styles.headerActivity}>{timeOffline}</span>
                </>
              )}
            </>
          )
        }
        actions={
          <div className={styles.callControls}>
            {!isSelfChat && (
              <Call
                userId={userId}
                calleeId={selectedUser._id}
                ringtoneRef={ringtoneRef}
                availableUsers={availableUsers}
              />
            )}
            {!preview && !isMobile && (
              <button
                type="button"
                aria-label={showDetails ? "Đóng thông tin hội thoại" : "Thông tin hội thoại"}
                aria-pressed={showDetails}
                title="Thông tin hội thoại"
                onClick={() => setShowDetails((prev) => !prev)}
                className={showDetails ? styles.infoBtnActive : undefined}
              >
                <Info size={24} />
              </button>
            )}
          </div>
        }
      />}

      {actionError && (
        <div role="alert" className="px-4 py-2 text-ig-meta text-[#ff9aa3] bg-[#2a1518] [html[data-theme='light']_&]:bg-red-50 [html[data-theme='light']_&]:text-red-700 [html[data-theme='light']_&]:border-red-200 border-b border-[#3d1e22] flex items-center justify-between">
          <span>{actionError}</span>
          <button type="button" className="underline ml-2" onClick={() => setActionError("")}>Đóng</button>
        </div>
      )}

      {/* Messages */}
      {selectedUser ? (
        <div
          className={`flex-1 overflow-y-auto overflow-x-hidden p-4 bg-[var(--ig-primary-background)] ${styles.messages}`}
          ref={messagesContainerRef}
          onScroll={handleScroll}
          style={{
            WebkitOverflowScrolling: "touch",
            position: "relative",
          }}
        >
          {loadingMore && (
            <div className="flex justify-center py-2 mb-4">
              <div className="w-4 h-4 border-2 border-[var(--ig-elevated-separator)] border-t-[#708dff] rounded-full animate-spin" />
            </div>
          )}

          {isConversationLoading ? (
            <MessengerChatSkeleton />
          ) : conversationMessages.length > 0 ? (
            <MessageList
              messages={conversationMessages}
              userId={userId}
              senders={selectedUser ? [selectedUser, ...availableUsers.filter(u => u._id !== selectedUser._id)] : availableUsers}
              preview={preview}
              onReply={id => dispatch(setReplyTo(id))}
              onRecallMessage={handleRecallMessage}
              onDeleteMessageForMe={handleDeleteForMe}
              onCallBack={!isSelfChat ? handleCallBack : undefined}
            />
          ) : (
            <div className={styles.identityCard}>
              <div className={styles.identityAvatar}>
                {partnerHasStory ? (
                  <StoryAvatar
                    author={selectedUser}
                    hasStories={true}
                    hasViewed={partnerHasViewedStories}
                    variant="messenger"
                    size="large"
                    showUsername={false}
                    initialIndex={0}
                  />
                ) : selectedUser.profilePicture ? (
                  <Image
                    src={selectedUser.profilePicture}
                    alt={selectedUser.username}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-[var(--ig-secondary-background)] flex items-center justify-center text-[var(--ig-primary-text)] text-ig-title font-semibold">
                    {selectedUser.username.charAt(0).toUpperCase()}
                  </div>
                )}
              </div>
              <p className="text-[var(--ig-primary-text)] font-semibold text-ig-heading">
                {preferences.nickname?.trim() || selectedUser.fullName?.trim() || selectedPartnerFromList?.fullName?.trim() || selectedUser.username}
              </p>
              {!isSelfChat && (
                <>
                  <p className="text-[var(--ig-secondary-text)] text-ig-body mt-1">{selectedUser.username}</p>
                  <Link className={styles.profileLink} href={`/${encodeURIComponent(selectedUser.username)}`}>Xem trang cá nhân</Link>
                </>
              )}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      ) : !preview && !inboxReady && availableUsers.length === 0 ? (
        <MessengerEmptyStateSkeleton />
      ) : (
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon}><Send size={48} strokeWidth={1.4} aria-hidden="true" /></span>
          <h2>Tin nhắn của bạn</h2>
          <p>Gửi ảnh và tin nhắn riêng tư cho bạn bè hoặc nhóm</p>
          <button type="button" onClick={() => onOpenNewMessage ? onOpenNewMessage() : document.querySelector<HTMLInputElement>('input[placeholder="Tìm kiếm"]')?.focus()}>Gửi tin nhắn</button>
        </div>
      )}

      {selectedUser && (preferences.isBlockedByMe || preferences.hasBlockedMe ? (
        <div className="px-4 py-4 border-t border-[var(--ig-separator)] bg-[var(--ig-primary-background)] text-center flex flex-col items-center gap-2">
          <p className="text-ig-body text-[var(--ig-secondary-text)]">
            {preferences.isBlockedByMe
              ? `Bạn đã chặn ${selectedUser.fullName?.trim() || selectedUser.username}. Bạn không thể gửi hoặc nhận tin nhắn từ tài khoản này.`
              : "Bạn không thể nhắn tin cho tài khoản này."}
          </p>
          {preferences.isBlockedByMe && (
            <button
              type="button"
              className="px-4 py-1.5 rounded-lg bg-[var(--ig-secondary-background)] hover:bg-[var(--ig-hover-overlay)] text-ig-body font-semibold text-[var(--ig-primary-text)]"
              onClick={async () => {
                try {
                  const saved = await updateChatPreferences(selectedUser._id, { blocked: false });
                  setPreferences(saved);
                } catch (err) {
                  setActionError(err instanceof Error ? err.message : "Không thể bỏ chặn");
                }
              }}
            >
              Bỏ chặn
            </button>
          )}
        </div>
      ) : (
        <MessageInput
        attachmentDraft={attachmentDraft}
        onSubmit={onSubmit}
        message={message}
        setMessage={setMessage}
        handleSendMessage={handleSendMessage}
        handleKeyPress={handleKeyPress}
        replyTo={replyTo}
        clearReplyTo={() => dispatch(clearReplyTo())}
        messages={conversationMessages}
        availableUsers={availableUsers}
        userId={userId}
        file={file}
        setFile={setFile}
        filePreview={filePreview}
        setFilePreview={setFilePreview}
        fileInputRef={fileInputRef}
        replyToMediaType={(() => {
          if (!replyTo) return undefined;
          if (
            typeof replyTo === "object" &&
            replyTo !== null &&
            "mediaType" in replyTo &&
            typeof (replyTo as { mediaType?: string }).mediaType === "string"
          ) {
            return (replyTo as { mediaType: string }).mediaType;
          }
          if (typeof replyTo === "string") {
            const found = conversationMessages.find(
              (msg) => msg._id === replyTo
            );
            return found?.mediaType;
          }
          return undefined;
        })()}
      />
      ))}
      </div>

      {!preview && showDetails && selectedUser && (
        <ChatDetailsPanel
          targetUser={selectedUser}
          isSelfChat={isSelfChat}
          messages={conversationMessages}
          preferences={preferences}
          onCreateGroup={onCreateGroup}
          onPreferencesChange={(next) => {
            setPreferences(next);
            useRecentChatsStore.getState().updateChatUserMeta(selectedUser._id, {
              nickname: next.nickname || undefined,
              muted: next.muted,
            });
          }}
          onConversationCleared={() => {
            dispatch(clearConversationMessages(selectedUser._id));
            useRecentChatsStore.getState().removeRecentChat(selectedUser._id);
          }}
          onClose={() => setShowDetails(false)}
        />
      )}
    </div>
  );
}
