"use client";

import Image from "next/image";
import styles from "./MessengerWorkspace.module.scss";
import { ChevronDown, ChevronLeft, Edit, Search, X } from "lucide-react";
import { CreateGroupIcon } from "./ComposerIcons";
import { useUser } from "@/hooks/useUser";
import {
  getSessionUserId,
  getSessionUsername,
  subscribeAuthSession,
} from "@/utils/authSession";
import type { User } from "@/types/User";
import { useState, useEffect, useRef } from "react";
import { useCheckOnline } from "@/hooks/useCheckOnline";
import { OnlineIndicator } from "@/components/common/OnlineIndicator";
import {
  type RecentChat,
  type SearchMessengerUser,
  searchMessenger,
  markMessagesAsRead as markMessagesAsReadApi,
} from "@/services/MessengerService";
import {
  loadInbox,
  loadMoreInbox,
  markInboxRead,
  useInboxStore,
} from "@/store/inbox";
import StoryAvatar from "@/components/story/StoryAvatar";
import { SiderBarSkeleton } from "@/components/skeleton/SidebarSkeleton";
import { useRecentChatsStore } from "@/store/recentChatsStore";
import { usePresenceStore } from "@/store/presenceStore";
import { useAppDispatch } from "@/store/hooks";
import { markConversationEmpty } from "@/store/messengerSlice";
import type { GroupConversation } from "@/services/GroupService";
import GroupAvatar from "./GroupAvatar";
import NotesTray from "./NotesTray";
import dynamic from "next/dynamic";
import { formatMessageTime } from "./messageTime";
import { callLabel } from "./callRecord";
import { ConversationEmptyState } from "./ConversationEmptyState";
import type {
  ConversationListProps,
  ExtendedUser,
} from "./ConversationTypes";

const AccountSwitcherModal = dynamic(
  () => import("@/components/auth/AccountSwitcherModal"),
  { ssr: false },
);

export default function ConversationList({
  availableUsers,
  selectedUser,
  setSelectedUser,
  setShowMainChat,
  preview = false,
  groups = [],
  selectedGroupId,
  onSelectGroup,
  onCreateGroup,
  onNewMessage,
  groupError,
  ownNote = null,
  peerNotes = [],
  onClickOwnNote,
  onClickPeerNote,
}: ConversationListProps) {
  const dispatch = useAppDispatch();
  const { user: currentUser } = useUser();
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [remoteSearchUsers, setRemoteSearchUsers] = useState<
    SearchMessengerUser[]
  >([]);
  const [remoteSearchGroups, setRemoteSearchGroups] = useState<
    GroupConversation[]
  >([]);
  const [remoteSearchPage, setRemoteSearchPage] = useState(1);
  const [remoteSearchHasMore, setRemoteSearchHasMore] = useState(false);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);
  const loadingMoreSearchRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [username, setUsername] = useState("Người dùng");
  const [isSwitchAccountOpen, setIsSwitchAccountOpen] = useState(false);
  const currentUserIdRef = useRef<string | null>(null);
  const recentChats = useRecentChatsStore((state) => state.recentChats);
  const hasLoadedChats = useRecentChatsStore((state) => state.hasLoaded);
  const inbox = useInboxStore();

  // Official ImageLyfeDirect Search: server-backed ranked & paginated query (limit=20)
  useEffect(() => {
    if (!isSearchActive || preview) return;
    let cancelled = false;
    const q = searchQuery.trim();
    const timer = setTimeout(
      () => {
        setIsSearchingRemote(true);
        loadingMoreSearchRef.current = false;
        void searchMessenger(q, 1, 20)
          .then((res) => {
            if (cancelled) return;
            setRemoteSearchUsers(Array.isArray(res.users) ? res.users : []);
            setRemoteSearchGroups(Array.isArray(res.groups) ? res.groups : []);
            setRemoteSearchPage(Number(res.page) || 1);
            setRemoteSearchHasMore(Boolean(res.hasMore));
          })
          .catch(() => {
            if (cancelled) return;
            setRemoteSearchUsers([]);
            setRemoteSearchGroups([]);
            setRemoteSearchHasMore(false);
          })
          .finally(() => {
            if (!cancelled) setIsSearchingRemote(false);
          });
      },
      q ? 180 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isSearchActive, searchQuery, preview]);

  const loadMoreMessengerSearch = async () => {
    if (
      !isSearchActive ||
      isSearchingRemote ||
      !remoteSearchHasMore ||
      loadingMoreSearchRef.current
    ) {
      return;
    }
    loadingMoreSearchRef.current = true;
    setIsLoadingMoreSearch(true);
    const nextPage = remoteSearchPage + 1;
    try {
      const res = await searchMessenger(searchQuery.trim(), nextPage, 20);
      const nextUsers = Array.isArray(res.users) ? res.users : [];
      setRemoteSearchUsers((prev) => {
        const seen = new Set(prev.map((u) => u._id));
        const merged = [...prev];
        for (const item of nextUsers) {
          if (!seen.has(item._id)) {
            seen.add(item._id);
            merged.push(item);
          }
        }
        return merged;
      });
      setRemoteSearchPage(Number(res.page) || nextPage);
      setRemoteSearchHasMore(Boolean(res.hasMore));
    } catch {
      setRemoteSearchHasMore(false);
    } finally {
      loadingMoreSearchRef.current = false;
      setIsLoadingMoreSearch(false);
    }
  };

  const exitSearchMode = () => {
    setIsSearchActive(false);
    setSearchQuery("");
    searchInputRef.current?.blur();
  };

  useEffect(() => {
    const sync = () => {
      const idFromSession = getSessionUserId();
      const nameFromSession = getSessionUsername();
      currentUserIdRef.current = idFromSession;
      if (nameFromSession) setUsername(nameFromSession);
    };
    sync();
    return subscribeAuthSession(sync);
  }, []);

  const { isUserOnline } = useCheckOnline(availableUsers);
  useEffect(() => {
    if (recentChats.length > 0) {
      usePresenceStore.getState().seedFromUsers(recentChats.map((c) => c.user));
    }
  }, [recentChats]);

  const markChatMessageAsRead = markInboxRead;

  useEffect(() => {
    const currentUserId = currentUserIdRef.current;
    if (!selectedUser || !currentUserId || recentChats.length === 0) return;

    const activeChatInSidebar = recentChats.find(
      (chat) => chat.user._id === selectedUser._id,
    );

    if (
      activeChatInSidebar &&
      activeChatInSidebar.lastMessage &&
      !activeChatInSidebar.lastMessage.isOwnMessage &&
      !activeChatInSidebar.lastMessage.isRead
    ) {
      const messageIdToMark = activeChatInSidebar.lastMessage._id;
      const partnerId = activeChatInSidebar.user._id;

      markChatMessageAsRead(messageIdToMark, partnerId);
      markMessagesAsReadApi([messageIdToMark], partnerId).catch(() => {});
    }
  }, [selectedUser, recentChats, markChatMessageAsRead]);

  const syncUrlWithoutNavigation = (partnerId: string) => {
    if (!preview && typeof window !== "undefined") {
      window.history.replaceState(null, "", `/messages?id=${partnerId}`);
    }
  };

  const handleChatClick = (chat: RecentChat) => {
    if (!chat.user) return;
    const currentUserId = currentUserIdRef.current;

    if (
      chat.lastMessage &&
      !chat.lastMessage.isOwnMessage &&
      !chat.lastMessage.isRead &&
      currentUserId
    ) {
      const messageIdToMark = chat.lastMessage._id;
      const partnerId = chat.user._id;

      markChatMessageAsRead(messageIdToMark, partnerId);
      markMessagesAsReadApi([messageIdToMark], partnerId).catch(() => {});
    }

    const userFromList = availableUsers.find(
      (u) => u._id === chat.user._id || u.username === chat.user.username,
    );
    const userToSelect: ExtendedUser = {
      _id: chat.user._id,
      username: chat.user.username,
      profilePicture: chat.user.profilePicture ?? "",
      checkMark: chat.user.checkMark ?? false,
      lastActive: chat.user.lastActive ?? "",
      lastOnline: chat.user.lastOnline ?? "",
      id: chat.user._id,
      fullName:
        (chat.user as ExtendedUser).fullName ||
        userFromList?.fullName ||
        chat.user.username,
      email: "",
      phoneNumber: 0,
      bio: "",
      followers: [],
      following: [],
      isPrivate: false,
      authType: "",
      createdAt: "",
      updatedAt: "",
      hasStory: Boolean(chat.user.hasStory || userFromList?.hasStory),
      hasViewedStories: Boolean(
        chat.user.hasViewedStories ?? userFromList?.hasViewedStories,
      ),
    };

    setSelectedUser(userToSelect as User);
    setShowMainChat(true);
    syncUrlWithoutNavigation(chat.user._id);
  };

  const handleUserClick = (user: User) => {
    // Đánh dấu rỗng ngay (0 skeleton, 0 request thừa) nếu user nằm trong inbox.recipients (backend đã xác nhận 0 tin nhắn)
    // hoặc inbox đã tải hết và user không thuộc recentChats
    const isKnownEmpty =
      inbox.recipients.some((r) => r._id === user._id) ||
      (hasLoadedChats &&
        !inbox.hasMore &&
        !inbox.error &&
        !recentChats.some((c) => c.user?._id === user._id));
    if (isKnownEmpty) {
      dispatch(markConversationEmpty(user._id));
    }
    setSelectedUser(user);
    setShowMainChat(true);
    syncUrlWithoutNavigation(user._id);
  };

  const formatTime = formatMessageTime;

  const formatMessage = (chat: RecentChat) => {
    const currentId = currentUserIdRef.current;
    if (!currentId) return "";

    const { lastMessage } = chat;
    const isOwn =
      lastMessage.isOwnMessage !== undefined
        ? lastMessage.isOwnMessage
        : lastMessage.senderId === currentId;

    if (!lastMessage.isRecalled && lastMessage.storyReply) {
      const peerLabel =
        chat.user.nickname || chat.user.username || "Người dùng";
      const storySummary = isOwn
        ? lastMessage.storyReply.reaction
          ? "Bạn đã thả tim tin"
          : lastMessage.message
            ? `Bạn đã trả lời tin: ${lastMessage.message}`
            : "Bạn đã trả lời tin"
        : lastMessage.storyReply.reaction
          ? `${peerLabel} đã thả tim tin`
          : `${peerLabel} đã trả lời tin`;
      return storySummary.length > 34
        ? `${storySummary.substring(0, 34)}...`
        : storySummary;
    }

    let messageText = lastMessage.isRecalled
      ? "Tin nhắn đã được thu hồi"
      : lastMessage.call
        ? callLabel(lastMessage.call)
        : lastMessage.message;
    if (messageText && messageText.length > 25) {
      messageText = messageText.substring(0, 25) + "...";
    }

    return isOwn ? `Bạn: ${messageText}` : messageText;
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredChats = recentChats.filter((chat) => {
    if (!chat.user) return false;
    if (!normalizedQuery) return true;
    const currentId = currentUserIdRef.current;
    const isSelf = Boolean(currentId && chat.user._id === currentId);
    const fullName = (
      (chat.user as { fullName?: string }).fullName || ""
    ).toLowerCase();
    return (
      chat.user.username.toLowerCase().includes(normalizedQuery) ||
      fullName.includes(normalizedQuery) ||
      (isSelf &&
        ("bạn".includes(normalizedQuery) ||
          "tôi".includes(normalizedQuery) ||
          "me".includes(normalizedQuery)))
    );
  });

  const conversations = [
    ...groups
      .filter((group) =>
        group.name.toLocaleLowerCase().includes(normalizedQuery),
      )
      .map((group) => ({
        kind: "group" as const,
        group,
        isReal: 1,
        hasCheckMark: 0,
        timestamp:
          Date.parse(group.lastMessage?.createdAt || group.updatedAt) || 0,
      })),
    ...filteredChats.map((chat) => ({
      kind: "direct" as const,
      chat,
      isReal: chat.user.isReal === false ? 0 : 1,
      hasCheckMark: chat.user.checkMark ? 1 : 0,
      timestamp: Date.parse(chat.lastMessage?.createdAt || "") || 0,
    })),
  ].sort((a, b) => {
    if (a.isReal !== b.isReal) return b.isReal - a.isReal;
    if (a.hasCheckMark !== b.hasCheckMark) return b.hasCheckMark - a.hasCheckMark;
    return b.timestamp - a.timestamp;
  });

  const chatUserIds = recentChats.map((chat) => chat.user._id);
  const recipientUsers = normalizedQuery
    ? availableUsers
    : inbox.recipients.map(
        (user) =>
          availableUsers.find((person) => person._id === user._id) || {
            ...user,
            id: user._id,
            fullName: user.fullName || user.username,
            profilePicture: user.profilePicture || "",
            email: "",
            phoneNumber: 0,
            bio: "",
            followers: [],
            following: [],
            isPrivate: false,
            authType: "local",
            createdAt: "",
            updatedAt: "",
          },
      );
  const filteredAvailableUsers = recipientUsers.filter((user) => {
    if (chatUserIds.includes(user._id)) return false;
    const currentId = currentUserIdRef.current;
    const isSelf = Boolean(
      user.isSelf || (currentId && user._id === currentId),
    );
    if (!normalizedQuery) return !isSelf;
    const fullName = (user.fullName || "").toLowerCase();
    return (
      user.username.toLowerCase().includes(normalizedQuery) ||
      fullName.includes(normalizedQuery) ||
      (isSelf &&
        ("bạn".includes(normalizedQuery) ||
          "tôi".includes(normalizedQuery) ||
          "me".includes(normalizedQuery)))
    );
  });

  if (
    !inbox.ready &&
    recentChats.length === 0 &&
    groups.length === 0 &&
    inbox.recipients.length === 0
  ) {
    return <SiderBarSkeleton preview={preview} />;
  }

  return (
    <div
      ref={sidebarRef}
      data-messenger-sidebar="true"
      className={`bg-[var(--ig-primary-background)] border-r border-[var(--ig-separator)] flex flex-col w-full ${styles.sidebar}`}
      onDragStart={(event) => event.preventDefault()}
      onScroll={(event) => {
        if (preview || isSearchActive) return;
        const list = event.currentTarget;
        if (list.scrollHeight - list.scrollTop - list.clientHeight < 160) {
          void loadMoreInbox();
        }
      }}
      style={
        preview
          ? {
              width: "100%",
              minWidth: 0,
              maxWidth: "100%",
              background: "var(--ig-elevated-background)",
            }
          : {}
      }
    >
      <div
        className={`flex justify-between items-center px-4 py-3 border-b border-[var(--ig-separator)] ${styles.sidebarHeader}`}
      >
        <div className={`flex items-center ${styles.sidebarHeaderTitleGroup}`}>
          <h1
            className={`font-bold text-ig-title text-[var(--ig-primary-text)]${
              preview ? " !text-ig-title" : ""
            }`}
            style={preview ? { fontSize: "var(--ig-text-title-size)" } : {}}
          >
            <button
              type="button"
              onClick={() => setIsSwitchAccountOpen(true)}
              aria-label="Chuyển tài khoản"
              className="inline-flex items-center max-w-full bg-transparent border-0 p-0 text-inherit font-inherit cursor-pointer hover:opacity-80 transition-opacity"
            >
              <span className="truncate">{username}</span>
              <ChevronDown
                className={`ml-1.5 h-4 w-4 shrink-0 text-[var(--ig-primary-text)] ${styles.chevronDown}`}
              />
            </button>
          </h1>
        </div>
        {preview ? null : (
          <button
            type="button"
            onClick={onNewMessage || onCreateGroup}
            aria-label="Tin nhắn mới"
            className={`w-9 h-9 rounded-full bg-[var(--ig-secondary-background)] hover:bg-[#363c44] [html[data-theme='light']_&]:hover:bg-[var(--ig-hover-overlay)] flex items-center justify-center cursor-pointer transition-colors ${styles.backButton} ${styles.composeHeaderBtn}`}
          >
            <Edit className="h-4 w-4 text-[var(--ig-primary-text)]" />
          </button>
        )}
      </div>

      <div className={styles.searchArea} hidden={preview}>
        {isSearchActive && (
          <button
            type="button"
            className={styles.searchBackBtn}
            onClick={exitSearchMode}
            aria-label="Quay lại"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        <div
          className={`relative flex items-center bg-[var(--ig-secondary-background)] rounded-full px-3 py-2 transition-all ${
            styles.searchInput
          }`}
        >
          {!isSearchActive && (
            <Search className="h-4 w-4 text-[var(--ig-secondary-text)] mr-2 flex-shrink-0" />
          )}
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Tìm kiếm"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => {
              setIsSearchActive(true);
              sidebarRef.current?.scrollTo({ top: 0, behavior: "auto" });
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                exitSearchMode();
              }
            }}
            className="flex-1 bg-transparent text-[var(--ig-primary-text)] placeholder-[#a2aab4] [html[data-theme='light']_&]:placeholder-[#737373] text-ig-heading outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                searchInputRef.current?.focus();
              }}
              aria-label="Xóa tìm kiếm"
              className="ml-2 w-5 h-5 rounded-full bg-[#555555] hover:bg-[#737373] [html[data-theme='light']_&]:bg-[#c7c7c7] [html[data-theme='light']_&]:hover:bg-[#a8a8a8] flex items-center justify-center transition-colors flex-shrink-0"
            >
              <X className="h-3 w-3 text-[var(--ig-primary-background)]" />
            </button>
          )}
        </div>
      </div>

      {!preview && !isSearchActive && (
        <NotesTray
          currentUser={currentUser}
          ownNote={ownNote}
          notes={peerNotes}
          onClickOwnNote={() => onClickOwnNote?.()}
          onClickPeerNote={(note) => onClickPeerNote?.(note)}
        />
      )}

      {!preview && isSearchActive ? (
        <div
          className="flex-1 overflow-y-auto py-1"
          onScroll={(event) => {
            const el = event.currentTarget;
            if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) {
              void loadMoreMessengerSearch();
            }
          }}
          style={{
            scrollbarWidth: "thin",
            scrollbarColor: "var(--ig-scroll-thumb) transparent",
          }}
        >
          {(() => {
            const matchedGroups = normalizedQuery
              ? [
                  ...new Map(
                    [
                      ...groups.filter((g) =>
                        g.name.toLowerCase().includes(normalizedQuery),
                      ),
                      ...remoteSearchGroups,
                    ].map((g) => [g._id, g]),
                  ).values(),
                ]
              : [];

            const mergedUsersMap = new Map<string, SearchMessengerUser>();
            for (const u of remoteSearchUsers) {
              if (!normalizedQuery && u.isSelf) continue;
              mergedUsersMap.set(u._id, u);
            }
            if (remoteSearchUsers.length === 0 && !isSearchingRemote) {
              for (const chat of filteredChats) {
                if (!chat.user) continue;
                if (
                  !normalizedQuery &&
                  chat.user._id === currentUserIdRef.current
                )
                  continue;
                if (!mergedUsersMap.has(chat.user._id)) {
                  mergedUsersMap.set(chat.user._id, {
                    _id: chat.user._id,
                    username: chat.user.username,
                    fullName: chat.user.fullName || "",
                    profilePicture: chat.user.profilePicture || "",
                    checkMark: chat.user.checkMark,
                    isReal: chat.user.isReal,
                    isOnline: chat.user.isOnline,
                    lastActive: chat.user.lastActive,
                    lastOnline: chat.user.lastOnline,
                  });
                }
              }
            }

            const matchedUsers = [...mergedUsersMap.values()];

            if (
              isSearchingRemote &&
              matchedUsers.length === 0 &&
              matchedGroups.length === 0
            ) {
              return (
                <p className="text-ig-body text-[var(--ig-secondary-text)] text-center py-8">
                  Đang tìm kiếm...
                </p>
              );
            }

            if (matchedGroups.length === 0 && matchedUsers.length === 0) {
              return (
                <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
                  <p className="text-[var(--ig-primary-text)] font-medium">
                    Không tìm thấy kết quả nào
                  </p>
                  <p className="text-[var(--ig-secondary-text)] text-ig-body mt-1">
                    Thử tìm kiếm với tên hoặc tên người dùng khác.
                  </p>
                </div>
              );
            }

            return (
              <>
                {matchedGroups.length > 0 && (
                  <div>
                    <div className={styles.searchSectionTitle}>Nhóm</div>
                    {matchedGroups.map((group) => (
                      <button
                        key={`search-group:${group._id}`}
                        type="button"
                        className={styles.searchResultRow}
                        onClick={() => {
                          onSelectGroup?.(group._id);
                          exitSearchMode();
                        }}
                      >
                        <GroupAvatar
                          members={group.members.filter(
                            (m) => m._id !== currentUserIdRef.current,
                          )}
                          size={56}
                          label={group.name}
                        />
                        <span className={styles.searchResultMeta}>
                          <strong>{group.name}</strong>
                          <span>{group.members.length} thành viên</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {matchedUsers.length > 0 && (
                  <div>
                    {normalizedQuery && (
                      <div className={styles.searchSectionTitle}>
                        Tài khoản khác
                      </div>
                    )}
                    {matchedUsers.map((u) => {
                      const displayName = u.fullName?.trim() || u.username;
                      return (
                        <button
                          key={`search-user:${u._id}`}
                          type="button"
                          className={styles.searchResultRow}
                          onClick={() => {
                            const userObj: ExtendedUser = {
                              _id: u._id,
                              id: u._id,
                              username: u.username,
                              fullName: displayName,
                              profilePicture: u.profilePicture || "",
                              checkMark: Boolean(u.checkMark),
                              isOnline: Boolean(u.isOnline),
                              lastActive: u.lastActive || "",
                              lastOnline: u.lastOnline || "",
                              email: "",
                              phoneNumber: 0,
                              bio: u.bio || "",
                              followers: [],
                              following: [],
                              isPrivate: false,
                              authType: "local",
                              createdAt: "",
                              updatedAt: "",
                            };
                            handleUserClick(userObj as User);
                            exitSearchMode();
                          }}
                        >
                          <span className={styles.searchResultAvatar}>
                            {u.profilePicture ? (
                              <Image
                                src={u.profilePicture}
                                alt={displayName}
                                fill
                                sizes="56px"
                                className="object-cover"
                              />
                            ) : (
                              <span className="text-ig-title font-semibold text-[var(--ig-primary-text)]">
                                {displayName.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </span>
                          <span className={styles.searchResultMeta}>
                            <strong>{displayName}</strong>
                            <span>{u.username}</span>
                            {u.bio && <small>{u.bio}</small>}
                          </span>
                        </button>
                      );
                    })}
                    {isLoadingMoreSearch && (
                      <p className="text-ig-meta text-[var(--ig-secondary-text)] text-center py-3">
                        Đang tải thêm...
                      </p>
                    )}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : (
        <div
          className={`flex flex-col flex-1 min-h-0 overflow-hidden ${styles.chatList}`}
        >
          <div
            className={`flex px-4 pb-2 flex-shrink-0 ${styles.inboxTabs}`}
            hidden={preview}
          >
            <button
              type="button"
              className="flex-1 py-2 px-4 mx-1 rounded-full text-ig-heading font-medium text-[var(--ig-primary-text)] transition-colors"
            >
              Tin nhắn
            </button>
            <button
              type="button"
              onClick={onCreateGroup}
              aria-label="Tạo hội thoại nhóm"
              className="py-2 px-3 rounded-full text-ig-heading font-medium text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)] transition-colors inline-flex items-center gap-1.5"
            >
              <CreateGroupIcon size={20} />
              <span>Tạo nhóm</span>
            </button>
          </div>

          <div
            className={`flex-1 overflow-y-auto py-1 ${styles.chatListScroll}`}
            onScroll={(event) => {
              const list = event.currentTarget;
              if (list.scrollHeight - list.scrollTop - list.clientHeight < 160)
                void loadMoreInbox();
            }}
            style={{
              scrollbarWidth: "thin",
              scrollbarColor: "var(--ig-scroll-thumb) transparent",
            }}
          >
            {(inbox.error || groupError) && (
              <p role="alert" className="text-[#ed4956] text-ig-meta p-2">
                {inbox.error || groupError}{" "}
                <button
                  type="button"
                  disabled={inbox.loading}
                  onClick={() => {
                    if (inbox.owner) void loadInbox(inbox.owner, true);
                  }}
                >
                  Thử lại
                </button>
              </p>
            )}
            {conversations.map((entry) => {
              if (entry.kind === "group") {
                const { group } = entry;
                return (
                  <button
                    type="button"
                    key={`group:${group._id}`}
                    onClick={() => onSelectGroup?.(group._id)}
                    className={`${styles.chatRow} flex items-center text-left w-full ${selectedGroupId === group._id ? styles.chatSelected : ""}`}
                  >
                    <span className="mr-3">
                      <GroupAvatar
                        members={group.members.filter(
                          (m) => m._id !== currentUserIdRef.current,
                        )}
                        size={56}
                        label={group.name}
                      />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate font-medium text-[var(--ig-primary-text)]">
                        {group.name}
                      </span>
                      <span
                        className={`flex items-center justify-between gap-2 ${preview ? styles.miniMeta : ""}`}
                      >
                        <span className="truncate text-ig-body text-[var(--ig-secondary-text)]">
                          {group.lastMessage
                            ? group.lastMessage.type === "system"
                              ? group.lastMessage.text
                              : `${group.lastMessage.sender._id === currentUserIdRef.current ? "Bạn: " : ""}${group.lastMessage.isRecalled ? "Tin nhắn đã được thu hồi" : group.lastMessage.call ? callLabel(group.lastMessage.call) : group.lastMessage.text || "Tệp đính kèm"}`
                            : `${group.members.length} thành viên`}
                        </span>
                        {group.lastMessage && (
                          <time
                            dateTime={group.lastMessage.createdAt}
                            className="text-ig-meta text-[var(--ig-secondary-text)] flex-shrink-0"
                          >
                            {preview && "· "}
                            {formatTime(group.lastMessage.createdAt)}
                          </time>
                        )}
                      </span>
                    </span>
                    {group.unreadCount > 0 && (
                      <span
                        aria-label={`${group.unreadCount} tin chưa đọc`}
                        className="bg-[#4a5df9] text-white rounded-full px-2 py-0.5 text-ig-meta font-semibold ml-2"
                      >
                        {group.unreadCount}
                      </span>
                    )}
                  </button>
                );
              }
              const { chat } = entry;
              if (!chat.user) return null;
              const isSelf = Boolean(
                currentUserIdRef.current &&
                chat.user._id === currentUserIdRef.current,
              );
              const isChatSelected =
                selectedUser &&
                !selectedGroupId &&
                selectedUser._id === chat.user._id;
              const isOnline = !isSelf && isUserOnline(chat.user._id);
              const hasUnreadMessage =
                !isSelf &&
                chat.lastMessage &&
                !chat.lastMessage.isOwnMessage &&
                !chat.lastMessage.isRead;
              const userFromList = availableUsers.find(
                (u) =>
                  u._id === chat.user._id || u.username === chat.user.username,
              );
              const hasStory = Boolean(
                chat.user.hasStory || userFromList?.hasStory,
              );
              const hasViewedStories = Boolean(
                chat.user.hasViewedStories ?? userFromList?.hasViewedStories,
              );

              return (
                <div
                  key={`direct:${chat.user._id}`}
                  onClick={() => handleChatClick(chat)}
                  className={`${styles.chatRow} flex items-center cursor-pointer ${isChatSelected ? styles.chatSelected : ""}`}
                >
                  <div className="w-12 h-12 rounded-full mr-3 relative flex-shrink-0">
                    {hasStory ? (
                      <StoryAvatar
                        author={chat.user}
                        hasStories={true}
                        hasViewed={hasViewedStories}
                        variant="messenger"
                        size="large"
                        showUsername={false}
                        initialIndex={0}
                      />
                    ) : chat.user.profilePicture ? (
                      <Image
                        src={chat.user.profilePicture}
                        alt={chat.user.username}
                        fill
                        className="rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-semibold text-ig-title rounded-full">
                        {chat.user.username.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <OnlineIndicator
                      isOnline={isOnline}
                      className={styles.onlineIndicator}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <p className="truncate text-ig-heading text-[var(--ig-primary-text)]">
                        {chat.user.nickname?.trim() ||
                          chat.user.fullName?.trim() ||
                          userFromList?.fullName?.trim() ||
                          chat.user.username}
                      </p>
                      {chat.user.checkMark && (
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
                      {isSelf && (
                        <span className="text-ig-meta font-normal text-[#708dff] shrink-0">
                          (Bạn)
                        </span>
                      )}
                    </div>

                    <div
                      className={`flex items-center justify-between ${preview ? styles.miniMeta : ""}`}
                    >
                      <span
                        className={`text-ig-body truncate flex-1 mr-2 ${
                          hasUnreadMessage
                            ? "text-[var(--ig-primary-text)] font-medium"
                            : "text-[var(--ig-secondary-text)]"
                        }`}
                      >
                        {formatMessage(chat)}
                      </span>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-ig-meta text-[var(--ig-secondary-text)]">
                          {preview && chat.lastMessage && "· "}
                          {chat.lastMessage
                            ? formatTime(chat.lastMessage.createdAt)
                            : ""}
                        </span>
                        {hasUnreadMessage && (
                          <div className="w-2 h-2 bg-[#4a5df9] rounded-full" />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredAvailableUsers.length > 0 && (
              <>
                {searchQuery && conversations.length === 0 && (
                  <hr className="border-[var(--ig-separator)] my-2" />
                )}
                {filteredAvailableUsers.map((user) => {
                  const isSelf = Boolean(
                    user.isSelf ||
                    (currentUserIdRef.current &&
                      user._id === currentUserIdRef.current),
                  );
                  const isChatSelected =
                    selectedUser &&
                    !selectedGroupId &&
                    selectedUser._id === user._id;
                  const isOnline = isUserOnline(user._id);
                  const hasStory = user.hasStory === true;
                  return (
                    <div
                      key={user._id}
                      className={`${styles.chatRow} flex items-center cursor-pointer ${isChatSelected ? styles.chatSelected : ""}`}
                      onClick={() => handleUserClick(user)}
                    >
                      <div className="w-12 h-12 rounded-full mr-3 relative flex-shrink-0">
                        {hasStory ? (
                          <StoryAvatar
                            author={user}
                            hasStories={true}
                            hasViewed={Boolean(user.hasViewedStories)}
                            variant="messenger"
                            size="small"
                            showUsername={false}
                            initialIndex={0}
                          />
                        ) : user.profilePicture ? (
                          <Image
                            src={user.profilePicture}
                            alt={user.username}
                            fill
                            className="rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-semibold text-ig-title rounded-full">
                            {user.username.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <OnlineIndicator
                          isOnline={isOnline}
                          className={styles.onlineIndicator}
                        />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1 mb-0.5">
                          <p className="text-ig-heading text-[var(--ig-primary-text)] truncate font-medium">
                            {user.fullName?.trim() || user.username}
                          </p>
                          {user.checkMark && (
                            <Image
                              src="/icons/checkMark/checkMark.png"
                              alt="check mark"
                              width={14}
                              height={14}
                              className={styles.checkMark}
                              style={{ objectFit: "contain" }}
                            />
                          )}
                          {isSelf && (
                            <span className="text-ig-meta font-normal text-[#708dff] shrink-0">
                              (Bạn)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-ig-body text-[var(--ig-secondary-text)]">
                            {isSelf
                              ? "Nhắn tin cho chính bạn"
                              : "Nhấn để bắt đầu trò chuyện"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            {inbox.hasMore && (
              <button
                type="button"
                className="w-full py-3 text-ig-body text-[var(--ig-secondary-text)]"
                disabled={inbox.loadingMore}
                onClick={() => {
                  void loadMoreInbox();
                }}
              >
                {inbox.loadingMore ? "Đang tải…" : "Tải thêm hội thoại"}
              </button>
            )}
            {conversations.length === 0 &&
              filteredAvailableUsers.length === 0 && (
                <ConversationEmptyState searchQuery={searchQuery} />
              )}
          </div>
        </div>
      )}
      {preview && (
        <button
          type="button"
          className={styles.miniCompose}
          onClick={onCreateGroup}
          aria-label="Tạo hội thoại nhóm"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M16 3l5 5M10 14l-1 4 4-1L22 8a2.1 2.1 0 0 0-3-3Z" />
          </svg>
        </button>
      )}
      <AccountSwitcherModal
        open={isSwitchAccountOpen}
        onClose={() => setIsSwitchAccountOpen(false)}
      />
    </div>
  );
}
