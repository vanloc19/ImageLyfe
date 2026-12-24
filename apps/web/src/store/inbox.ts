import { create } from 'zustand';
import { getInbox, type RecentChat } from '@/services/MessengerService';
import { useRecentChatsStore } from './recentChatsStore';
import { usePresenceStore } from './presenceStore';
import { clearGroupCache, useGroupStore } from './groups';

export const useInboxStore = create<{ owner: string | null; loading: boolean; ready: boolean; error: string; hasMore: boolean; nextCursor: string | null; loadingMore: boolean; recipients: RecentChat['user'][] }>(() => ({ owner: null, loading: false, ready: false, error: '', hasMore: false, nextCursor: null, loadingMore: false, recipients: [] }));
let generation = 0;
export const getInboxGeneration = () => generation;
let hydrated = false;
let request: Promise<void> | undefined;
let catchup: Promise<void> | undefined;
let moreRequest: Promise<void> | undefined;
const afterSnapshot = new Set<() => void>();

// Keep mutations made after a request started, including reads and newly created rows.
function mergeSnapshot<T extends { lastMessage?: { _id: string; createdAt: string } | null }>(rows: T[], current: T[], baseline: Map<string, T>, key: (row: T) => string): T[] {
  const merged = new Map(rows.map(row => [key(row), row]));
  for (const row of current) {
    if (baseline.get(key(row)) === row) continue;
    const remote = merged.get(key(row));
    // A local read/metadata mutation must not replace a newer server message.
    if (!remote?.lastMessage || (row.lastMessage && row.lastMessage.createdAt >= remote.lastMessage.createdAt)) merged.set(key(row), row);
  }
  return [...merged.values()];
}

export function resetInbox(owner: string | null = null) {
  generation++;
  hydrated = false;
  request = undefined;
  catchup = undefined;
  moreRequest = undefined;
  afterSnapshot.clear();
  useRecentChatsStore.getState().clearRecentChats();
  clearGroupCache();
  useInboxStore.setState({ owner, loading: false, ready: false, error: '', hasMore: false, nextCursor: null, loadingMore: false, recipients: [] });
}

export function loadInbox(owner: string, refresh = false): Promise<void> {
  if (useInboxStore.getState().owner !== owner) resetInbox(owner);
  if (request) {
    if (!refresh) return request;
    const version = generation;
    if (!catchup) {
      const queued = request.then(() => version === generation ? loadInbox(owner, true) : undefined)
        .finally(() => { if (catchup === queued) catchup = undefined; });
      catchup = queued;
    }
    return catchup;
  }
  if (useInboxStore.getState().ready && !refresh) return Promise.resolve();
  const version = generation;
  const directBefore = new Map(useRecentChatsStore.getState().recentChats.map(row => [row.user._id, row]));
  const groupsBefore = new Map(useGroupStore.getState().groups.map(row => [row._id, row]));
  useInboxStore.setState({ loading: true, error: '' });
  const pending = getInbox().then(page => {
    if (version !== generation) return;
    const direct = page.items.flatMap(row => row.kind === 'direct' ? [row.chat] : []);
    const grouped = page.items.flatMap(row => row.kind === 'group' ? [row.group] : []);
    // A refresh of page one must not discard already loaded later pages.
    const recipients = page.items.flatMap(row => row.kind === 'recipient' ? [row.user] : []);
    const retain = hydrated;
    hydrated = true;
    const directRows = retain ? [...useRecentChatsStore.getState().recentChats.filter(row => !direct.some(item => item.user._id === row.user._id)), ...direct] : direct;
    const groupRows = retain ? [...useGroupStore.getState().groups.filter(row => !grouped.some(item => item._id === row._id)), ...grouped] : grouped;
    useRecentChatsStore.getState().setRecentChats(mergeSnapshot(directRows, useRecentChatsStore.getState().recentChats, directBefore, row => row.user._id));
    usePresenceStore.getState().seedFromUsers([...direct.map(c => c.user), ...recipients]);
    useGroupStore.setState({ groups: mergeSnapshot(groupRows, useGroupStore.getState().groups, groupsBefore, row => row._id), loaded: true, error: '' });
    for (const apply of afterSnapshot) apply();
    afterSnapshot.clear();
    useInboxStore.setState({ ready: true, loading: false, error: '', hasMore: page.hasMore, nextCursor: page.nextCursor,
      recipients: retain ? [...new Map([...useInboxStore.getState().recipients, ...recipients].map(user => [user._id, user])).values()] : recipients });
  }).catch(() => {
    if (version === generation) useInboxStore.setState({ ready: true, loading: false, error: 'Không thể tải hội thoại. Dữ liệu đã có vẫn được giữ lại.' });
  }).finally(() => { if (request === pending) request = undefined; });
  request = pending;
  return pending;
}

// Replay only deltas whose group metadata is not present yet; known rows are merged by identity.
export function applyInboxDelta(groupId: string, apply: () => void) {
  const missing = !useGroupStore.getState().groups.some(group => group._id === groupId);
  apply();
  if (missing && useInboxStore.getState().loading) afterSnapshot.add(apply);
}

export function markInboxRead(messageId: string, partnerId?: string) {
  const state = useRecentChatsStore.getState();
  state.setRecentChats(state.recentChats.map(row => (!partnerId || row.user._id === partnerId) && row.lastMessage._id === messageId
    ? { ...row, lastMessage: { ...row.lastMessage, isRead: true } } : row));
}

export function loadMoreInbox(): Promise<void> {
  const state = useInboxStore.getState();
  if (moreRequest) return moreRequest;
  if (!state.owner || !state.hasMore || !state.nextCursor || state.loading) return Promise.resolve();
  const version = generation;
  const directBefore = new Map(useRecentChatsStore.getState().recentChats.map(row => [row.user._id, row]));
  const groupsBefore = new Map(useGroupStore.getState().groups.map(row => [row._id, row]));
  useInboxStore.setState({ loadingMore: true, error: '' });
  const pending = getInbox(state.nextCursor).then(page => {
    if (version !== generation) return;
    for (const row of page.items) {
      if (row.kind === 'direct') {
        const current = useRecentChatsStore.getState().recentChats.find(item => item.user._id === row.chat.user._id);
        if (!current || current === directBefore.get(row.chat.user._id)) useRecentChatsStore.getState().updateRecentChat(row.chat);
      } else if (row.kind === 'group') {
        const current = useGroupStore.getState().groups.find(item => item._id === row.group._id);
        if (!current || current === groupsBefore.get(row.group._id)) useGroupStore.setState(store => ({ groups: [...store.groups.filter(item => item._id !== row.group._id), row.group] }));
      }
    }
    useInboxStore.setState({ hasMore: page.hasMore, nextCursor: page.nextCursor,
      recipients: [...new Map([...useInboxStore.getState().recipients, ...page.items.flatMap(row => row.kind === 'recipient' ? [row.user] : [])].map(user => [user._id, user])).values()] });
  }).catch(() => { if (version === generation) useInboxStore.setState({ error: 'Không thể tải thêm hội thoại. Hãy thử lại.' }); })
    .finally(() => { if (moreRequest === pending) { moreRequest = undefined; useInboxStore.setState({ loadingMore: false }); } });
  moreRequest = pending;
  return pending;
}
