import { useRef, useState } from 'react';
import { PhoneIcon as Phone, VideoIcon as Video } from '@/components/common/ReferenceIcons';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { setInCall } from '@/store/messengerSlice';
import { socketService } from '@/libs/SocketClient';
import { User } from '@/types/User';
import { announceCallWindow, callAck } from '@/components/call/group/lifecycle';
import styles from './MessengerWorkspace.module.scss';

interface CallProps {
  userId: string;
  calleeId: string;
  ringtoneRef: React.RefObject<HTMLAudioElement | null>;
  availableUsers: User[];
}

export default function Call({ userId, calleeId }: CallProps) {
  const dispatch = useAppDispatch();
  const { inCall } = useAppSelector(state => state.messenger);
  const starting = useRef(false);
  const [error, setError] = useState('');

  const start = async (callType: 'audio' | 'video') => {
    if (starting.current || inCall) return;
    const socket = socketService.getSocket();
    if (!socket.connected) { setError('Mất kết nối. Vui lòng thử lại.'); return; }
    // Reserve in the click gesture; never depend on a popup's load event.
    const child = window.open('about:blank', 'CallWindow', 'width=1100,height=760,resizable=yes');
    if (!child) { setError('Hãy cho phép cửa sổ bật lên để gọi.'); return; }
    starting.current = true; setError(''); dispatch(setInCall(true));
    try {
      const result = await callAck<{ ok: boolean; directCallId: string }>(socket, 'callUser', { calleeId, callType });
      if (!result.directCallId) throw new Error('Máy chủ chưa tạo được cuộc gọi.');
      if (child.closed) {
        socket.emit('endCall', { directCallId: result.directCallId, to: calleeId });
        dispatch(setInCall(false)); return;
      }
      announceCallWindow(child, { directCallId: result.directCallId, peerId: calleeId });
      child.location.replace(`/call-modal?${new URLSearchParams({ userId, calleeId, callType, role: 'caller', directCallId: result.directCallId })}`);
    } catch (error) {
      child.close(); dispatch(setInCall(false));
      setError(error instanceof Error ? error.message : 'Không thể bắt đầu cuộc gọi.');
    } finally { starting.current = false; }
  };

  return <div className={styles.callControls}>
    <button onClick={() => void start('audio')} className="p-2 text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)]" title="Gọi thoại" aria-label="Gọi thoại" disabled={inCall}><Phone className="h-5 w-5" /></button>
    <button onClick={() => void start('video')} className="p-2 text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)]" title="Gọi video" aria-label="Gọi video" disabled={inCall}><Video className="h-5 w-5" /></button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
