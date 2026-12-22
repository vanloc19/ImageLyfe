"use client";

import {
  LocalAudioTrack,
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type Participant,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import type { GroupCallSfuProvider } from "@/services/GroupService";

const FULL_HD_VIDEO_PUBLISH_OPTIONS = {
  simulcast: false,
  degradationPreference: "maintain-resolution" as const,
  videoEncoding: {
    maxBitrate: 2_500_000,
    maxFramerate: 30,
  },
};

const VOICE_AUDIO_PUBLISH_OPTIONS = {
  dtx: true,
  red: true,
  audioPreset: {
    maxBitrate: 48_000,
  },
};

export class LiveKitSfuSession {
  private room: Room | null = null;
  private activeProviderIdx = -1;
  private audioPub: LocalTrackPublication | null = null;
  private videoPub: LocalTrackPublication | null = null;
  private remoteStreams = new Map<string, MediaStream>();
  private closed = false;
  private failingOver = false;

  constructor(
    private providers: GroupCallSfuProvider[],
    private getLocalStream: () => MediaStream | null,
    private onStream: (userId: string, stream: MediaStream | null) => void,
    private onSpeakersChange: (speakerIds: string[]) => void,
    private onProviderChange: (providerId: string | null) => void,
    private onFallbackToMesh: () => void,
  ) {}

  async connect(startIdx = 0): Promise<boolean> {
    if (this.closed) return false;
    for (let idx = startIdx; idx < this.providers.length; idx += 1) {
      if (this.closed) return false;
      const provider = this.providers[idx];
      if (!provider || provider.kind !== "livekit") continue;

      const room = new Room({
        adaptiveStream: false,
        dynacast: false,
        stopLocalTrackOnUnpublish: false,
        publishDefaults: {
          ...FULL_HD_VIDEO_PUBLISH_OPTIONS,
          ...VOICE_AUDIO_PUBLISH_OPTIONS,
        },
      });

      this.bindRoomEvents(room, idx);

      try {
        await room.connect(provider.url, provider.token, {
          autoSubscribe: true,
          peerConnectionTimeout: 7000,
        });
        if (this.closed) {
          await room.disconnect();
          return false;
        }
        this.room = room;
        this.activeProviderIdx = idx;
        this.onProviderChange(provider.id);

        // Hydrate any already-connected remote participants
        for (const remote of room.remoteParticipants.values()) {
          this.syncRemoteParticipant(remote);
        }

        // Publish current local audio & video tracks at native full resolution
        await this.publishCurrentLocalTracks();
        return true;
      } catch {
        try {
          await room.disconnect();
        } catch {
          // Ignore cleanup errors on failed provider
        }
      }
    }

    this.onProviderChange(null);
    return false;
  }

  private bindRoomEvents(room: Room, providerIdx: number) {
    room.on(RoomEvent.TrackSubscribed, (_track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
      if (this.closed || this.room !== room) return;
      this.syncRemoteParticipant(participant);
    });

    room.on(RoomEvent.TrackUnsubscribed, (_track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
      if (this.closed || this.room !== room) return;
      this.syncRemoteParticipant(participant);
    });

    room.on(RoomEvent.TrackMuted, (_pub, participant: Participant) => {
      if (this.closed || this.room !== room || participant === room.localParticipant) return;
      this.syncRemoteParticipant(participant as RemoteParticipant);
    });

    room.on(RoomEvent.TrackUnmuted, (_pub, participant: Participant) => {
      if (this.closed || this.room !== room || participant === room.localParticipant) return;
      this.syncRemoteParticipant(participant as RemoteParticipant);
    });

    room.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
      if (this.closed || this.room !== room) return;
      const uid = participant.identity;
      this.remoteStreams.delete(uid);
      this.onStream(uid, null);
    });

    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      if (this.closed || this.room !== room) return;
      this.onSpeakersChange(speakers.map((s) => s.identity));
    });

    room.on(RoomEvent.Disconnected, () => {
      if (this.closed || this.room !== room || this.failingOver) return;
      void this.handleMidCallFailover(providerIdx + 1);
    });
  }

  private async handleMidCallFailover(nextIdx: number) {
    if (this.closed || this.failingOver) return;
    this.failingOver = true;
    try {
      this.clearRemoteStreams();
      this.room = null;
      this.audioPub = null;
      this.videoPub = null;

      const switched = await this.connect(nextIdx);
      if (!switched && !this.closed) {
        this.onFallbackToMesh();
      }
    } finally {
      this.failingOver = false;
    }
  }

  private syncRemoteParticipant(participant: RemoteParticipant) {
    const uid = participant.identity;
    const tracks: MediaStreamTrack[] = [];

    for (const pub of participant.trackPublications.values()) {
      const mediaTrack = pub.track?.mediaStreamTrack;
      if (mediaTrack && mediaTrack.readyState === "live") {
        tracks.push(mediaTrack);
      }
    }

    if (tracks.length === 0) {
      if (this.remoteStreams.has(uid)) {
        this.remoteStreams.delete(uid);
        this.onStream(uid, null);
      }
      return;
    }

    const stream = new MediaStream(tracks);
    this.remoteStreams.set(uid, stream);
    this.onStream(uid, stream);
  }

  private clearRemoteStreams() {
    for (const uid of this.remoteStreams.keys()) {
      this.onStream(uid, null);
    }
    this.remoteStreams.clear();
  }

  private async publishCurrentLocalTracks() {
    const local = this.getLocalStream();
    if (!local || !this.room || this.closed) return;

    const audioTrack = local.getAudioTracks()[0];
    if (audioTrack && audioTrack.readyState === "live") {
      await this.audio(audioTrack);
    }

    const videoTrack = local.getVideoTracks()[0];
    if (videoTrack && videoTrack.readyState === "live") {
      await this.video(videoTrack);
    }
  }

  async audio(track: MediaStreamTrack) {
    if (this.closed || !this.room) return;
    if (this.audioPub?.track instanceof LocalAudioTrack) {
      if (this.audioPub.track.mediaStreamTrack === track) return;
      try {
        await this.audioPub.track.replaceTrack(track, false);
        return;
      } catch {
        await this.room.localParticipant.unpublishTrack(this.audioPub.track, false).catch(() => {});
        this.audioPub = null;
      }
    }
    this.audioPub = await this.room.localParticipant.publishTrack(track, {
      ...VOICE_AUDIO_PUBLISH_OPTIONS,
      source: Track.Source.Microphone,
    });
  }

  async video(track: MediaStreamTrack) {
    if (this.closed || !this.room) return;
    if (this.videoPub?.track instanceof LocalVideoTrack) {
      if (this.videoPub.track.mediaStreamTrack === track) return;
      try {
        await this.videoPub.track.replaceTrack(track, false);
        return;
      } catch {
        await this.room.localParticipant.unpublishTrack(this.videoPub.track, false).catch(() => {});
        this.videoPub = null;
      }
    }
    this.videoPub = await this.room.localParticipant.publishTrack(track, {
      ...FULL_HD_VIDEO_PUBLISH_OPTIONS,
      source: Track.Source.Camera,
    });
  }

  getActiveProviderId(): string | null {
    if (this.activeProviderIdx < 0) return null;
    return this.providers[this.activeProviderIdx]?.id || null;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    const room = this.room;
    this.room = null;
    this.audioPub = null;
    this.videoPub = null;
    this.clearRemoteStreams();
    this.onSpeakersChange([]);
    if (room) {
      void room.disconnect().catch(() => {});
    }
  }
}
