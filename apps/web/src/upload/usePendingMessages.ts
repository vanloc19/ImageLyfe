import { useEffect, useState } from 'react';
import type { Message } from '@/types/User';
import { useUploads } from './engine';

// Recreate only missing optimistic bubbles; never put blob URLs in persisted chat history.
export function usePendingMessages(rows: Message[], owner: string, purpose: 'message' | 'group', target?: string) {
  const jobs = useUploads(s => s.jobs);
  const pending = jobs.filter(j => j.purpose === purpose && j.ownerId === owner && target &&
    (purpose === 'group' ? j.data.groupId : j.data.receiverId) === target);
  const [urls, setUrls] = useState(new Map<string,string>());
  const ids = JSON.stringify(pending.map(j => j.id));
  useEffect(() => {
    const next = new Map<string,string>();
    const keys = new Set<string>(JSON.parse(ids));
    for (const j of useUploads.getState().jobs) {
      if (j.ownerId === owner && keys.has(j.id)) next.set(j.id, URL.createObjectURL(j.files[0]));
    }
    setUrls(next);
    return () => next.forEach(url => URL.revokeObjectURL(url));
  }, [ids, owner]);
  if (!target || !pending.length) return rows;
  const result = [...rows];
  for (const j of pending) {
    if (!urls.has(j.id) || rows.some(m => m._id === j.id || m.clientKey === j.id || m.tempId === j.id || m.clientMessageId === j.id)) continue;
    const createdAt = new Date(j.created).toISOString();
    const text = String(j.data.text ?? j.data.message ?? '');
    result.push({id:j.id, _id:j.id, clientKey:j.id, senderId:owner, receiverId:target, read:true,
      content:text, message:text, createdAt, updatedAt:createdAt, pendingUpload:true, isOwnMessage:true,
      replyTo:typeof j.data.replyTo === 'string' ? j.data.replyTo : null, mediaUrl:urls.get(j.id),
      mediaType:(/^(image|video|audio)\//.exec(j.files[0].type)?.[1]??'file') as Message['mediaType'],fileName:j.files[0].name});
  }
  return result.sort((a,b) => a.createdAt.localeCompare(b.createdAt));
}
