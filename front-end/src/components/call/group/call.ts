import { announceCallWindow } from './lifecycle';
import { optimizeVoiceSdp } from '@/utils/callAudioPipeline';

export type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

type PeerState = { pc: RTCPeerConnection; candidates: RTCIceCandidateInit[]; work: Promise<void>; makingOffer: boolean };

// ponytail: six-person mesh only; use an SFU before increasing the room limit.
export class Mesh {
  private peers = new Map<string, PeerState>();
  private roster = new Set<string>();
  private closed = false;
  private releasePeer(pc: RTCPeerConnection) {
    pc.onicecandidate = null; pc.ontrack = null; pc.onconnectionstatechange = null;
    pc.oniceconnectionstatechange = null; pc.onnegotiationneeded = null;
    pc.close();
  }
  constructor(
    private self: string,
    private stream: MediaStream,
    private create: () => RTCPeerConnection,
    private send: (to: string, signal: Signal) => void,
    private onStream: (id: string, stream: MediaStream | null) => void,
    private onError: (error: unknown) => void = () => {},
  ) {}
  async update(ids: string[]) {
    if (this.closed) return;
    if (new Set(ids).size > 6) throw new Error('Cuộc gọi tối đa 6 người.');
    this.roster = new Set(ids);
    for (const [id, peer] of this.peers) {
      if (!this.roster.has(id)) {
        this.releasePeer(peer.pc); this.peers.delete(id); this.onStream(id, null);
      }
    }
    for (const id of ids) {
      if (this.closed) return;
      if (id === this.self || this.peers.has(id)) continue;
      const pc = this.create();
      const state: PeerState = { pc, candidates: [], work: Promise.resolve(), makingOffer: false };
      this.peers.set(id, state);
      this.stream.getTracks().forEach(track => pc.addTrack(track, this.stream));
      // Reserve video so an audio caller can enable camera without renegotiation.
      if (!this.stream.getVideoTracks?.().length && pc.addTransceiver) pc.addTransceiver('video', { direction: 'sendrecv' });
      pc.onicecandidate = event => { if (event.candidate) this.send(id, { candidate: event.candidate.toJSON() }); };
      const remote = new MediaStream();
      pc.ontrack = event => {
        if (!remote.getTracks().some(track => track.id === event.track.id)) remote.addTrack(event.track);
        this.onStream(id, remote);
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') this.onError(new Error('Kết nối người tham gia thất bại. Hãy kết nối lại.'));
      };
      if (this.self < id) {
        state.work = state.work.then(async () => {
          if (this.closed || this.peers.get(id) !== state) return;
          state.makingOffer = true;
          try {
            const offer = await pc.createOffer();
            if (this.closed || this.peers.get(id) !== state) return;
            const tunedOffer = offer.sdp ? { ...offer, sdp: optimizeVoiceSdp(offer.sdp) } : offer;
            await pc.setLocalDescription(tunedOffer);
            if (!this.closed && this.peers.get(id) === state) this.send(id, { description: pc.localDescription!.toJSON?.() || pc.localDescription! });
          } finally { state.makingOffer = false; }
        });
        await state.work;
      }
    }
  }
  async signal(from: string, payload: Signal) {
    const peer = this.peers.get(from);
    if (!peer || !this.roster.has(from)) return;
    peer.work = peer.work.then(async () => {
      const { pc } = peer;
      if (this.closed || this.peers.get(from) !== peer || pc.signalingState === 'closed') return;
      if (payload.description) {
        const collision = payload.description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        if (collision && this.self < from) return;
        if (collision) await pc.setLocalDescription({ type: 'rollback' });
        if (this.closed) return;
        await pc.setRemoteDescription(payload.description);
        if (this.closed) return;
        for (const candidate of peer.candidates.splice(0)) {
          if (this.closed || this.peers.get(from) !== peer) return;
          await pc.addIceCandidate(candidate);
        }
        if (payload.description.type === 'offer') {
          const answer = await pc.createAnswer();
          if (this.closed || this.peers.get(from) !== peer) return;
          const tunedAnswer = answer.sdp ? { ...answer, sdp: optimizeVoiceSdp(answer.sdp) } : answer;
          await pc.setLocalDescription(tunedAnswer);
          if (!this.closed && this.peers.get(from) === peer) this.send(from, { description: pc.localDescription!.toJSON?.() || pc.localDescription! });
        }
      }
      if (payload.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(payload.candidate);
        else if (peer.candidates.length < 256) peer.candidates.push(payload.candidate);
      }
    }).catch(error => { this.onError(error); });
    await peer.work;
  }
  async video(track: MediaStreamTrack) {
    if (this.closed) return;
    await Promise.all([...this.peers.values()].map(({ pc }) => {
      const transceiver = pc.getTransceivers().find(t => t.receiver.track.kind === 'video');
      if (!transceiver) throw new Error('Không tìm thấy kênh camera. Hãy kết nối lại.');
      return transceiver.sender.replaceTrack(track);
    }));
  }
  async audio(track: MediaStreamTrack) {
    if (this.closed) return;
    await Promise.all([...this.peers.values()].map(async ({ pc }) => {
      const transceiver = pc.getTransceivers().find(
        t => t.receiver.track.kind === 'audio' || t.sender.track?.kind === 'audio'
      );
      if (transceiver) {
        transceiver.direction = 'sendrecv';
        if (transceiver.sender.track !== track) await transceiver.sender.replaceTrack(track);
        return;
      }
      const sender = pc.getSenders().find(s => s.track?.kind === 'audio');
      if (sender && sender.track !== track) await sender.replaceTrack(track);
    }));
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const [id, { pc }] of this.peers) { this.releasePeer(pc); this.onStream(id, null); }
    this.peers.clear(); this.roster.clear();
  }
}

export function openGroupCall(call: { groupId: string; callId: string }, browser: Pick<Window, 'open'> = window) {
  const child = browser.open(`/call-modal?groupId=${encodeURIComponent(call.groupId)}&callId=${encodeURIComponent(call.callId)}`, `GroupCall-${call.callId}`, 'width=1100,height=760,resizable=yes');
  if (child && typeof window !== 'undefined') announceCallWindow(child, { callId: call.callId });
  return child;
}
