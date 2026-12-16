import { store } from './index';
import { fetchMessages } from './messengerSlice';
import { loadGroup, useGroupStore } from './groups';
import { useRecentChatsStore } from './recentChatsStore';
import { getInboxGeneration, useInboxStore } from './inbox';
import { getSessionUserId } from '@/utils/authSession';

let pending: { owner: string; version: number; promise: Promise<void>; rerun: boolean; refresh: boolean } | undefined;
export function prefetchInbox(owner: string, refresh = false): Promise<void> {
  const version = getInboxGeneration();
  if (pending?.owner === owner && pending.version === version) {
    pending.rerun = true;
    pending.refresh ||= refresh;
    return pending.promise;
  }
  const active = () => getInboxGeneration() === version && useInboxStore.getState().owner === owner && getSessionUserId() === owner;
  const run = { owner, version, promise: Promise.resolve(), rerun: true, refresh };
  pending = run;
  run.promise = (async () => {
    do {
      run.rerun = false;
      const refresh = run.refresh;
      run.refresh = false;
      const jobs = [
        ...useRecentChatsStore.getState().recentChats.filter(row => refresh || !store.getState().messenger.conversations[row.user._id]?.loaded)
          .map(row => () => store.dispatch(fetchMessages({ userId: row.user._id, replace: true })).unwrap()),
        ...useGroupStore.getState().groups.filter(row => refresh || !useGroupStore.getState().conversations[row._id])
          .map(row => () => loadGroup(row._id, refresh)),
      ];
      // ponytail: warm loaded inbox pages, three jobs at a time; durable replay is separate server work.
      await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
        while (active() && jobs.length) {
          try { await jobs.shift()?.(); } catch { /* Foreground opening can retry failed data. */ }
        }
      }));
    } while (active() && run.rerun);
  })().finally(() => { if (pending === run) pending = undefined; });
  return run.promise;
}
