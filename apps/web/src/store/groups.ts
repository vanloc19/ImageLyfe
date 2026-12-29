import { create } from 'zustand';
import { getGroup, getGroupMessages, markGroupRead, type GroupConversation, type GroupMessage } from '@/services/GroupService';
import { getSessionUserId } from '@/utils/authSession';

type Conversation = { messages: GroupMessage[]; hasMore: boolean; nextCursor: string | null };
type State = { groups: GroupConversation[]; conversations: Record<string, Conversation>; error: string; loaded: boolean };
export const useGroupStore = create<State>(() => ({ groups: [], conversations: {}, error: '', loaded: false }));
let generation = 0;
const requests = new Map<string, Promise<void>>();
const deltas = new Map<string, Map<string, GroupMessage>>();
const floors = new Map<string, GroupMessage | null>();
const compareMessage = (a: GroupMessage, b: GroupMessage) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id);
export const updateGroup = (group: GroupConversation) => useGroupStore.setState(state => {
  const current = state.groups.find(g => g._id === group._id);
  const newer = current?.lastMessage && (!group.lastMessage || compareMessage(current.lastMessage, group.lastMessage) > 0);
  return { groups: [{ ...group, ...(newer ? { lastMessage: current.lastMessage, updatedAt: current.updatedAt, unreadCount: current.unreadCount } : {}) }, ...state.groups.filter(g => g._id !== group._id)] };
});
export function loadGroup(id: string, refresh = false) {
  if (!refresh && useGroupStore.getState().conversations[id]) return Promise.resolve();
  if (requests.has(id)) return requests.get(id)!;
  const version = generation;
  const baseline = useGroupStore.getState().conversations[id];
  const request = Promise.all([getGroup(id), getGroupMessages(id)]).then(async ([detail, first]) => {
    if (version !== generation) return;
    const latest = baseline?.messages.at(-1);
    let page = first;
    const fetched = [...first.messages];
    const visited = new Set<string>();
    while (latest && version === generation && page.hasMore && page.nextCursor && !visited.has(page.nextCursor) && page.messages.length && compareMessage(page.messages[0], latest) > 0) {
      visited.add(page.nextCursor);
      page = await getGroupMessages(id, page.nextCursor);
      fetched.push(...page.messages);
    }
    if (version !== generation) return;
    page = { ...first, messages: fetched };
    updateGroup(detail.group);
    useGroupStore.setState(state => {
      const arrived = [...(state.conversations[id]?.messages || []), ...(deltas.get(id)?.values() || [])];
      const messages = [...page.messages, ...arrived.filter(m => !page.messages.some(p => p._id === m._id))].sort(compareMessage);
      return { conversations: { ...state.conversations, [id]: { ...page, ...(baseline ? { hasMore: baseline.hasMore, nextCursor: baseline.nextCursor } : {}), messages } } };
    });
  }).finally(() => { if (requests.get(id) === request) requests.delete(id); });
  requests.set(id, request);
  return request;
}
export function receiveGroupMessage({ groupId, message }: { groupId: string; message: GroupMessage }) {
  useGroupStore.setState(state => {
    const current = state.conversations[groupId];
    const group = state.groups.find(g => g._id === groupId);
    const seen = deltas.get(groupId) || new Map<string, GroupMessage>();
    if (group && !floors.has(groupId)) floors.set(groupId, group.lastMessage || null);
    const floor = floors.get(groupId);
    const duplicate = seen.has(message._id) || current?.messages.some(m => m._id === message._id) || group?.lastMessage?._id === message._id;
    if (group) { seen.set(message._id, message); deltas.set(groupId, seen); }
    const ownId = getSessionUserId();
    const rows = message.clientKey && message.sender._id === ownId
      ? current?.messages.filter(m => m._id !== message.clientKey) : current?.messages;
    const unread = !duplicate && message.sender._id !== ownId && !message.readBy.includes(ownId || '') && (!floor || compareMessage(message, floor) > 0);
    return {
      groups: state.groups.map(row => {
        if (row._id !== groupId) return row;
        const latest = !row.lastMessage || compareMessage(message, row.lastMessage) > 0;
        return { ...row, ...(latest ? { lastMessage: message, updatedAt: message.createdAt } : {}), unreadCount: row.unreadCount + (unread ? 1 : 0) };
      }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      conversations: current ? { ...state.conversations, [groupId]: { ...current, messages: duplicate ? rows! : [...rows!, message].sort(compareMessage) } } : state.conversations,
    };
  });
}
export function receiveGroupRead({ groupId, userId, throughMessageId }: { groupId: string; userId: string; throughMessageId: string }) {
  useGroupStore.setState(state => {
    const current = state.conversations[groupId];
    const through = current?.messages.findIndex(m => m._id === throughMessageId) ?? -1;
    const cursor = current?.messages.find(m => m._id === throughMessageId) || deltas.get(groupId)?.get(throughMessageId);
    if (userId === getSessionUserId() && cursor) {
      const floor = floors.get(groupId);
      if (!floor || compareMessage(cursor, floor) > 0) floors.set(groupId, cursor);
    }
    const seen = deltas.get(groupId);
    if (cursor && seen) for (const [id, message] of seen) {
      if (compareMessage(message, cursor) <= 0 && !message.readBy.includes(userId)) seen.set(id, { ...message, readBy: [...message.readBy, userId] });
    }
    return {
      groups: userId === getSessionUserId() ? state.groups.map(group => {
        if (group._id !== groupId) return group;
        const cursor = current?.messages.find(m => m._id === throughMessageId) || deltas.get(groupId)?.get(throughMessageId);
        const remaining = cursor ? [...(deltas.get(groupId)?.values() || [])].filter(m => compareMessage(m, cursor) > 0 && m.sender._id !== userId && !m.readBy.includes(userId)).length : group.unreadCount;
        return { ...group, unreadCount: group.lastMessage?._id === throughMessageId ? 0 : remaining };
      }) : state.groups,
      conversations: current && through >= 0 ? { ...state.conversations, [groupId]: { ...current, messages: current.messages.map((m, i) => i <= through && !m.readBy.includes(userId) ? { ...m, readBy: [...m.readBy, userId] } : m) } } : state.conversations,
    };
  });
}
export function prependGroupMessages(id: string, page: Conversation) {
  useGroupStore.setState(state => {
    const current = state.conversations[id];
    return { conversations: { ...state.conversations, [id]: { ...page, messages: [...page.messages, ...(current?.messages || []).filter(m => !page.messages.some(p => p._id === m._id))] } } };
  });
}
const reading = new Map<string, string>();
export async function readGroup(id: string, messageId: string) {
  const userId = getSessionUserId();
  if (!userId || reading.get(id) === messageId) return;
  const message = useGroupStore.getState().conversations[id]?.messages.find(m => m._id === messageId);
  if (message?.readBy.includes(userId)) return;
  reading.set(id, messageId);
  const version = generation;
  try { await markGroupRead(id, messageId); if (version === generation) receiveGroupRead({ groupId: id, userId, throughMessageId: messageId }); }
  finally { if (reading.get(id) === messageId) reading.delete(id); }
}
export function removeGroup(groupId: string) {
  deltas.delete(groupId);
  floors.delete(groupId);
  requests.delete(groupId);
  useGroupStore.setState((state) => {
    const nextConversations = { ...state.conversations };
    delete nextConversations[groupId];
    return {
      groups: state.groups.filter((g) => g._id !== groupId),
      conversations: nextConversations,
    };
  });
}

export function setGroupMuted(groupId: string, muted: boolean) {
  useGroupStore.setState((state) => ({
    groups: state.groups.map((g) => (g._id === groupId ? { ...g, muted } : g)),
  }));
}

export function receiveGroupMessageRecalled({
  groupId,
  messageId,
  recalledAt,
}: {
  groupId: string;
  messageId: string;
  recalledAt?: string;
}) {
  const stamp = recalledAt || new Date().toISOString();
  const seen = deltas.get(groupId);
  if (seen?.has(messageId)) {
    const existing = seen.get(messageId)!;
    seen.set(messageId, {
      ...existing,
      text: '',
      mediaUrl: undefined,
      mediaType: undefined,
      isRecalled: true,
      recalledAt: stamp,
    });
  }
  useGroupStore.setState((state) => {
    const current = state.conversations[groupId];
    return {
      groups: state.groups.map((g) =>
        g._id === groupId && g.lastMessage?._id === messageId
          ? {
              ...g,
              lastMessage: {
                ...g.lastMessage,
                text: '',
                mediaUrl: undefined,
                mediaType: undefined,
                isRecalled: true,
                recalledAt: stamp,
              },
            }
          : g
      ),
      conversations: current
        ? {
            ...state.conversations,
            [groupId]: {
              ...current,
              messages: current.messages.map((m) =>
                m._id === messageId
                  ? {
                      ...m,
                      text: '',
                      mediaUrl: undefined,
                      mediaType: undefined,
                      isRecalled: true,
                      recalledAt: stamp,
                    }
                  : m
              ),
            },
          }
        : state.conversations,
    };
  });
}

export function addPendingGroupMessage(groupId: string, message: GroupMessage) {
  useGroupStore.setState((state) => {
    const current = state.conversations[groupId];
    if (!current) return state;
    if (current.messages.some((m) => m._id === message._id)) return state;
    return {
      conversations: {
        ...state.conversations,
        [groupId]: { ...current, messages: [...current.messages, message] },
      },
    };
  });
}

export function resolvePendingGroupMessage(
  groupId: string,
  tempId: string,
  message: GroupMessage
) {
  useGroupStore.setState((state) => {
    const current = state.conversations[groupId];
    const prevPending = current?.messages.find((m) => m._id === tempId);
    const resolved: GroupMessage = {
      ...message,
      clientKey: prevPending?.clientKey || tempId,
      mediaWidth: message.mediaWidth ?? prevPending?.mediaWidth,
      mediaHeight: message.mediaHeight ?? prevPending?.mediaHeight,
      pendingUpload: false,
    };
    const seen = deltas.get(groupId) || new Map<string, GroupMessage>();
    seen.set(resolved._id, resolved);
    deltas.set(groupId, seen);
    const nextMessages = current
      ? [
          ...current.messages.filter(
            (m) => m._id !== tempId && m._id !== resolved._id
          ),
          resolved,
        ].sort(compareMessage)
      : undefined;
    return {
      groups: state.groups
        .map((row) => {
          if (row._id !== groupId) return row;
          const latest =
            !row.lastMessage || compareMessage(resolved, row.lastMessage) > 0;
          return {
            ...row,
            ...(latest
              ? { lastMessage: resolved, updatedAt: resolved.createdAt }
              : {}),
          };
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      conversations:
        current && nextMessages
          ? {
              ...state.conversations,
              [groupId]: { ...current, messages: nextMessages },
            }
          : state.conversations,
    };
  });
}

export function removeGroupMessageLocal(groupId: string, messageId: string) {
  useGroupStore.setState((state) => {
    const current = state.conversations[groupId];
    if (!current) return state;
    const remaining = current.messages.filter((m) => m._id !== messageId);
    const nextLast = remaining[remaining.length - 1];
    return {
      groups: state.groups.map((g) =>
        g._id === groupId && g.lastMessage?._id === messageId
          ? { ...g, lastMessage: nextLast }
          : g
      ),
      conversations: {
        ...state.conversations,
        [groupId]: { ...current, messages: remaining },
      },
    };
  });
}

export function clearGroupCache() {
  generation++;
  requests.clear();
  deltas.clear();
  floors.clear();
  useGroupStore.setState({ groups: [], conversations: {}, loaded: false, error: '' });
  reading.clear();
}
