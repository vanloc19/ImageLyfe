import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import {
  getAvailableUsers,
  getMessagesWithPagination,
  getUserStatus,
} from "@/services/MessengerService";
import { Message, User } from "@/types/User";
import { MessengerState } from "@/types/Messenger";
import { createRef } from "react";

const PAGE_SIZE = 50;

let accountGeneration = 0;
const historyRequests = new Map<string, ReturnType<typeof getMessagesWithPagination>>();

interface AvailableUser {
  _id: string;
  username: string;
  fullName?: string;
  profilePicture?: string;
  checkMark?: boolean;
  lastActive?: string | number | null;
  lastOnline?: string | number | null;
  isOnline?: boolean;
  hasStory?: boolean;
  hasViewedStories?: boolean;
  isSelf?: boolean;
}

export const fetchAvailableUsers = createAsyncThunk(
  "messenger/fetchAvailableUsers",
  async (_, { rejectWithValue }) => {
    const generation = accountGeneration;
    const response = await getAvailableUsers();
    if (generation !== accountGeneration) return rejectWithValue('Account changed');
    const users: User[] = Array.isArray(response)
      ? response.map((user: AvailableUser) => ({
          id: user._id,
          _id: user._id,
          username: user.username,
          fullName: user.fullName || user.username,
          email: "",
          phoneNumber: 0,
          profilePicture: user.profilePicture || "",
          bio: "",
          followers: [],
          following: [],
          isPrivate: false,
          authType: "local",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          checkMark: user.checkMark || false,
          lastActive: user.lastActive || null,
          lastOnline: user.lastOnline || null,
          isFollowing: false,
          followersCount: 0,
          followingCount: 0,
          hasStory: user.hasStory || false,
          hasViewedStories: Boolean(user.hasViewedStories),
          isSelf: Boolean(user.isSelf),
        }))
      : [];
    return users;
  }
);

export const fetchMessages = createAsyncThunk(
  "messenger/fetchMessages",
  async (
    {
      userId,
      before,
      replace = false,
    }: {
      userId: string;
      before?: string;
      replace?: boolean;
    },
    { rejectWithValue, getState }
  ) => {
    const generation = accountGeneration;

    try {
      const key = `${generation}:${userId}:${before || ''}`;
      let request = historyRequests.get(key);
      if (!request) {
        const cached = (getState() as { messenger: MessengerState & { conversations: Record<string, ConversationCache> } }).messenger.conversations[userId];
        const latest = cached?.loaded ? cached.messages.at(-1) : undefined;
        request = (async () => {
          const first = await getMessagesWithPagination(userId, before, PAGE_SIZE);
          let page = first;
          const messages = [...first.messages];
          const visited = new Set<string>();
          // Bridge missed pages before retaining the old pagination boundary.
          while (!before && replace && latest && generation === accountGeneration && page.hasMore && page.nextCursor && !visited.has(page.nextCursor) && page.messages.length &&
            (page.messages[0].createdAt > latest.createdAt || (page.messages[0].createdAt === latest.createdAt && page.messages[0]._id > latest._id))) {
            visited.add(page.nextCursor);
            page = await getMessagesWithPagination(userId, page.nextCursor, PAGE_SIZE);
            messages.push(...page.messages);
          }
          return { ...first, messages };
        })();
        historyRequests.set(key, request);
        void request.finally(() => { if (historyRequests.get(key) === request) historyRequests.delete(key); }).catch(() => {});
      }
      const res = await request;
      if (generation !== accountGeneration) return rejectWithValue({ aborted: true, targetUserId: userId });
      return { ...res, targetUserId: userId, before, replace };
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        (err.name === "AbortError" || err.message?.includes("aborted"))
      ) {
        return rejectWithValue({ aborted: true, targetUserId: userId });
      }
      return rejectWithValue({
        aborted: false,
        targetUserId: userId,
        message: err instanceof Error ? err.message : "Lỗi khi tải tin nhắn",
      });
    }
  }
);

export const checkOnline = createAsyncThunk(
  "messenger/checkOnline",
  async (identifier: string) => {
    const response = await getUserStatus(identifier);
    return response;
  }
);

export type ConversationCache = {
  messages: Message[];
  before?: string;
  hasMore: boolean;
  loaded: boolean;
};

const initialState: MessengerState & {
  conversations: Record<string, ConversationCache>;
} = {
  availableUsers: [],
  selectedUser: null,
  messages: [],
  message: "",
  loading: false,
  loadingMore: false,
  hasMore: true,
  before: undefined,
  showMainChat: false,
  ringtoneRef: createRef<HTMLAudioElement>(),
  inCall: false,
  incoming: null,
  callHistory: [],
  userStatus: null,
  checkingStatus: false,
  timestamp: 0,
  status: "missed",
  lastFetchedUserId: undefined,
  replyTo: null,
  conversations: {},
};

function mergeOrUpdateMessage(list: Message[], newMsg: Message): Message[] {
  // Replace optimistic message when server confirms with matching tempId
  if (newMsg.tempId) {
    const tempIdx = list.findIndex(
      (m) => m.tempId === newMsg.tempId || m._id === newMsg.tempId
    );
    if (tempIdx !== -1) {
      const prev = list[tempIdx];
      const next = [...list];
      next[tempIdx] = {
        ...newMsg,
        tempId: undefined,
        clientKey: prev.clientKey || prev.tempId || prev._id,
        mediaWidth: newMsg.mediaWidth ?? prev.mediaWidth,
        mediaHeight: newMsg.mediaHeight ?? prev.mediaHeight,
      };
      return next;
    }
  }

  const existing = list.findIndex(
    (msg) =>
      (msg._id && newMsg._id && msg._id === newMsg._id) ||
      (msg.id && newMsg.id && msg.id === newMsg.id)
  );
  if (existing !== -1) {
    const prev = list[existing];
    const next = [...list];
    next[existing] = {
      ...prev,
      ...newMsg,
      read: prev.read || newMsg.read,
      clientKey: prev.clientKey || newMsg.clientKey,
      mediaWidth: newMsg.mediaWidth ?? prev.mediaWidth,
      mediaHeight: newMsg.mediaHeight ?? prev.mediaHeight,
    };
    return next;
  }
  return [...list, newMsg];
}

const messengerSlice = createSlice({
  name: "messenger",
  initialState,
  reducers: {
    setSelectedUser: (state, action: PayloadAction<User | null>) => {
      const newSelectedUser = action.payload;
      const previousSelectedUserId = state.selectedUser?._id;

      // CHỈ lưu cache cho cuộc trò chuyện trước nếu nó thực sự đã load xong
      if (
        previousSelectedUserId &&
        state.conversations[previousSelectedUserId]?.loaded
      ) {
        state.conversations[previousSelectedUserId] = {
          messages: state.messages,
          before: state.before,
          hasMore: state.hasMore,
          loaded: true,
        };
      }

      state.selectedUser = newSelectedUser;
      state.replyTo = null;

      if (newSelectedUser) {
        const cachedConversation = state.conversations[newSelectedUser._id];
        if (cachedConversation?.loaded) {
          state.messages = cachedConversation.messages;
          state.before = cachedConversation.before;
          state.hasMore = cachedConversation.hasMore;
          state.loading = false;
          state.loadingMore = false;
        } else {
          state.messages = [];
          state.before = undefined;
          state.hasMore = true;
          state.loading = false;
          state.loadingMore = false;
        }
        state.showMainChat = true;
      } else {
        state.messages = [];
        state.before = undefined;
        state.hasMore = true;
        state.loading = false;
        state.loadingMore = false;
        state.showMainChat = false;
      }
    },
    markConversationEmpty: (state, action: PayloadAction<string>) => {
      const userId = action.payload;
      if (!state.conversations[userId]?.loaded) {
        state.conversations[userId] = {
          messages: [],
          before: undefined,
          hasMore: false,
          loaded: true,
        };
      }
      if (state.selectedUser?._id === userId) {
        state.messages = state.conversations[userId].messages;
        state.before = undefined;
        state.hasMore = false;
        state.loading = false;
      }
    },
    setMessage: (state, action: PayloadAction<string>) => {
      state.message = action.payload;
    },
    addMessage: (
      state,
      action: PayloadAction<Message & { partnerId?: string }>
    ) => {
      const { partnerId: explicitPartnerId, ...newMsg } = action.payload;
      const partnerId =
        explicitPartnerId || state.selectedUser?._id || "";

      if (partnerId) {
        const cached = state.conversations[partnerId];
        if (cached?.loaded) {
          state.conversations[partnerId] = {
            ...cached,
            messages: mergeOrUpdateMessage(cached.messages, newMsg),
          };
        } else {
          state.conversations[partnerId] = {
            messages: mergeOrUpdateMessage(cached?.messages || [], newMsg),
            before: undefined,
            hasMore: true,
            loaded: false,
          };
        }
      }

      // CHỈ cập nhật state.messages nếu tin nhắn thuộc user đang mở
      if (partnerId && state.selectedUser?._id === partnerId) {
        state.messages = mergeOrUpdateMessage(state.messages, newMsg);
      }
    },
    setShowMainChat: (state, action: PayloadAction<boolean>) => {
      state.showMainChat = action.payload;
    },
    setReplyTo: (state, action: PayloadAction<string | null>) => {
      state.replyTo = action.payload;
    },
    clearReplyTo: (state, action: PayloadAction<{ partnerId: string; replyTo: string } | undefined>) => {
      if (action.payload && (state.selectedUser?._id !== action.payload.partnerId || state.replyTo !== action.payload.replyTo)) return;
      state.replyTo = null;
    },
    setInCall: (state, action: PayloadAction<boolean>) => {
      state.inCall = action.payload;
    },
    setIncoming: (
      state,
      action: PayloadAction<{
        callerId: string;
        callType: "audio" | "video";
      } | null>
    ) => {
      state.incoming = action.payload;
    },
    addCallHistory: (
      state,
      action: PayloadAction<{
        userId: string;
        callType: "audio" | "video";
        timestamp: number;
        duration?: number;
        status: "missed" | "answered" | "outgoing";
      }>
    ) => {
      state.callHistory.push(action.payload);
    },
    setMessages: (state, action: PayloadAction<Message[]>) => {
      state.messages = action.payload;
    },
    clearActiveConversation: (state) => {
      state.selectedUser = null;
      state.messages = [];
      state.before = undefined;
      state.hasMore = true;
      state.loading = false;
      state.loadingMore = false;
      state.showMainChat = false;
    },
    clearConversationMessages: (state, action: PayloadAction<string>) => {
      const targetId = action.payload;
      state.conversations[targetId] = {
        messages: [],
        before: undefined,
        hasMore: false,
        loaded: true,
      };
      if (state.selectedUser?._id === targetId) {
        state.messages = [];
        state.before = undefined;
        state.hasMore = false;
      }
    },
    markDirectMessageRecalled: (
      state,
      action: PayloadAction<{ messageId: string; partnerId?: string; recalledAt?: string }>
    ) => {
      const { messageId, partnerId, recalledAt } = action.payload;
      const patchList = (list: Message[]) =>
        list.map((m) =>
          m._id === messageId || m.id === messageId
            ? {
                ...m,
                message: "",
                content: "",
                mediaUrl: undefined,
                mediaType: undefined,
                isRecalled: true,
                recalledAt: recalledAt || new Date().toISOString(),
              }
            : m
        );
      state.messages = patchList(state.messages);
      if (partnerId && state.conversations[partnerId]) {
        state.conversations[partnerId].messages = patchList(
          state.conversations[partnerId].messages
        );
      } else {
        for (const key of Object.keys(state.conversations)) {
          state.conversations[key].messages = patchList(
            state.conversations[key].messages
          );
        }
      }
    },
    removeDirectMessageLocal: (
      state,
      action: PayloadAction<{ messageId: string; partnerId?: string }>
    ) => {
      const { messageId, partnerId } = action.payload;
      const filterList = (list: Message[]) =>
        list.filter((m) => m._id !== messageId && m.id !== messageId);
      state.messages = filterList(state.messages);
      if (partnerId && state.conversations[partnerId]) {
        state.conversations[partnerId].messages = filterList(
          state.conversations[partnerId].messages
        );
      } else {
        for (const key of Object.keys(state.conversations)) {
          state.conversations[key].messages = filterList(
            state.conversations[key].messages
          );
        }
      }
    },
    resetMessagesState: () => {
      accountGeneration++;
      historyRequests.clear();
      return { ...initialState, conversations: {} };
    },
    resetUserStatus: (state) => {
      state.userStatus = null;
      state.checkingStatus = false;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchAvailableUsers.fulfilled, (state, action) => {
        state.availableUsers = action.payload;
      })
      .addCase(fetchAvailableUsers.rejected, (state, action) => {
        if (action.payload === 'Account changed') return;
        state.availableUsers = [];
      })
      .addCase(fetchMessages.pending, (state, action) => {
        const { userId, replace } = action.meta.arg;
        if (state.selectedUser?._id !== userId) return;
        if (replace) {
          if (!state.conversations[userId]?.loaded) {
            state.loading = true;
          }
        } else {
          state.loadingMore = true;
        }
      })
      .addCase(fetchMessages.fulfilled, (state, action) => {
        const { messages, hasMore, oldestTimestamp, nextCursor, replace, targetUserId } =
          action.payload;
        const nextBefore = nextCursor === undefined ? (oldestTimestamp || undefined) : (nextCursor || undefined);

        const prevCached = state.conversations[targetUserId];
        const nextMessages = messages.reduce((list, message) => mergeOrUpdateMessage(list, message), [...(prevCached?.messages || [])])
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a._id || a.id || '').localeCompare(b._id || b.id || ''));
        const keepOlder = replace && prevCached?.loaded;

        // Luôn lưu cache đúng vào key targetUserId
        state.conversations[targetUserId] = {
          messages: nextMessages,
          before: keepOlder ? prevCached.before : nextBefore,
          hasMore: keepOlder ? prevCached.hasMore : hasMore,
          loaded: true,
        };

        // STRICT GUARD: Chỉ cập nhật UI đang hiển thị nếu vẫn đang chọn đúng user này
        if (state.selectedUser?._id === targetUserId) {
          state.messages = nextMessages;
          state.before = state.conversations[targetUserId].before;
          state.hasMore = state.conversations[targetUserId].hasMore;
          state.loading = false;
          state.loadingMore = false;
          state.lastFetchedUserId = targetUserId;
        }
      })
      .addCase(fetchMessages.rejected, (state, action) => {
        const payload = action.payload as
          | { aborted?: boolean; targetUserId?: string }
          | undefined;
        const targetUserId = payload?.targetUserId || action.meta.arg.userId;

        if (!payload?.aborted && targetUserId) {
          const prevCached = state.conversations[targetUserId];
          state.conversations[targetUserId] = {
            messages: prevCached?.messages || [],
            before: prevCached?.before,
            hasMore: prevCached?.hasMore ?? false,
            loaded: true,
          };
        }

        if (state.selectedUser?._id === targetUserId) {
          state.loading = false;
          state.loadingMore = false;
        }
      })
      .addCase(checkOnline.pending, (state) => {
        state.checkingStatus = true;
      })
      .addCase(checkOnline.fulfilled, (state, action) => {
        state.userStatus = action.payload;
        state.checkingStatus = false;
      })
      .addCase(checkOnline.rejected, (state) => {
        state.userStatus = null;
        state.checkingStatus = false;
      });
  },
});

export const {
  setSelectedUser,
  markConversationEmpty,
  setMessage,
  addMessage,
  setShowMainChat,
  setInCall,
  setIncoming,
  addCallHistory,
  clearActiveConversation,
  clearConversationMessages,
  markDirectMessageRecalled,
  removeDirectMessageLocal,
  resetMessagesState,
  resetUserStatus,
  setReplyTo,
  clearReplyTo,
  setMessages,
} = messengerSlice.actions;

export default messengerSlice.reducer;
