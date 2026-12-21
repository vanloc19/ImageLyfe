'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useUser } from '@/hooks/useUser';
import { useAppDispatch } from '@/store/hooks';
import { store } from '@/store';
import { addMessage, markDirectMessageRecalled, resetMessagesState } from '@/store/messengerSlice';
import { loadInbox, resetInbox, useInboxStore, applyInboxDelta, markInboxRead } from '@/store/inbox';
import { prefetchInbox } from '@/store/prefetchInbox';
import { useRecentChatsStore } from '@/store/recentChatsStore';
import { usePresenceStore } from '@/store/presenceStore';
import { useGroupStore, updateGroup, receiveGroupMessage, receiveGroupRead, receiveGroupMessageRecalled, removeGroup } from '@/store/groups';
import { socketService, type MessageData } from '@/libs/SocketClient';
import type { GroupConversation, GroupMessage } from '@/services/GroupService';
import type { Message } from '@/types/User';
import { useNotification } from '@/hooks/useNotification';
import { initTabAlertAudioUnlock, playSoftNotificationChime, clearUnreadTabTitle, setUnreadTabTitle, triggerTabActivityAlert } from '@/utils/tabAlert';
import { getAccessToken, getSessionUserId, subscribeAuthSession } from '@/utils/authSession';

const getId = (value: unknown): string => typeof value === 'string' ? value
  : value && typeof value === 'object' && '_id' in value ? String(value._id) : '';

const unreadAlertLabels = new Map<string, string>();
let unreadAlertOwner: string | null = null;

// Only current-runtime message events populate this map; inbox snapshots never restore title alerts.
function syncUnreadTitle() {
  const direct = useRecentChatsStore.getState().recentChats;
  const groups = useGroupStore.getState().groups;
  for (const [key] of unreadAlertLabels) {
    const [kind, id] = key.split(':', 2);
    if (kind === 'direct') {
      const chat = direct.find(row => row.user._id === id);
      if (!chat || chat.lastMessage.isRead || chat.lastMessage.isOwnMessage || chat.lastMessage.isRecalled) unreadAlertLabels.delete(key);
    } else {
      const group = groups.find(row => row._id === id);
      if (!group || group.unreadCount === 0) unreadAlertLabels.delete(key);
    }
  }
  const labels = [...unreadAlertLabels.values()];
  setUnreadTabTitle(labels.length, labels.at(-1) || '');
}

// Subscriptions outlive the full-page and mini views; neither view fetches the inbox.
export default function InboxSync() {
  const { user } = useUser();
  const owner = user?._id;
  const popup = usePathname()?.startsWith('/call-modal');
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { notify } = useNotification();
  useEffect(() => {
    if (popup) return;
    if (!owner) {
      unreadAlertLabels.clear();
      unreadAlertOwner = null;
      clearUnreadTabTitle();
      return;
    }
    if (getSessionUserId() !== owner || !getAccessToken()) {
      unreadAlertLabels.clear();
      unreadAlertOwner = null;
      clearUnreadTabTitle();
      return;
    }
    if (unreadAlertOwner !== owner) {
      unreadAlertLabels.clear();
      unreadAlertOwner = owner;
      clearUnreadTabTitle();
    }
    initTabAlertAudioUnlock();
    const socket = socketService.getSocket();
    const active = () => getSessionUserId() === owner && useInboxStore.getState().owner === owner;
    const stopAuth = subscribeAuthSession(() => {
      if (getSessionUserId() !== owner || useInboxStore.getState().owner !== owner) {
        unreadAlertLabels.clear();
        unreadAlertOwner = null;
        clearUnreadTabTitle();
      }
    });
    const message = (raw: MessageData & { tempId?: string; mediaUrl?: string; mediaType?: Message['mediaType']; storyReply?: Message['storyReply'] }) => {
      if (!active()) return;
      const senderId = getId(raw.senderId), receiverId = getId(raw.receiverId);
      if (!raw._id || !senderId || !receiverId || (senderId !== owner && receiverId !== owner)) return;
      const own = senderId === owner, partnerId = own ? receiverId : senderId;
      const state = store.getState().messenger;
      const previous = useRecentChatsStore.getState().recentChats.find(row => row.user._id === partnerId);
      const known = state.availableUsers.find(person => person._id === partnerId);
      const populated = own ? raw.receiverId : raw.senderId;
      const identity = known || (typeof populated === 'object' ? populated : undefined) || (!own ? raw.author : undefined);
      const createdAt = raw.createdAt || new Date().toISOString();
      const seen = previous?.lastMessage._id === raw._id;
      dispatch(addMessage({ ...raw, id: raw._id, senderId, receiverId, content: raw.message || '', message: raw.message || '', createdAt, updatedAt: createdAt,
        read: own || !!raw.isRead, replyTo: typeof raw.replyTo === 'string' ? raw.replyTo : raw.replyTo?._id, partnerId }));
      useRecentChatsStore.getState().updateRecentChat({
        user: { ...previous?.user, ...identity, _id: partnerId, username: identity?.username || previous?.user.username || 'Người dùng',
          checkMark: !!(identity?.checkMark ?? previous?.user.checkMark), isOnline: !!previous?.user.isOnline,
          lastActive: String(identity?.lastActive || previous?.user.lastActive || ''), lastOnline: String(identity?.lastOnline || previous?.user.lastOnline || '') },
        lastMessage: { _id: raw._id, message: raw.message || '', senderId, isOwnMessage: own, createdAt, isRead: own || !!raw.isRead, call: raw.call, storyReply: raw.storyReply },
      });
      if (!own && !seen && !raw.isRead) {
        const senderLabel = identity?.username || previous?.user.username || 'Người dùng';
        const storyBody = raw.storyReply
          ? raw.storyReply.reaction
            ? `${senderLabel} đã thả tim tin của bạn`
            : `${senderLabel} đã trả lời tin của bạn`
          : `Bạn có tin nhắn mới từ ${senderLabel}`;
        void playSoftNotificationChime();
        unreadAlertLabels.set(`direct:${partnerId}`, `Tin nhắn từ ${senderLabel}`);
        unreadAlertOwner = owner;
        syncUnreadTitle();
        notify('Tin nhắn mới', {
          body: storyBody, icon: '/favicon.ico',
          onClick: () => router.push(`/messages?id=${encodeURIComponent(senderId)}`),
        });
      }
    };
    const updated = ({ group }: { group: GroupConversation }) => { if (active()) updateGroup(group); };
    const grouped = (value: { groupId: string; message: GroupMessage }) => {
      if (!active()) return;
      applyInboxDelta(value.groupId, () => receiveGroupMessage(value));
      if (value.message.sender._id !== owner && value.message.type !== 'system') {
        const senderLabel = value.message.sender.fullName?.trim() || value.message.sender.username || 'Nhóm';
        if (!value.message.readBy.includes(owner)) {
          void playSoftNotificationChime();
          unreadAlertLabels.delete(`group:${value.groupId}`);
          unreadAlertLabels.set(`group:${value.groupId}`, `Tin nhắn nhóm từ ${senderLabel}`);
          unreadAlertOwner = owner;
          syncUnreadTitle();
        }
        notify('Tin nhắn nhóm mới', {
          body: `${senderLabel}: ${value.message.text || 'Tệp đính kèm'}`, icon: '/favicon.ico',
          onClick: () => router.push(`/messages?groupId=${encodeURIComponent(value.groupId)}`),
        });
      }
    };
    const onNotification = () => {
      if (!active()) return;
      triggerTabActivityAlert('Thông báo mới • Imagelyfe');
      notify('Thông báo mới', { body: 'Bạn có tương tác mới trên Imagelyfe', icon: '/favicon.ico' });
    };
    const read = (value: Parameters<typeof receiveGroupRead>[0]) => {
      if (!active()) return;
      applyInboxDelta(value.groupId, () => receiveGroupRead(value));
      syncUnreadTitle();
    };
    const directRecalled = (payload: { messageId: string; senderId?: string; receiverId?: string; recalledAt?: string }) => {
      if (!active() || !payload?.messageId) return;
      const partnerId = payload.senderId === owner ? payload.receiverId : payload.senderId;
      dispatch(markDirectMessageRecalled({ messageId: payload.messageId, partnerId, recalledAt: payload.recalledAt }));
      useRecentChatsStore.getState().markLastMessageRecalled(payload.messageId);
      syncUnreadTitle();
    };
    const groupRecalled = (payload: { groupId: string; messageId: string; recalledAt?: string }) => {
      if (!active() || !payload?.groupId || !payload?.messageId) return;
      receiveGroupMessageRecalled(payload);
      syncUnreadTitle();
    };
    const groupExited = (payload: { groupId: string }) => {
      if (!active() || !payload?.groupId) return;
      removeGroup(payload.groupId);
      unreadAlertLabels.delete(`group:${payload.groupId}`);
      syncUnreadTitle();
    };
    const directRead = ({ messageId, chatUserId }: { messageId: string; chatUserId: string }) => {
      if (active()) {
        markInboxRead(messageId, chatUserId);
        syncUnreadTitle();
      }
    };
    const receipts = ({ messages }: { messages: { messageId: string }[] }) => {
      if (active()) {
        for (const item of messages) markInboxRead(item.messageId);
        syncUnreadTitle();
      }
    };
    const readBatch = ({ messageIds }: { messageIds: string[] }) => {
      if (active()) {
        for (const id of messageIds) markInboxRead(id);
        syncUnreadTitle();
      }
    };
    const onlineSnapshot = ({ userIds }: { userIds?: string[] }) => {
      if (!Array.isArray(userIds)) return;
      usePresenceStore.getState().applySnapshot(userIds);
      const onlineSet = new Set(userIds.map(String));
      const rcState = useRecentChatsStore.getState();
      if (rcState.recentChats.length > 0) {
        rcState.setRecentChats(
          rcState.recentChats.map((row) => ({
            ...row,
            user: { ...row.user, isOnline: onlineSet.has(row.user._id) },
          }))
        );
      }
    };
    const statusChange = (payload: {
      userId: string;
      status: 'online' | 'offline';
      lastActive?: string;
      lastOnline?: string;
    }) => {
      if (!payload?.userId) return;
      usePresenceStore.getState().applyStatusChange(payload);
      const rcState = useRecentChatsStore.getState();
      if (rcState.recentChats.some((row) => row.user._id === payload.userId)) {
        rcState.setRecentChats(
          rcState.recentChats.map((row) =>
            row.user._id === payload.userId
              ? {
                  ...row,
                  user: {
                    ...row.user,
                    isOnline: payload.status === 'online',
                    lastActive: payload.lastActive || row.user.lastActive,
                    lastOnline: payload.lastOnline || row.user.lastOnline,
                  },
                }
              : row
          )
        );
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && socket.connected && getSessionUserId() === owner) {
        socket.emit('presence:heartbeat', owner);
        socket.emit('requestOnlineSnapshot');
      }
    };
    const heartbeatTimer = window.setInterval(() => {
      if (socket.connected && getSessionUserId() === owner) {
        socket.emit('presence:heartbeat', owner);
      }
    }, 30000);
    let connected = socket.connected;
    const connect = () => {
      if (getSessionUserId() !== owner) return;
      socketService.registerUser(owner);
      socket.emit('requestOnlineSnapshot');
      const refresh = connected;
      void loadInbox(owner, refresh).then(() => prefetchInbox(owner, refresh));
      connected = true;
    };
    socket.on('onlineUsersSnapshot', onlineSnapshot);
    socket.on('userStatusChange', statusChange);
    document.addEventListener('visibilitychange', onVisibility);
    socket.on('receiveMessage', message); socket.on('group:updated', updated); socket.on('group:message', grouped);
    socket.on('notification:new', onNotification);
    socket.on('messageRecalled', directRecalled); socket.on('group:messageRecalled', groupRecalled);
    socket.on('group:removed', groupExited); socket.on('group:left', groupExited);
    socket.on('messagesStatusUpdate', receipts); socket.on('messagesRead', readBatch);
    socket.on('group:read', read); socket.on('updateMessageRead', directRead); socket.on('connect', connect);
    if (useInboxStore.getState().owner !== owner) {
      if (useInboxStore.getState().owner) dispatch(resetMessagesState());
      usePresenceStore.getState().resetPresence();
      resetInbox(owner);
    }
    const syncTitle = () => { if (active()) syncUnreadTitle(); };
    const stopDirect = useRecentChatsStore.subscribe((next, prev) => {
      if (next.recentChats !== prev.recentChats) syncTitle();
    });
    const stopGroups = useGroupStore.subscribe((next, prev) => {
      if (next.groups !== prev.groups) syncTitle();
    });
    void loadInbox(owner).then(() => prefetchInbox(owner));
    const unsubscribe = useInboxStore.subscribe((next, previous) => {
      if (next.owner === owner && previous.loadingMore && !next.loadingMore) void prefetchInbox(owner);
    });
    if (socket.connected) {
      socketService.registerUser(owner);
      socket.emit('requestOnlineSnapshot');
    }
    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
      stopDirect();
      stopGroups();
      stopAuth();
      socket.off('onlineUsersSnapshot', onlineSnapshot);
      socket.off('userStatusChange', statusChange);
      socket.off('receiveMessage', message); socket.off('group:updated', updated); socket.off('group:message', grouped);
      socket.off('notification:new', onNotification);
      socket.off('messageRecalled', directRecalled); socket.off('group:messageRecalled', groupRecalled);
      socket.off('group:removed', groupExited); socket.off('group:left', groupExited);
      socket.off('messagesStatusUpdate', receipts); socket.off('messagesRead', readBatch);
      socket.off('group:read', read); socket.off('updateMessageRead', directRead); socket.off('connect', connect);
    };
  }, [owner, popup, dispatch, notify, router]);
  return null;
}
