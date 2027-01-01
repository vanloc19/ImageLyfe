import type { CallRecord } from '@/types/User';
import { apiFetch, getApiBaseUrl, getUploadApiBaseUrl } from '@/utils/authSession';

export type GroupMember = { _id: string; username: string; fullName?: string; profilePicture?: string; isOnline?: boolean; lastActive?: string | number | null; lastOnline?: string | number | null };
export type GroupMessage = {
  _id: string; conversationId: string; sender: GroupMember; text: string;
  type?: 'user' | 'system';
  isRecalled?: boolean;
  recalledAt?: string | null;
  mediaUrl?: string; mediaType?: 'image' | 'video' | 'audio' | 'file'; fileName?: string; call?: CallRecord;
  clientKey?: string;
  pendingUpload?: boolean;
  mediaWidth?: number;
  mediaHeight?: number;
  replyTo?: { _id: string; text: string; sender: GroupMember };
  readBy: string[]; createdAt: string;
};
export type GroupConversation = {
  _id: string; name: string; creator: string; members: GroupMember[];
  updatedAt: string; unreadCount: number; muted?: boolean; lastMessage?: GroupMessage;
};
export type CallParticipant = { user: GroupMember; micMuted: boolean; videoOff: boolean };
export type GroupCall = {
  callId: string; groupId: string; groupName: string; type: 'audio' | 'video';
  participants: CallParticipant[];
};
export type GroupCallSfuProvider = {
  id: string;
  kind: 'livekit';
  url: string;
  token: string;
};
export type GroupCallSfuConfig = {
  roomName: string;
  providers: GroupCallSfuProvider[];
  fallbackMode: 'mesh';
};
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const base = options.body instanceof FormData ? getUploadApiBaseUrl() : getApiBaseUrl();
  const response = await apiFetch(`${base}/messenger/groups${path}`, {
    ...options,
    headers: { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Không thể kết nối hội thoại nhóm.');
  return data;
}
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
export const getGroups = () => request<{ groups: GroupConversation[] }>('');
export const createGroup = (name: string, memberIds: string[]) => request<{ group: GroupConversation }>('', post({ name, memberIds }));
export const getGroup = (id: string, signal?: AbortSignal) => request<{ group: GroupConversation }>(`/${encodeURIComponent(id)}`, { signal });
export const renameGroup = (id: string, name: string) => request<{ group: GroupConversation }>(`/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const toggleGroupMute = (id: string, muted: boolean) => request<{ ok: true; muted: boolean }>(`/${encodeURIComponent(id)}/mute`, { method: 'PATCH', body: JSON.stringify({ muted }) });
export const addGroupMembers = (id: string, memberIds: string[]) => request<{ group: GroupConversation }>(`/${encodeURIComponent(id)}/members`, post({ memberIds }));
export const removeGroupMember = (id: string, memberId: string) => request<{ group: GroupConversation }>(`/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}`, { method: 'DELETE' });
export const leaveGroup = (id: string) => request<{ ok: true; groupId: string; deleted?: boolean }>(`/${encodeURIComponent(id)}/leave`, { method: 'POST' });
export const recallGroupMessage = (groupId: string, messageId: string) => request<{ ok: true; messageId: string; recalledAt: string }>(`/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}/recall`, { method: 'POST' });
export const deleteGroupMessageForMe = (groupId: string, messageId: string) => request<{ ok: true; messageId: string }>(`/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}/me`, { method: 'DELETE' });
export const getGroupMessages = (id: string, before?: string, signal?: AbortSignal) => request<{ messages: GroupMessage[]; hasMore: boolean; nextCursor: string | null }>(`/${encodeURIComponent(id)}/messages?limit=50${before ? `&before=${encodeURIComponent(before)}` : ''}`, { signal });
export const sendGroupMessage = async (id: string, text: string, file?: File, replyTo?: string) => {
  if (!file) return request<{ message: GroupMessage }>(`/${encodeURIComponent(id)}/messages`, post({ text, replyTo }));
  const { enqueue, legacy } = await import('@/upload/engine');
  if (!legacy) return await enqueue({purpose:'group',id:`group_temp_${crypto.randomUUID()}`,files:[file],data:{groupId:id,text,replyTo}}) as {message:GroupMessage};
  const body = new FormData(); body.set('text', text); body.set('file', file);
  if (replyTo) body.set('replyTo', replyTo);
  return request<{ message: GroupMessage }>(`/${encodeURIComponent(id)}/messages`, { method: 'POST', body });
};
export const markGroupRead = (id: string, throughMessageId: string) => request<{ ok: true }>(`/${encodeURIComponent(id)}/read`, post({ throughMessageId }));
export const startGroupCall = (id: string, type: 'audio' | 'video', inviteeIds: string[]) => request<{ call: GroupCall }>(`/${encodeURIComponent(id)}/calls`, post({ type, inviteeIds }));
export const getActiveGroupCall = (id: string) => request<{ call: GroupCall | null }>(`/${encodeURIComponent(id)}/calls/active`);
export const inviteGroupCall = (groupId: string, callId: string, memberIds: string[]) => request<{ call: GroupCall }>(`/${encodeURIComponent(groupId)}/calls/${encodeURIComponent(callId)}/invitations`, post({ memberIds }));
export const getGroupCallSfuToken = (groupId: string, callId: string) => request<GroupCallSfuConfig>(`/${encodeURIComponent(groupId)}/calls/${encodeURIComponent(callId)}/sfu-token`, post({}));
export const promoteDirectCall = (directCallId: string, name: string, memberIds: string[]) => request<{ call: GroupCall; group: GroupConversation }>('/calls/promote', post({ directCallId, name, memberIds }));
export function openGroupCall(call: GroupCall): Window | null {
  const url = `/call-modal?groupId=${encodeURIComponent(call.groupId)}&callId=${encodeURIComponent(call.callId)}`;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  return isMobile
    ? window.open(url, '_blank')
    : window.open(url, 'CallWindow', 'width=1100,height=760,resizable=yes');
}
