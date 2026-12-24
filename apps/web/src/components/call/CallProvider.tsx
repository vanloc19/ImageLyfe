"use client";

import { useEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { socketService } from '@/libs/SocketClient';
import { setIncoming, fetchAvailableUsers, setInCall } from '@/store/messengerSlice';
import { getUser } from '@/services/UserService';
import type { GroupCall, GroupMember } from '@/services/GroupService';
import { openGroupCall } from '@/components/call/group/call';
import IncomingCall from './IncomingCall';
import { announceCallWindow, CALL_WINDOW_OPENED, callAck, callWindowId, isMobileCallClient, openCallWindow, watchCallWindow, type CallWindowSession } from '@/components/call/group/lifecycle';
import { initTabAlertAudioUnlock, playSoftNotificationChime, startCallTabAlert, stopCallTabAlert } from '@/utils/tabAlert';
import { useNotification } from '@/hooks/useNotification';
import { acquireActiveCallMediaLock, initGlobalCallMediaGuard, pauseAllNonCallMedia } from '@/utils/callMediaLock';

type Invitation = {
  callerId: string;
  callType: 'audio' | 'video';
  caller?: GroupMember;
  callerName?: string;
  callerFullName?: string;
  callerProfilePicture?: string;
  directCallId?: string;
  call?: GroupCall;
};

export default function CallProvider({ userId }: { userId: string }) {
  const dispatch = useAppDispatch();
  const { notify, closeAll } = useNotification();
  const { availableUsers, inCall } = useAppSelector(state => state.messenger);
  const [incoming, setCurrent] = useState<Invitation | null>(null);
  const [metadata, setMetadata] = useState<GroupMember | null>(null);
  const [error, setError] = useState('');
  const [ringBlocked, setRingBlocked] = useState(false);
  const ringtone = useRef<HTMLAudioElement>(null);
  const current = useRef<Invitation | null>(null);
  const busy = useRef(false);
  const popup = useRef<Window | null>(null);
  busy.current = inCall || !!(popup.current && !popup.current.closed);
  const playRingtone = () => {
    const audio = ringtone.current;
    if (!audio || !current.current || busy.current) return;
    const invitation = current.current;
    audio.muted = false;
    audio.volume = 1;
    void audio.play().then(() => {
      if (current.current && !busy.current) setRingBlocked(false);
      else { audio.pause(); audio.currentTime = 0; }
    }).catch(() => {
      if (current.current === invitation && !busy.current) setRingBlocked(true);
    });
  };
  useEffect(() => {
    if (!incoming || !ringBlocked || inCall) return;
    const ring = () => {
      if (current.current === incoming && !busy.current) void playSoftNotificationChime();
    };
    ring();
    const timer = window.setInterval(ring, 2000);
    return () => window.clearInterval(timer);
  }, [incoming, ringBlocked, inCall]);
  const clear = () => {
    current.current = null; setCurrent(null); setMetadata(null); setError(''); setRingBlocked(false); dispatch(setIncoming(null));
    stopCallTabAlert();
    closeAll();
    if (ringtone.current) { ringtone.current.pause(); ringtone.current.currentTime = 0; }
  };
  useEffect(() => {
    if (window.location.pathname === '/call-modal') return;
    initGlobalCallMediaGuard();
  }, []);
  useEffect(() => {
    if (window.location.pathname === '/call-modal') return;
    if (!inCall && !incoming) return;
    pauseAllNonCallMedia();
    return acquireActiveCallMediaLock(`provider-${userId}-${inCall ? 'in-call' : 'ringing'}`);
  }, [inCall, incoming, userId]);
  useEffect(() => {
    if (window.location.pathname === '/call-modal') return;
    let dispose: (() => void) | undefined;
    const opened = (event: Event) => {
      const { child, session } = (event as CustomEvent<{ child: Window; session: CallWindowSession }>).detail;
      dispose?.(); popup.current = child; busy.current = true; dispatch(setInCall(true));
      dispose = watchCallWindow(child, callWindowId(session), closed => {
        if (closed) {
          const socket = socketService.getSocket();
          if ('directCallId' in session) socket.emit('endCall', { directCallId: session.directCallId, to: session.peerId });
          else socket.emit('group:call-leave', { callId: session.callId });
        }
        if (popup.current === child) { popup.current = null; busy.current = false; dispatch(setInCall(false)); }
      });
    };
    window.addEventListener(CALL_WINDOW_OPENED, opened);
    return () => { dispose?.(); window.removeEventListener(CALL_WINDOW_OPENED, opened); };
  }, [dispatch]);
  useEffect(() => { if (userId && !window.location.pathname.includes('call-modal')) dispatch(fetchAvailableUsers()); }, [dispatch, userId]);
  useEffect(() => {
    if (!userId || window.location.pathname.includes('call-modal')) return;
    initTabAlertAudioUnlock();
    const socket = socketService.ensureAuthenticatedSocket();
    if (!socket) return;
    const registerOnConnect = () => {
      socketService.registerUser(userId);
    };
    if (socket.connected) {
      registerOnConnect();
    }
    socket.on('connect', registerOnConnect);
    const receive = (data: Invitation) => {
      if (!data.callerId || !['audio', 'video'].includes(data.callType)) return;
      if (data.directCallId && current.current?.directCallId === data.directCallId) return;
      if (busy.current || current.current) {
        if (current.current?.call?.callId && current.current.call.callId === data.call?.callId) return;
        if (data.call) socket.emit('group:call-decline', { callId: data.call.callId });
        else socket.emit('rejectCall', { directCallId: data.directCallId, callerId: data.callerId, reason: 'Đang bận' });
        return;
      }
      current.current = data; setCurrent(data); setError('');
      if (!data.call) dispatch(setIncoming({ callerId: data.callerId, callType: data.callType }));
      const callerLabel =
        data.caller?.fullName?.trim() ||
        data.callerFullName?.trim() ||
        data.caller?.username ||
        data.callerName ||
        'Người dùng';
      startCallTabAlert(callerLabel, data.callType);
      notify(
        data.callType === 'video' ? 'Cuộc gọi video đến' : 'Cuộc gọi thoại đến',
        {
          body: `${callerLabel} đang gọi cho bạn`,
          icon: data.callerProfilePicture || data.caller?.profilePicture || '/favicon.ico',
        }
      );
      playRingtone();
    };
    const direct = (data: Invitation) => receive(data);
    const group = ({ call, caller }: { call: GroupCall; caller: GroupMember }) => receive({ call, caller, callerId: caller._id, callType: call.type });
    const ended = (data: { directCallId?: string; from?: string; callerId?: string; endedBy?: string }) => {
      const value = current.current;
      if (value && !value.call && (data.directCallId ? data.directCallId === value.directCallId : [data.from, data.callerId, data.endedBy].includes(value.callerId))) clear();
    };
    const groupEnded = ({ callId }: { callId: string }) => { if (current.current?.call?.callId === callId) clear(); };
    // Dismiss incoming call immediately on sibling devices of the same account once another device answers or declines
    const handledElsewhere = (data: { directCallId?: string; callId?: string; handledBySocketId?: string }) => {
      if (data.handledBySocketId && data.handledBySocketId === socket.id) return;
      const value = current.current;
      if (!value) return;
      const matchedDirect = Boolean(data.directCallId && value.directCallId === data.directCallId);
      const matchedGroup = Boolean(data.callId && value.call?.callId === data.callId);
      if (matchedDirect || matchedGroup) clear();
    };
    socket.on('incomingCall', direct); socket.on('group:call-incoming', group);
    socket.on('callEnded', ended); socket.on('group:call-ended', groupEnded);
    socket.on('callHandledElsewhere', handledElsewhere);
    const audio = ringtone.current;
    let primed = false;
    const unlock = () => {
      if (current.current) { playRingtone(); return; }
      if (!audio || primed) return;
      audio.muted = true;
      void audio.play().then(() => {
        primed = true;
        if (!current.current) { audio.pause(); audio.currentTime = 0; }
        audio.muted = false;
      }).catch(() => { audio.muted = false; });
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      socket.off('connect', registerOnConnect);
      socket.off('incomingCall', direct); socket.off('group:call-incoming', group);
      socket.off('callEnded', ended); socket.off('group:call-ended', groupEnded);
      socket.off('callHandledElsewhere', handledElsewhere);
      stopCallTabAlert();
      audio?.pause();
    };
    // Listener identity is stable; mutable refs carry current invitation/busy state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, dispatch]);
  useEffect(() => {
    if (!incoming) return;
    let active = true;
    if (!incoming.caller && !availableUsers.some(u => u._id === incoming.callerId)) {
      void getUser(incoming.callerId).then(data => { if (active && data.user) setMetadata({ _id: incoming.callerId, username: data.user.username, fullName: data.user.fullName, profilePicture: data.user.profilePicture }); }).catch(() => {});
    }
    const timer = window.setTimeout(() => {
      const socket = socketService.getSocket();
      if (incoming.call) socket.emit('group:call-decline', { callId: incoming.call.callId });
      else socket.emit('rejectCall', { directCallId: incoming.directCallId, callerId: incoming.callerId, reason: 'Không trả lời' });
      clear();
    }, 60000);
    return () => { active = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming, userId]);
  const reject = () => {
    if (!incoming) return;
    const socket = socketService.getSocket();
    if (incoming.call) socket.emit('group:call-decline', { callId: incoming.call.callId });
    else socket.emit('rejectCall', { directCallId: incoming.directCallId, callerId: incoming.callerId, reason: 'Người dùng đã từ chối cuộc gọi' });
    clear();
  };
  const accept = async () => {
    const value = current.current;
    if (!value || busy.current) return;
    const socket = socketService.getSocket();
    if (!socket.connected) { setError('Mất kết nối. Vui lòng thử lại.'); return; }
    pauseAllNonCallMedia();
    const mobile = isMobileCallClient();
    const child = value.call ? openGroupCall(value.call) : openCallWindow('about:blank', 'CallWindow');
    if (!child && !mobile) { setError('Trình duyệt đã chặn cửa sổ cuộc gọi. Hãy cho phép cửa sổ bật lên rồi thử lại.'); return; }
    busy.current = true; popup.current = child; dispatch(setInCall(true));
    if (ringtone.current) { ringtone.current.pause(); ringtone.current.currentTime = 0; }
    try {
      if (!value.call) {
        const result = await callAck<{ ok: boolean; directCallId: string }>(socket, 'acceptCall', { callerId: value.callerId, directCallId: value.directCallId });
        if (!result.directCallId) throw new Error('Cuộc gọi không còn hoạt động.');
        const targetUrl = `/call-modal?${new URLSearchParams({ userId, calleeId: value.callerId, callType: value.callType, role: 'receiver', directCallId: result.directCallId })}`;
        if (!child) {
          clear();
          window.location.assign(targetUrl);
          return;
        }
        if (child.closed || current.current !== value) {
          socket.emit('endCall', { directCallId: result.directCallId, to: value.callerId });
          child.close(); popup.current = null; busy.current = false; dispatch(setInCall(false)); clear(); return;
        }
        announceCallWindow(child, { directCallId: result.directCallId, peerId: value.callerId });
        child.location.replace(targetUrl);
      } else if (!child) {
        const groupUrl = `/call-modal?groupId=${encodeURIComponent(value.call.groupId)}&callId=${encodeURIComponent(value.call.callId)}`;
        clear();
        window.location.assign(groupUrl);
        return;
      }
      clear();
    } catch (error) {
      child?.close(); popup.current = null; busy.current = false; dispatch(setInCall(false));
      if (current.current === value) { setError(error instanceof Error ? error.message : 'Không thể nhận cuộc gọi.'); playRingtone(); }
    }
  };
  const matchedUser = availableUsers.find(u => u._id === incoming?.callerId);
  const caller: GroupMember =
    incoming?.caller ||
    matchedUser ||
    metadata || {
      _id: incoming?.callerId || '',
      username: incoming?.callerName || 'Người dùng',
      fullName: incoming?.callerFullName || incoming?.callerName || 'Người dùng',
      profilePicture: incoming?.callerProfilePicture || '',
    };
  return <><audio ref={ringtone} src="/RingTone.mp3" loop preload="auto" data-call-media="true" />{incoming && <IncomingCall caller={caller} groupName={incoming.call?.groupName} type={incoming.callType} onAccept={accept} onReject={reject} error={error} onEnableSound={ringBlocked ? playRingtone : undefined} />}</>;
}
