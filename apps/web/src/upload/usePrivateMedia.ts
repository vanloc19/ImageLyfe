import { useEffect, useRef, useState } from 'react';
import { apiFetch, getSessionUserId } from '@/utils/authSession';
import type { Message } from '@/types/User';

const privatePath = /^\/api\/media\/private\/[\w-]+$/;

// Keep signed URLs out of message caches and discard them on account changes.
export function usePrivateMedia(messages: Message[], owner: string) {
  const paths = [...new Set(messages.flatMap(m => !m.isRecalled && m.mediaUrl && privatePath.test(m.mediaUrl) ? [m.mediaUrl] : []))].join('\n');
  const [links, setLinks] = useState<Record<string, string>>({});
  const expiresAt = useRef(new Map<string, number>());
  useEffect(() => {
    const active = new Set(paths ? paths.split('\n').map(path => owner + path) : []);
    for (const key of expiresAt.current.keys()) if (!active.has(key)) expiresAt.current.delete(key);
    setLinks(prev => Object.fromEntries(Object.entries(prev).filter(([key]) => active.has(key))));
    if (!paths || !owner) return;
    const controller = new AbortController();
    const {signal} = controller;
    const refresh = async () => {
      const queue = paths.split('\n').filter(path => (expiresAt.current.get(owner + path) ?? 0) <= Date.now());
      const load = async () => {
        while (queue.length && !signal.aborted && owner === getSessionUserId()) {
          const path = queue.shift()!;
          try {
            const response = await apiFetch(path, {signal, cache:'no-store'});
            const url = response.ok ? (await response.json()).url : '';
            if (!signal.aborted && owner === getSessionUserId()) {
              const signed = typeof url === 'string' && url.startsWith('https://') ? url : '';
              if (signed) expiresAt.current.set(owner + path, Date.now() + 12 * 60_000);
              setLinks(prev => ({...prev, [owner + path]: signed}));
            }
          } catch { if (signal.aborted) return; }
        }
      };
      await Promise.all([load(), load()]);
    };
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('online', refresh, { signal });
    return () => { controller.abort(); clearInterval(timer); };
  }, [owner, paths]);
  return messages.map(m => m.mediaUrl && privatePath.test(m.mediaUrl) ? {...m, mediaUrl: links[owner + m.mediaUrl] || ''} : m);
}
