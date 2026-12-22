"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { getAvailableUsers, type AvailableUser } from '@/services/MessengerService';
import styles from './GroupCallModal.module.scss';

export default function InvitePeople({ excluded, onInvite, onClose }: {
  excluded: string[]; max?: number; onInvite: (ids: string[]) => Promise<void>; onClose: () => void;
}) {
  const [users, setUsers] = useState<AvailableUser[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    getAvailableUsers().then(value => { if (active) setUsers(value); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; previous?.focus(); };
  }, []);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter(u => {
      if (excluded.includes(u._id)) return false;
      if (!q) return true;
      return u.username.toLowerCase().includes(q);
    });
  }, [users, excluded, query]);

  return <div className={styles.overlay} onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="invite-title" tabIndex={-1} ref={ref} className={styles.dialog} onKeyDown={e => {
      if (e.key === 'Escape' && !busy) onClose();
      if (e.key === 'Tab') {
        const nodes = ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)');
        if (!nodes?.length) return;
        if (e.shiftKey && (document.activeElement === nodes[0] || document.activeElement === ref.current)) { e.preventDefault(); nodes[nodes.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === nodes[nodes.length - 1]) { e.preventDefault(); nodes[0].focus(); }
      }
    }}>
      <h2 id="invite-title">Thêm người vào cuộc gọi</h2>
      <p>Người mới sẽ tham gia nhóm và có thể đọc lịch sử trò chuyện. Không giới hạn số người tham gia.</p>
      <input
        type="search"
        className={styles.searchInput}
        placeholder="Tìm theo tên người dùng..."
        value={query}
        onChange={e => setQuery(e.target.value)}
        aria-label="Tìm người để mời"
      />
      <div className={styles.people}>{candidates.map(u => <label key={u._id}>
        <input type="checkbox" checked={selected.includes(u._id)} disabled={busy} onChange={e => setSelected(ids => e.target.checked ? [...ids, u._id] : ids.filter(id => id !== u._id))} />
        <span>{u.username}</span>
      </label>)}</div>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button disabled={busy} onClick={onClose}>Hủy</button>
        <button disabled={busy || !selected.length} onClick={async () => {
          setBusy(true); setError('');
          try { await onInvite(selected); onClose(); } catch (e) { setError(e instanceof Error ? e.message : 'Không thể mời.'); } finally { setBusy(false); }
        }}>{busy ? 'Đang mời…' : `Mời tham gia${selected.length ? ` (${selected.length})` : ''}`}</button>
      </div>
    </div>
  </div>;
}
