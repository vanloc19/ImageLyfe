import { create } from "zustand";
import { RecentChat } from "@/services/MessengerService";

interface RecentChatsState {
  recentChats: RecentChat[];
  hasLoaded: boolean;
  setRecentChats: (chats: RecentChat[]) => void;
  setHasLoaded: (loaded: boolean) => void;
  updateRecentChat: (chat: RecentChat) => void;
  updateChatUserMeta: (userId: string, patch: Partial<RecentChat["user"]>) => void;
  markLastMessageRecalled: (messageId: string) => void;
  removeRecentChat: (userId: string) => void;
  clearRecentChats: () => void;
}

export const useRecentChatsStore = create<RecentChatsState>((set) => ({
  recentChats: [],
  hasLoaded: false,
  setRecentChats: (chats) => set({ recentChats: chats, hasLoaded: true }),
  setHasLoaded: (loaded) => set({ hasLoaded: loaded }),
  updateRecentChat: (chat) =>
    set((state) => {
      const idx = state.recentChats.findIndex(
        (c) => c.user._id === chat.user._id
      );
      if (idx !== -1) {
        if (state.recentChats[idx].lastMessage.createdAt > chat.lastMessage.createdAt) return state;
        const updated = [...state.recentChats];
        updated[idx] = {
          ...chat,
          user: {
            ...state.recentChats[idx].user,
            ...chat.user,
            nickname: chat.user.nickname ?? state.recentChats[idx].user.nickname,
            muted: chat.user.muted ?? state.recentChats[idx].user.muted,
          },
          lastMessage: {
            ...chat.lastMessage,
            isRead:
              chat.lastMessage.isRead ||
              (state.recentChats[idx].lastMessage._id === chat.lastMessage._id &&
                state.recentChats[idx].lastMessage.isRead),
          },
        };
        const [item] = updated.splice(idx, 1);
        return { recentChats: [item, ...updated] };
      } else {
        return { recentChats: [chat, ...state.recentChats] };
      }
    }),
  updateChatUserMeta: (userId, patch) =>
    set((state) => ({
      recentChats: state.recentChats.map((c) =>
        c.user._id === userId ? { ...c, user: { ...c.user, ...patch } } : c
      ),
    })),
  markLastMessageRecalled: (messageId) =>
    set((state) => ({
      recentChats: state.recentChats.map((c) =>
        c.lastMessage._id === messageId
          ? {
              ...c,
              lastMessage: {
                ...c.lastMessage,
                message: "Tin nhắn đã được thu hồi",
                isRecalled: true,
              },
            }
          : c
      ),
    })),
  removeRecentChat: (userId) =>
    set((state) => ({
      recentChats: state.recentChats.filter((c) => c.user._id !== userId),
    })),
  clearRecentChats: () => set({ recentChats: [], hasLoaded: false }),
}));
