"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, ExternalLink, Grid2x2, Pin, PinOff, UserPlus } from 'lucide-react';
import { PhoneIcon, VideoIcon } from '@/components/common/ReferenceIcons';
import { MicrophoneIcon } from '@/components/messenger/ComposerIcons';
import { notifyCallComplete } from './lifecycle';
import { useUser } from '@/hooks/useUser';
import { socketService } from '@/libs/SocketClient';
import { createPeerConnection } from '@/services/MessengerService';
import { startCallMedia, getVoiceAudioStream } from '@/utils/callMedia';
import { attachRemoteAudioGuard, createOutboundVoiceProcessor, type OutboundVoiceProcessor } from '@/utils/callAudioPipeline';
import { acquireActiveCallMediaLock } from '@/utils/callMediaLock';
import {
  addGroupMembers,
  getActiveGroupCall,
  getGroup,
  getGroupCallSfuToken,
  inviteGroupCall,
  type CallParticipant,
  type GroupCall as Call,
} from '@/services/GroupService';
import { Mesh, type Signal } from './call';
import { LiveKitSfuSession } from './sfu';
import InvitePeople from './InvitePeople';
import styles from './GroupCallModal.module.scss';

function hasActiveCamera(participant: CallParticipant, stream?: MediaStream): boolean {
  if (participant.videoOff || !stream) return false;
  return stream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled);
}

function getGridClass(count: number): string {
  if (count <= 1) return styles.grid1;
  if (count === 2) return styles.grid2;
  if (count <= 4) return styles.grid4;
  if (count <= 6) return styles.grid6;
  if (count <= 9) return styles.grid9;
  return styles.grid12;
}

function RemoteAudioSink({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    audio.srcObject = stream;
    const disposeGuard = attachRemoteAudioGuard(audio, stream, 0.9);
    void audio.play().catch(() => {});
    return () => {
      disposeGuard?.();
      audio.srcObject = null;
    };
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline data-call-media="true" className={styles.hiddenAudio} />;
}

function Tile({
  participant,
  stream,
  local,
  speaking = false,
  pinned = false,
  compact = false,
  onTogglePin,
}: {
  participant: CallParticipant;
  stream?: MediaStream;
  local: boolean;
  speaking?: boolean;
  pinned?: boolean;
  compact?: boolean;
  onTogglePin: (userId: string) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const cameraOn = hasActiveCamera(participant, stream);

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

  return (
    <div
      className={`${styles.tile} ${pinned ? styles.pinnedTile : ''} ${compact ? styles.compactTile : ''} ${cameraOn ? styles.cameraActive : ''} ${speaking ? styles.speakingTile : ''}`}
      onDoubleClick={() => onTogglePin(participant.user._id)}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={local}
        data-call-media="true"
        className={`${!cameraOn ? styles.hiddenVideo : ''} ${local ? styles.localVideo : ''}`}
      />
      {!cameraOn && (
        <div className={styles.avatarWrap}>
          <div className={styles.avatar}>
            {participant.user.profilePicture ? (
              <Image src={participant.user.profilePicture} alt="" width={compact ? 44 : 88} height={compact ? 44 : 88} unoptimized />
            ) : (
              participant.user.username.slice(0, 1).toUpperCase()
            )}
          </div>
        </div>
      )}
      <button
        type="button"
        className={styles.pinBtn}
        aria-label={pinned ? 'Bỏ ghim khung hình' : `Ghim ${participant.user.username}`}
        title={pinned ? 'Bỏ ghim' : 'Ghim phóng to'}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePin(participant.user._id);
        }}
      >
        {pinned ? <PinOff size={14} /> : <Pin size={14} />}
      </button>
      <span className={styles.nameBadge}>
        <span className={styles.nameText}>{participant.user.username}{local ? ' (Bạn)' : ''}</span>
        {participant.micMuted && <span className={styles.mutedTag} aria-label="Đã tắt mic">Mic tắt</span>}
      </span>
      {blocked && (
        <button
          type="button"
          className={styles.unlockAudioBtn}
          onClick={() => { void ref.current?.play().then(() => setBlocked(false)); }}
        >
          Phát âm thanh
        </button>
      )}
    </div>
  );
}

export default function GroupCall({ callId, groupId, onEnd }: { callId: string; groupId: string; onEnd: () => void }) {
  const { user } = useUser();
  const self = user?._id;
  const [call, setCall] = useState<Call | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [activeSpeakers, setActiveSpeakers] = useState<string[]>([]);
  const [transportLabel, setTransportLabel] = useState<'SFU HD' | 'P2P' | ''>('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Đang kết nối cuộc gọi…');
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(true);
  const [invite, setInvite] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const [disconnected, setDisconnected] = useState(false);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const stream = useRef<MediaStream | null>(null);
  const voiceProcessor = useRef<OutboundVoiceProcessor | null>(null);
  const rawAudioTrack = useRef<MediaStreamTrack | null>(null);
  const mesh = useRef<Mesh | null>(null);
  const sfu = useRef<LiveKitSfuSession | null>(null);
  const latestParticipantsRef = useRef<string[]>([]);
  const stop = useRef<() => void>(() => {});
  const toggling = useRef(false);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    if (disconnected) return;
    return acquireActiveCallMediaLock(`group-${callId}`);
  }, [callId, disconnected]);

  useEffect(() => {
    const check = () => setIsCompactViewport(window.innerWidth <= 700);
    check();
    window.addEventListener('resize', check, { passive: true });
    return () => window.removeEventListener('resize', check);
  }, []);

  const pushAudioTrackToTransport = useCallback(async (track: MediaStreamTrack) => {
    if (sfu.current) {
      await sfu.current.audio(track);
      return;
    }
    await mesh.current?.audio(track);
  }, []);

  const pushVideoTrackToTransport = useCallback(async (track: MediaStreamTrack) => {
    if (sfu.current) {
      await sfu.current.video(track);
      return;
    }
    await mesh.current?.video(track);
  }, []);

  const attachAudioProcessor = useCallback((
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
        if (!localStream.getAudioTracks().some(t => t === processedTrack)) localStream.addTrack(processedTrack);
        void pushAudioTrackToTransport(processedTrack).catch(() => {});
      },
      initialMuted
    );
  }, [pushAudioTrackToTransport]);

  useEffect(() => {
    if (!self) return;
    let cancelled = false;
    let joined = false;
    let attempted = false;
    let work = Promise.resolve();
    let iceServersCache: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
    const earlySignals: (Signal & { callId: string; from: string })[] = [];
    const socket = socketService.getSocket();

    const release = () => {
      cancelled = true;
      if (attempted && socket.connected) socket.emit('group:call-leave', { callId });
      attempted = false; joined = false;
      sfu.current?.close(); sfu.current = null;
      mesh.current?.close(); mesh.current = null;
      voiceProcessor.current?.dispose(); voiceProcessor.current = null;
      rawAudioTrack.current?.stop(); rawAudioTrack.current = null;
      stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
    };
    const finish = () => { release(); notifyCallComplete(callId); onEndRef.current(); };
    stop.current = finish;
    const report = (e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Không thể kết nối cuộc gọi.'); };

    const setRemoteStream = (id: string, remote: MediaStream | null) => {
      if (cancelled) return;
      setStreams(old => {
        const next = { ...old };
        if (remote) next[id] = remote;
        else delete next[id];
        return next;
      });
    };

    const activateMeshFallback = () => {
      if (cancelled || mesh.current || !stream.current) return;
      sfu.current?.close();
      sfu.current = null;
      setTransportLabel('P2P');
      mesh.current = new Mesh(
        self,
        stream.current,
        () => new RTCPeerConnection({ iceServers: iceServersCache }),
        (to, payload) => {
          socket.emit('group:call-signal', { callId, to, ...payload });
        },
        setRemoteStream,
        report
      );
      if (joined && latestParticipantsRef.current.length > 0) {
        work = work.then(async () => {
          if (!cancelled) await mesh.current?.update(latestParticipantsRef.current);
        }).catch(report);
      }
      earlySignals.splice(0).forEach(sig => {
        work = work.then(async () => {
          if (!cancelled) await mesh.current?.signal(sig.from, sig);
        }).catch(report);
      });
    };

    const update = (value: Call) => {
      if (value.callId !== callId || value.groupId !== groupId || cancelled) return;
      setCall(value);
      const ids = value.participants.map(p => p.user._id);
      latestParticipantsRef.current = ids;
      if (joined && mesh.current) {
        work = work.then(async () => { if (!cancelled) await mesh.current?.update(ids); }).catch(report);
      }
    };
    const signal = (value: Signal & { callId: string; from: string }) => {
      if (value.callId !== callId || cancelled) return;
      if (sfu.current) return;
      if (!joined || !mesh.current) { if (earlySignals.length < 256) earlySignals.push(value); return; }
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
    setError(''); setDisconnected(false); setStreams({}); setActiveSpeakers([]); setTransportLabel('');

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

        // Fetch ICE servers (for P2P fallback) and SFU provider list in parallel
        const [iceResult, sfuConfig] = await Promise.all([
          createPeerConnection().catch(() => null),
          getGroupCallSfuToken(groupId, callId).catch(() => null),
        ]);
        if (iceResult && 'iceData' in iceResult && Array.isArray(iceResult.iceData?.iceServers)) {
          iceServersCache = iceResult.iceData.iceServers;
        }
        if (iceResult && 'peer' in iceResult) iceResult.peer.close();
        if (cancelled) return;

        if (!socket.connected) throw new Error('Mất kết nối máy chủ. Hãy kết nối lại.');
        attempted = true;
        const value = await new Promise<Call>((resolve, reject) => {
          socket.timeout(10000).emit('group:call-join', { callId }, (timeout: Error | null, result: { ok: boolean; call?: Call; message?: string }) => {
            if (timeout || !result?.ok || !result.call) reject(new Error(result?.message || 'Không thể tham gia cuộc gọi.'));
            else resolve(result.call);
          });
        });
        if (cancelled) { if (socket.connected) socket.emit('group:call-leave', { callId }); release(); return; }
        joined = true;
        latestParticipantsRef.current = value.participants.map(p => p.user._id);
        setCall(value);

        // Try LiveKit SFU providers in order (full HD, no downscaling), auto-fallback to P2P Mesh if unavailable/exhausted
        let sfuConnected = false;
        if (sfuConfig && Array.isArray(sfuConfig.providers) && sfuConfig.providers.length > 0) {
          const session = new LiveKitSfuSession(
            sfuConfig.providers,
            () => stream.current,
            setRemoteStream,
            (speakerIds) => { if (!cancelled) setActiveSpeakers(speakerIds); },
            (providerId) => { if (!cancelled && providerId) setTransportLabel('SFU HD'); },
            () => { if (!cancelled) activateMeshFallback(); },
          );
          sfu.current = session;
          sfuConnected = await session.connect(0);
          if (!sfuConnected && sfu.current === session) {
            session.close();
            sfu.current = null;
          }
        }

        if (!sfuConnected && !cancelled) {
          activateMeshFallback();
        }
        if (!cancelled) setStatus('Đã tham gia cuộc gọi');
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
  }, [callId, groupId, self, reconnect, attachAudioProcessor]);

  const publish = (micMuted: boolean, off: boolean) => socketService.getSocket().emit('group:call-state', { callId, micMuted, videoOff: off });
  const toggleVideo = async () => {
    if (!stream.current || toggling.current) return;
    toggling.current = true;
    const local = stream.current;
    try {
      if (!local.getVideoTracks().length) {
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        });
        if (stream.current !== local) { camera.getTracks().forEach(t => t.stop()); return; }
        const track = camera.getVideoTracks()[0];
        try {
          await pushVideoTrackToTransport(track);
          if (stream.current !== local) { camera.getTracks().forEach(t => t.stop()); return; }
          local.addTrack(track);
        } catch (e) {
          camera.getTracks().forEach(t => t.stop());
          throw e;
        }
        setVideoOff(false); publish(muted, false);
        setStreams(old => ({ ...old, [self!]: new MediaStream(local.getTracks()) }));
      } else {
        local.getVideoTracks().forEach(t => { t.enabled = videoOff; });
        setVideoOff(!videoOff); publish(muted, !videoOff);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể bật camera.'); }
    finally { toggling.current = false; }
  };

  const speakerSet = useMemo(() => new Set(activeSpeakers), [activeSpeakers]);

  // Resolve local state & prioritize active cameras + active speakers first (Facebook Messenger behavior)
  const orderedParticipants = useMemo(() => {
    const raw = (call?.participants || []).map(p =>
      p.user._id === self ? { ...p, micMuted: muted, videoOff } : p
    );
    return [...raw].sort((a, b) => {
      const aCam = hasActiveCamera(a, streams[a.user._id]) ? 1 : 0;
      const bCam = hasActiveCamera(b, streams[b.user._id]) ? 1 : 0;
      if (aCam !== bCam) return bCam - aCam;
      const aSpeak = speakerSet.has(a.user._id) ? 1 : 0;
      const bSpeak = speakerSet.has(b.user._id) ? 1 : 0;
      if (aSpeak !== bSpeak) return bSpeak - aSpeak;
      const aSelf = a.user._id === self ? 1 : 0;
      const bSelf = b.user._id === self ? 1 : 0;
      if (aSelf !== bSelf) return aSelf - bSelf;
      return 0;
    });
  }, [call?.participants, self, muted, videoOff, streams, speakerSet]);

  const activeCameraCount = useMemo(
    () => orderedParticipants.filter(p => hasActiveCamera(p, streams[p.user._id])).length,
    [orderedParticipants, streams]
  );

  const effectivePinned = useMemo(
    () => (pinnedId ? orderedParticipants.find(p => p.user._id === pinnedId) || null : null),
    [pinnedId, orderedParticipants]
  );

  const pageSize = isCompactViewport ? 6 : 12;
  const totalPages = Math.max(1, Math.ceil(orderedParticipants.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const visibleGridParticipants = useMemo(() => {
    if (effectivePinned) return [];
    const start = safePage * pageSize;
    return orderedParticipants.slice(start, start + pageSize);
  }, [effectivePinned, orderedParticipants, safePage, pageSize]);

  const stripParticipants = useMemo(() => {
    if (!effectivePinned) return [];
    return orderedParticipants.filter(p => p.user._id !== effectivePinned.user._id);
  }, [effectivePinned, orderedParticipants]);

  // Keep remote audio playing for participants on other pages in paged grid mode
  const hiddenRemoteParticipants = useMemo(() => {
    if (effectivePinned) return [];
    const visibleIds = new Set(visibleGridParticipants.map(p => p.user._id));
    return orderedParticipants.filter(
      p => p.user._id !== self && !visibleIds.has(p.user._id) && Boolean(streams[p.user._id])
    );
  }, [effectivePinned, visibleGridParticipants, orderedParticipants, self, streams]);

  const handleTogglePin = (userId: string) => {
    setPinnedId(prev => (prev === userId ? null : userId));
  };

  return (
    <main className={styles.call}>
      <header className={styles.header}>
        <div className={styles.headerMeta}>
          <div className={styles.titleRow}>
            <h1>{call?.groupName || 'Cuộc gọi nhóm'}</h1>
            {transportLabel && (
              <span className={styles.transportBadge} title="Chế độ truyền dẫn media">
                {transportLabel}
              </span>
            )}
          </div>
          <p>
            {status} · {orderedParticipants.length} người tham gia
            {activeCameraCount > 0 ? ` · ${activeCameraCount} camera bật` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {effectivePinned && (
            <button
              type="button"
              className={styles.layoutToggleBtn}
              onClick={() => setPinnedId(null)}
            >
              <Grid2x2 size={15} />
              <span>Chế độ lưới</span>
            </button>
          )}
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className={styles.layoutToggleBtn}
            style={{ textDecoration: 'none' }}
            title="Lướt app ở tab mới (giữ nguyên cuộc gọi)"
            aria-label="Mở tab mới để lướt app trong khi gọi"
          >
            <ExternalLink size={15} />
            <span>Lướt app</span>
          </a>
        </div>
      </header>

      {error && <p role="alert" className={styles.error}>{error}</p>}

      {effectivePinned ? (
        <div className={styles.spotlightStage}>
          <div className={styles.spotlightMain}>
            <Tile
              key={effectivePinned.user._id}
              participant={effectivePinned}
              stream={streams[effectivePinned.user._id]}
              local={effectivePinned.user._id === self}
              speaking={speakerSet.has(effectivePinned.user._id)}
              pinned
              onTogglePin={handleTogglePin}
            />
          </div>
          {stripParticipants.length > 0 && (
            <div className={styles.filmstrip} aria-label="Những người tham gia khác">
              {stripParticipants.map(p => (
                <Tile
                  key={p.user._id}
                  participant={p}
                  stream={streams[p.user._id]}
                  local={p.user._id === self}
                  speaking={speakerSet.has(p.user._id)}
                  compact
                  onTogglePin={handleTogglePin}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className={styles.gridStage}>
          {totalPages > 1 && safePage > 0 && (
            <button
              type="button"
              className={`${styles.pageBtn} ${styles.pagePrev}`}
              aria-label="Trang trước"
              onClick={() => setPage(p => Math.max(0, p - 1))}
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <div className={`${styles.grid} ${getGridClass(visibleGridParticipants.length)}`}>
            {visibleGridParticipants.map(p => (
              <Tile
                key={p.user._id}
                participant={p}
                stream={streams[p.user._id]}
                local={p.user._id === self}
                speaking={speakerSet.has(p.user._id)}
                onTogglePin={handleTogglePin}
              />
            ))}
          </div>
          {totalPages > 1 && safePage < totalPages - 1 && (
            <button
              type="button"
              className={`${styles.pageBtn} ${styles.pageNext}`}
              aria-label="Trang tiếp theo"
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            >
              <ChevronRight size={22} />
            </button>
          )}
          {totalPages > 1 && (
            <div className={styles.pagePill} aria-live="polite">
              Trang {safePage + 1} / {totalPages}
            </div>
          )}
        </div>
      )}

      {hiddenRemoteParticipants.map(p => (
        <RemoteAudioSink key={`audio-${p.user._id}`} stream={streams[p.user._id]} />
      ))}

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
                    await pushAudioTrackToTransport(voiceProcessor.current.getActiveTrack());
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
          <button aria-label="Thêm người" onClick={() => setInvite(true)} className={styles.inviteBtn}><UserPlus size={20} /><span>Thêm người</span></button>
        </>}
        <button className={styles.hangup} aria-label="Rời cuộc gọi" onClick={() => stop.current()}><PhoneIcon style={{ transform: 'rotate(135deg)' }} /></button>
      </div>

      {invite && <InvitePeople excluded={orderedParticipants.map(p => p.user._id)} onClose={() => setInvite(false)} onInvite={async ids => {
        const { group } = await getGroup(groupId);
        const additions = ids.filter(id => !group.members.some(m => m._id === id));
        if (additions.length) await addGroupMembers(groupId, additions);
        await inviteGroupCall(groupId, callId, ids);
      }} />}
    </main>
  );
}
