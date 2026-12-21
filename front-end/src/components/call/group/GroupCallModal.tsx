"use client";

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { PhoneIcon, VideoIcon } from '@/components/common/ReferenceIcons';
import { MicrophoneIcon } from '@/components/messenger/ComposerIcons';
import { notifyCallComplete } from './lifecycle';
import { useUser } from '@/hooks/useUser';
import { socketService } from '@/libs/SocketClient';
import { createPeerConnection } from '@/services/MessengerService';
import { startCallMedia, getVoiceAudioStream } from '@/utils/callMedia';
import { attachRemoteAudioGuard, createOutboundVoiceProcessor, type OutboundVoiceProcessor } from '@/utils/callAudioPipeline';
import { addGroupMembers, getActiveGroupCall, getGroup, inviteGroupCall, type CallParticipant, type GroupCall as Call } from '@/services/GroupService';
import { Mesh, type Signal } from './call';
import InvitePeople from './InvitePeople';
import styles from './GroupCallModal.module.scss';

function Tile({ participant, stream, local }: { participant: CallParticipant; stream?: MediaStream; local: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream || null;
    let disposeGuard: (() => void) | null = null;
    if (stream) {
      if (!local) disposeGuard = attachRemoteAudioGuard(video, stream, 0.9);
      void video.play().catch(() => setBlocked(true));
    }
    return () => {
      disposeGuard?.();
      video.srcObject = null;
    };
  }, [stream, local]);
  return <div className={styles.tile}>
    <video ref={ref} autoPlay playsInline muted={local} className={participant.videoOff ? styles.hiddenVideo : ''} />
    {(participant.videoOff || !stream) && <div className={styles.avatar}>
      {participant.user.profilePicture ? <Image src={participant.user.profilePicture} alt="" width={64} height={64} unoptimized /> : participant.user.username.slice(0, 1).toUpperCase()}
    </div>}
    <span>{participant.user.username}{local ? ' (Bạn)' : ''} {participant.micMuted && <span aria-label="Đã tắt mic">· Mic tắt</span>}</span>
    {blocked && <button onClick={() => { void ref.current?.play().then(() => setBlocked(false)); }}>Phát âm thanh</button>}
  </div>;
}

export default function GroupCall({ callId, groupId, onEnd }: { callId: string; groupId: string; onEnd: () => void }) {
  const { user } = useUser();
  const self = user?._id;
  const [call, setCall] = useState<Call | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Đang kết nối cuộc gọi…');
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(true);
  const [invite, setInvite] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const [disconnected, setDisconnected] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const voiceProcessor = useRef<OutboundVoiceProcessor | null>(null);
  const rawAudioTrack = useRef<MediaStreamTrack | null>(null);
  const mesh = useRef<Mesh | null>(null);
  const stop = useRef<() => void>(() => {});
  const toggling = useRef(false);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const attachAudioProcessor = (
    rawTrack: MediaStreamTrack,
    localStream: MediaStream,
    initialMuted: boolean,
    isStale: () => boolean
  ) => {
    rawAudioTrack.current = rawTrack;
    voiceProcessor.current?.dispose();
    voiceProcessor.current = createOutboundVoiceProcessor(
      rawTrack,
      processedTrack => {
        if (isStale() || stream.current !== localStream) return;
        localStream.getAudioTracks().forEach(t => { if (t !== processedTrack) localStream.removeTrack(t); });
        if (!localStream.getAudioTracks().includes(processedTrack)) localStream.addTrack(processedTrack);
        void mesh.current?.audio(processedTrack).catch(() => {});
      },
      initialMuted
    );
  };

  useEffect(() => {
    if (!self) return;
    let cancelled = false;
    let joined = false;
    let attempted = false;
    let work = Promise.resolve();
    const earlySignals: (Signal & { callId: string; from: string })[] = [];
    const socket = socketService.getSocket();
    const release = () => {
      cancelled = true;
      if (attempted && socket.connected) socket.emit('group:call-leave', { callId });
      attempted = false; joined = false;
      mesh.current?.close(); mesh.current = null;
      voiceProcessor.current?.dispose(); voiceProcessor.current = null;
      rawAudioTrack.current?.stop(); rawAudioTrack.current = null;
      stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
    };
    const finish = () => { release(); notifyCallComplete(callId); onEndRef.current(); };
    stop.current = finish;
    const report = (e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Không thể kết nối cuộc gọi.'); };
    const update = (value: Call) => {
      if (value.callId !== callId || value.groupId !== groupId || cancelled) return;
      setCall(value);
      if (joined) work = work.then(async () => { if (!cancelled) await mesh.current?.update(value.participants.map(p => p.user._id)); }).catch(report);
    };
    const signal = (value: Signal & { callId: string; from: string }) => {
      if (value.callId !== callId || cancelled) return;
      if (!joined) { if (earlySignals.length < 256) earlySignals.push(value); return; }
      work = work.then(async () => { if (!cancelled) await mesh.current?.signal(value.from, value); }).catch(report);
    };
    const ended = (value: { callId: string }) => { if (value.callId === callId) finish(); };
    const lost = () => { cancelled = true; release(); setDisconnected(true); setStatus('Mất kết nối. Nhấn Kết nối lại để tham gia lại.'); };
    const unload = () => { release(); notifyCallComplete(callId); };
    const updated = ({ call: value }: { call: Call }) => update(value);
    socket.on('group:call-updated', updated);
    socket.on('group:call-signal', signal);
    socket.on('group:call-ended', ended);
    socket.on('disconnect', lost);
    window.addEventListener('beforeunload', unload);
    window.addEventListener('pagehide', unload);
    setError(''); setDisconnected(false); setStreams({});
    void (async () => {
      try {
        const { call: active } = await getActiveGroupCall(groupId);
        if (!active || active.callId !== callId) throw new Error('Cuộc gọi không còn hoạt động.');
        if (cancelled) return;
        setCall(active);
        const local = new MediaStream();
        stream.current = local;
        const mediaError = await startCallMedia(local, active.type, () => cancelled);
        if (cancelled) return;
        if (mediaError) setError(mediaError);
        const hasAudio = local.getAudioTracks().length > 0;
        const hasVideo = local.getVideoTracks().length > 0;
        const initialRawAudio = local.getAudioTracks()[0];
        if (initialRawAudio) attachAudioProcessor(initialRawAudio, local, false, () => cancelled);
        stream.current = local; setVideoOff(!hasVideo); setMuted(!hasAudio);
        setStreams({ [self]: local });
        const config = await createPeerConnection();
        const iceServers = 'iceData' in config && Array.isArray(config.iceData?.iceServers)
          ? config.iceData.iceServers
          : [{ urls: 'stun:stun.l.google.com:19302' }];
        if ('peer' in config) config.peer.close();
        if (cancelled) return;
        mesh.current = new Mesh(self, local, () => new RTCPeerConnection({ iceServers }), (to, payload) => {
          socket.emit('group:call-signal', { callId, to, ...payload });
        }, (id, remote) => { if (!cancelled) setStreams(old => { const next = { ...old }; if (remote) next[id] = remote; else delete next[id]; return next; }); }, report);
        if (!socket.connected) throw new Error('Mất kết nối máy chủ. Hãy kết nối lại.');
        attempted = true;
        const value = await new Promise<Call>((resolve, reject) => {
          socket.timeout(10000).emit('group:call-join', { callId }, (timeout: Error | null, result: { ok: boolean; call?: Call; message?: string }) => {
            if (timeout || !result?.ok || !result.call) reject(new Error(result?.message || 'Không thể tham gia cuộc gọi.'));
            else resolve(result.call);
          });
        });
        if (cancelled) { if (socket.connected) socket.emit('group:call-leave', { callId }); release(); return; }
        joined = true; update(value);
        earlySignals.splice(0).forEach(signal);
        setStatus('Đã tham gia cuộc gọi');
      } catch (e) {
        if (cancelled) return;
        report(e);
        if (socket.connected) socket.emit('group:call-decline', { callId });
        release(); setDisconnected(true);
      }
    })();
    return () => {
      cancelled = true; release();
      socket.off('group:call-updated', updated); socket.off('group:call-signal', signal);
      socket.off('group:call-ended', ended); socket.off('disconnect', lost);
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener('pagehide', unload);
    };
  }, [callId, groupId, self, reconnect]);

  const publish = (micMuted: boolean, off: boolean) => socketService.getSocket().emit('group:call-state', { callId, micMuted, videoOff: off });
  const toggleVideo = async () => {
    if (!stream.current || toggling.current) return;
    toggling.current = true;
    const local = stream.current;
    try {
      if (!local.getVideoTracks().length) {
        const camera = await navigator.mediaDevices.getUserMedia({ video: true });
        if (stream.current !== local) { camera.getTracks().forEach(t => t.stop()); return; }
        const track = camera.getVideoTracks()[0];
        try { await mesh.current?.video(track); if (stream.current !== local) { camera.getTracks().forEach(t => t.stop()); return; } local.addTrack(track); } catch (e) { camera.getTracks().forEach(t => t.stop()); throw e; }
        setVideoOff(false); publish(muted, false);
        setStreams(old => ({ ...old, [self!]: new MediaStream(local.getTracks()) }));
      } else {
        local.getVideoTracks().forEach(t => { t.enabled = videoOff; });
        setVideoOff(!videoOff); publish(muted, !videoOff);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể bật camera.'); }
    finally { toggling.current = false; }
  };
  const participants = call?.participants || [];
  return <main className={styles.call}>
    <header><h1>{call?.groupName || 'Cuộc gọi nhóm'}</h1><p>{status} · {participants.length}/6</p></header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.grid}>{participants.map(p => <Tile key={p.user._id} participant={p.user._id === self ? { ...p, micMuted: muted, videoOff } : p} stream={streams[p.user._id]} local={p.user._id === self} />)}</div>
    <div className={styles.controls}>
      {disconnected ? <button onClick={() => setReconnect(n => n + 1)}>Kết nối lại</button> : <>
        <button aria-label={muted ? 'Bật mic' : 'Tắt mic'} aria-pressed={muted} onClick={async () => {
          const local = stream.current;
          if (!local) return;
          if (muted && local.getAudioTracks().length === 0) {
            try {
              const audio = await getVoiceAudioStream();
              const track = audio.getAudioTracks()[0];
              if (track) {
                local.addTrack(track);
                attachAudioProcessor(track, local, false, () => stream.current !== local);
                if (voiceProcessor.current) {
                  await mesh.current?.audio(voiceProcessor.current.getActiveTrack());
                }
              }
              setMuted(false); publish(false, videoOff);
            } catch {
              setError('Không thể bật micro.');
            }
            return;
          }
          const nextMuted = !muted;
          if (voiceProcessor.current) voiceProcessor.current.setMuted(nextMuted);
          else local.getAudioTracks().forEach(t => { t.enabled = !nextMuted; });
          setMuted(nextMuted); publish(nextMuted, videoOff);
        }}><span style={{ display: 'block', width: 24, height: 24, opacity: muted ? 0.55 : 1 }}><MicrophoneIcon /></span></button>
        <button aria-label={videoOff ? 'Bật camera' : 'Tắt camera'} aria-pressed={!videoOff} onClick={toggleVideo}><VideoIcon style={{ opacity: videoOff ? 0.55 : 1 }} /></button>
        <button aria-label="Thêm người" disabled={participants.length >= 6} onClick={() => setInvite(true)}>Thêm người</button>
      </>}
      <button className={styles.hangup} aria-label="Rời cuộc gọi" onClick={() => stop.current()}><PhoneIcon style={{ transform: 'rotate(135deg)' }} /></button>
    </div>
    {invite && <InvitePeople excluded={participants.map(p => p.user._id)} max={6 - participants.length} onClose={() => setInvite(false)} onInvite={async ids => {
      const { group } = await getGroup(groupId);
      const additions = ids.filter(id => !group.members.some(m => m._id === id));
      if (additions.length) await addGroupMembers(groupId, additions);
      await inviteGroupCall(groupId, callId, ids);
    }} />}
  </main>;
}
