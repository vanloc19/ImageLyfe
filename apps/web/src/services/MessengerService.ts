// server/messenger.tsx
"use client";

import type { Message } from "@/types/User";
import { apiFetch, getApiBaseUrl, getUploadApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => getApiBaseUrl();

export type AvailableUser = {
  _id: string;
  username: string;
  profilePicture?: string;
};

export type RecentChat = {
  user: {
    _id: string;
    username: string;
    fullName?: string;
    nickname?: string;
    muted?: boolean;
    profilePicture?: string;
    checkMark: boolean;
    isReal?: boolean;
    recommendationScore?: number;
    isOnline: boolean;
    lastActive: string;
    lastOnline: string;
    hasStory?: boolean;
    hasViewedStories?: boolean;
  };
  lastMessage: {
    senderId: string | null;
    _id: string;
    message: string;
    isRecalled?: boolean;
    isOwnMessage: boolean;
    createdAt: string;
    isRead: boolean;
    call?: Message['call'];
    storyReply?: Message['storyReply'];
  };
};

export type ChatPreferences = {
  muted: boolean;
  nickname: string;
  isBlockedByMe: boolean;
  hasBlockedMe: boolean;
};

export type InboxPage = {
  items: ({ kind: 'direct'; chat: RecentChat } | { kind: 'group'; group: import('./GroupService').GroupConversation } | { kind: 'recipient'; user: RecentChat['user'] })[];
  hasMore: boolean;
  nextCursor: string | null;
};

export async function getInbox(before?: string): Promise<InboxPage> {
  const response = await apiFetch(
    `${getBaseUrl()}/messenger/inbox?limit=20${before ? `&before=${encodeURIComponent(before)}` : ''}`
  );
  if (!response.ok) throw new Error('Không thể tải hội thoại.');
  return response.json();
}

export const getRecentChats = async (): Promise<RecentChat[]> => {
  const response = await apiFetch(`${getBaseUrl()}/messenger/recent-chats`);
  if (!response.ok) {
    throw new Error("Không thể lấy danh sách chat gần đây");
  }
  return response.json();
};

export const getAvailableUsers = async (): Promise<AvailableUser[]> => {
  const response = await apiFetch(`${getBaseUrl()}/messenger/users`);
  if (!response.ok) {
    throw new Error("Không thể lấy danh sách người dùng");
  }
  return response.json();
};

export const getMessages = async (
  userId: string,
  page = 1,
  limit = 20
): Promise<{
  messages: Message[];
  pagination: {
    currentPage: number;
    totalMessages: number;
    hasMore: boolean;
    messagesPerPage: number;
  };
  unreadCount: number;
}> => {
  const url = `${getBaseUrl()}/messenger/messages/${userId}?page=${page}&limit=${limit}`;
  const res = await apiFetch(url);
  if (!res.ok) {
    await res.text().catch(() => "");
    throw new Error("Lỗi khi lấy tin nhắn");
  }
  return res.json();
};

export const getMessagesWithPagination = async (
  userId: string,
  before?: string,
  limit = 50,
  signal?: AbortSignal
): Promise<{
  messages: Message[];
  hasMore: boolean;
  oldestTimestamp: string | null;
  nextCursor?: string | null;
}> => {
  let url = `${getBaseUrl()}/messenger/getMessagesWithPagination/${userId}?limit=${limit}`;
  if (before) {
    url += `&before=${encodeURIComponent(before)}`;
  }

  const res = await apiFetch(url, { signal });
  if (!res.ok) {
    await res.text().catch(() => "");
    throw new Error("Lỗi khi lấy tin nhắn (infinite scroll)");
  }
  const page = await res.json();
  const id = (value: string | { _id: string }) => typeof value === 'string' ? value : value._id;
  return {
    ...page,
    messages: page.messages.map((item: Message & { isRead?: boolean }) => ({
      ...item,
      id: item._id,
      senderId: id(item.senderId),
      receiverId: id(item.receiverId),
      read: item.isRead ?? item.read ?? false,
      content: item.message || '',
      replyTo: typeof item.replyTo === 'object' && item.replyTo ? id(item.replyTo) : item.replyTo,
    })),
  };
};

export const sendMessage = async (
  receiverId: string,
  message: string,
  file?: File,
  replyTo?: string,
  storyMedia?: {
    mediaUrl: string;
    mediaType: "image" | "video";
    posterUrl?: string;
    storyId?: string;
    authorId?: string;
    authorUsername?: string;
    reaction?: boolean;
  }
): Promise<{ message: Message }> => {
  if (file) {
    const { enqueue, legacy } = await import('@/upload/engine');
    if (!legacy) return await enqueue({purpose:'message',id:`composer_${crypto.randomUUID()}`,files:[file],data:{receiverId,message,replyTo}}) as {message:Message};
    const formData = new FormData();
    formData.append("receiverId", receiverId);
    formData.append("message", message);
    if (replyTo) formData.append("replyTo", replyTo);
    formData.append("file", file);
    const response = await apiFetch(`${getUploadApiBaseUrl()}/messenger/sendMessage`, {
      method: "POST",
      body: formData,
    });
    if (!response.ok) {
      await response.text().catch(() => "");
      throw new Error("Không thể gửi tin nhắn (file)");
    }
    return response.json();
  } else {
    const response = await apiFetch(`${getBaseUrl()}/messenger/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        receiverId,
        message,
        ...(replyTo ? { replyTo } : {}),
        ...(storyMedia?.mediaUrl
          ? {
              mediaUrl: storyMedia.mediaUrl,
              mediaType: storyMedia.mediaType,
              ...(storyMedia.posterUrl ? { posterUrl: storyMedia.posterUrl } : {}),
              storyReply: {
                storyId: storyMedia.storyId || "",
                authorId: storyMedia.authorId || "",
                authorUsername: storyMedia.authorUsername || "",
                reaction: Boolean(storyMedia.reaction),
              },
            }
          : {}),
      }),
    });
    if (!response.ok) {
      throw new Error("Không thể gửi tin nhắn");
    }
    return response.json();
  }
};

export const markMessagesAsRead = async (
  messageIds: string[],
  senderId: string
): Promise<void> => {
  const response = await apiFetch(`${getBaseUrl()}/messenger/mark-as-read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageIds, senderId }),
  });

  if (!response.ok) {
    throw new Error("Không thể đánh dấu tin nhắn đã đọc");
  }
};

export const getUnreadCount = async (
  senderId: string,
  receiverId: string
): Promise<{ unreadCount: number; message: string }> => {
  const response = await apiFetch(
    `${getBaseUrl()}/messenger/unread-count/${senderId}?receiverId=${receiverId}`
  );
  if (!response.ok) {
    throw new Error("Không thể lấy số lượng tin nhắn chưa đọc");
  }
  return response.json();
};

export const deleteMessage = async (messageId: string): Promise<void> => {
  const response = await apiFetch(
    `${getBaseUrl()}/messenger/message/${messageId}`,
    { method: "DELETE" }
  );
  if (!response.ok) {
    throw new Error("Không thể xóa tin nhắn");
  }
};

export const getUserStatus = async (
  identifier: string
): Promise<{
  success: boolean;
  userId: string;
  username: string;
  status: "online" | "offline";
  lastActive: string;
  lastOnline: string;
}> => {
  const response = await apiFetch(
    `${getBaseUrl()}/messenger/status/${encodeURIComponent(identifier)}`
  );
  if (!response.ok) {
    throw new Error("Không thể kiểm tra trạng thái người dùng");
  }
  const data = await response.json();
  if (!data || !data.success) {
    throw new Error("Phản hồi trả lời khi kiểm tra trạng thái người dùng");
  }
  return data;
};

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export const createPeerConnection = async () => {
  try {
    const res = await apiFetch(`${getBaseUrl()}/ice-token`);
    if (res.ok) {
      const data = await res.json();
      const iceServers =
        Array.isArray(data?.iceServers) && data.iceServers.length > 0
          ? data.iceServers
          : FALLBACK_ICE_SERVERS;
      return {
        peer: new RTCPeerConnection({ iceServers }),
        iceData: { ...data, iceServers },
      };
    }
  } catch {
    // Fallback to public STUN servers when /api/ice-token is unavailable
  }

  return {
    peer: new RTCPeerConnection({ iceServers: FALLBACK_ICE_SERVERS }),
    iceData: { iceServers: FALLBACK_ICE_SERVERS, fallback: true },
  };
};

export type SearchMessengerUser = {
  _id: string;
  username: string;
  fullName?: string;
  profilePicture?: string;
  checkMark?: boolean;
  isReal?: boolean;
  recommendationScore?: number;
  bio?: string;
  isSelf?: boolean;
  isOnline?: boolean;
  lastActive?: string;
  lastOnline?: string;
};

export async function searchMessenger(
  q: string,
  page = 1,
  limit = 20
): Promise<{
  users: SearchMessengerUser[];
  groups: import("./GroupService").GroupConversation[];
  page?: number;
  limit?: number;
  total?: number;
  hasMore?: boolean;
}> {
  const params = new URLSearchParams({
    q,
    page: String(page),
    limit: String(limit),
  });
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/search?${params.toString()}`,
    { method: "GET" }
  );
  if (!res.ok) throw new Error("Không thể tìm kiếm hội thoại");
  return res.json();
}

export async function getChatPreferences(targetUserId: string): Promise<ChatPreferences> {
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/preferences/${encodeURIComponent(targetUserId)}`
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể tải tùy chọn trò chuyện");
  return data;
}

export async function updateChatPreferences(
  targetUserId: string,
  patch: { muted?: boolean; nickname?: string; blocked?: boolean }
): Promise<ChatPreferences> {
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/preferences/${encodeURIComponent(targetUserId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể cập nhật tùy chọn");
  return data;
}

export async function reportChatUser(
  targetUserId: string,
  reason: string,
  details = ""
): Promise<{ ok: boolean; reportId: string; message: string }> {
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/report/${encodeURIComponent(targetUserId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason, details }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể gửi báo cáo");
  return data;
}

export async function clearDirectConversation(targetUserId: string): Promise<{ ok: boolean }> {
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/conversations/${encodeURIComponent(targetUserId)}`,
    { method: "DELETE" }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể xóa đoạn chat");
  return data;
}

export async function recallDirectMessage(messageId: string): Promise<{ ok: boolean; messageId: string; recalledAt: string }> {
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/messages/${encodeURIComponent(messageId)}/recall`,
    { method: "POST" }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể thu hồi tin nhắn");
  return data;
}

export async function deleteDirectMessageForMe(messageId: string): Promise<{ ok: boolean; messageId: string }> {
  const res = await apiFetch(
    `${getBaseUrl()}/messenger/messages/${encodeURIComponent(messageId)}/me`,
    { method: "DELETE" }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể xóa tin nhắn");
  return data;
}
