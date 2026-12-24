"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { socketService } from "@/libs/SocketClient";
import { createPeerConnection } from "@/services/MessengerService";
import CallModalUi, { type CallEndedInfo } from "./CallModalUi";
import type { CreatePeerConnectionReturn } from "@/types/Messenger";
import { getUser } from "@/services/UserService";
import { promoteDirectCall, type GroupCall } from "@/services/GroupService";
import { openGroupCall } from "@/components/call/group/call";
import {
  CallResources,
  callAck,
  notifyCallComplete,
} from "@/components/call/group/lifecycle";
import { startCallMedia, getVoiceAudioStream } from "@/utils/callMedia";
import {
  attachRemoteAudioGuard,
  createOutboundVoiceProcessor,
  optimizeVoiceSdp,
  type OutboundVoiceProcessor,
} from "@/utils/callAudioPipeline";
import { acquireActiveCallMediaLock } from "@/utils/callMediaLock";
import InvitePeople from "@/components/call/group/InvitePeople";
import IncomingCall from "./IncomingCall";

export interface CallModalProps {
  handleEndCall: () => void;
  callRejected?: boolean;
}

type DirectEvent = {
  directCallId?: string;
  from?: string;
  status?: "completed" | "missed" | "declined" | "cancelled";
  durationSeconds?: number;
};
type Offer = DirectEvent & { offer: RTCSessionDescriptionInit };
type Answer = DirectEvent & { answer: RTCSessionDescriptionInit };
type Candidate = DirectEvent & { candidate: RTCIceCandidateInit };

function endStatusTitle(status?: string): string {
  switch (status) {
    case "declined":
      return "Cuộc gọi bị từ chối";
    case "missed":
      return "Không trả lời";
    case "cancelled":
      return "Cuộc gọi đã hủy";
    default:
      return "Cuộc gọi đã kết thúc";
  }
}

export default function CallModal({ handleEndCall }: CallModalProps) {
  const params = new URLSearchParams(window.location.search);
  const currentUserId = params.get("userId");
  const remoteUserId = params.get("calleeId");
  const directCallId = params.get("directCallId");
  const initialType = params.get("callType");
  const role = params.get("role") || "caller";

  const [micMuted, setMicMuted] = useState(true);
  const [videoOff, setVideoOff] = useState(true);
  const [isRemoteVideoOff, setIsRemoteVideoOff] = useState(initialType !== "video");
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isRemoteScreenSharing, setIsRemoteScreenSharing] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [isConnected, setIsConnected] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [endedInfo, setEndedInfo] = useState<CallEndedInfo | null>(null);
  const [restartingCall, setRestartingCall] = useState(false);
  const [callStatus, setCallStatus] = useState("Đang khởi tạo…");
  const [callerLoading, setCallerLoading] = useState(true);
  const [callerInfo, setCallerInfo] = useState<{
    username: string;
    fullName?: string;
    profilePicture: string;
  }>({ username: "", fullName: "", profilePicture: "" });
  const [showInvite, setShowInvite] = useState(false);
  const [promotion, setPromotion] = useState<{
    directCallId: string;
    call: GroupCall;
  } | null>(null);
  const [promotionError, setPromotionError] = useState("");

  const promotionWindow = useRef<Window | null>(null);
  const localStream = useRef<MediaStream | null>(null);
  const voiceProcessor = useRef<OutboundVoiceProcessor | null>(null);
  const rawAudioTrack = useRef<MediaStreamTrack | null>(null);
  const screenStream = useRef<MediaStream | null>(null);
  const resumeCameraAfterShare = useRef(false);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const resources = useRef<CallResources | null>(null);
  const endCall = useRef<
    (options?: {
      notifyPeer?: boolean;
      closeWindow?: boolean;
      status?: string;
      durationSeconds?: number;
    }) => void
  >(() => {});
  const onEnd = useRef(handleEndCall);
  onEnd.current = handleEndCall;
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSeconds;
  const togglingVideo = useRef(false);
  const togglingScreen = useRef(false);
  const userTouchedMic = useRef(false);
  const userTouchedVideo = useRef(false);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const outgoingRingRef = useRef<HTMLAudioElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const bindPeerAudioTrack = useCallback(
    async (pc: RTCPeerConnection, local: MediaStream, track: MediaStreamTrack) => {
      const transceiver = pc
        .getTransceivers()
        .find(
          (item) =>
            item.receiver.track.kind === "audio" ||
            item.sender.track?.kind === "audio"
        );
      if (transceiver) {
        transceiver.direction = "sendrecv";
        if (transceiver.sender.track !== track) {
          await transceiver.sender.replaceTrack(track);
        }
        return;
      }
      const sender = pc.getSenders().find((s) => s.track?.kind === "audio");
      if (sender) {
        if (sender.track !== track) await sender.replaceTrack(track);
      } else {
        pc.addTrack(track, local);
      }
    },
    []
  );

  const canShareScreen =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices && "getDisplayMedia" in navigator.mediaDevices);

  // Broadcast cross-tab active-call media lock so feed/Reels/Story videos pause immediately while calling
  useEffect(() => {
    if (endedInfo) return;
    return acquireActiveCallMediaLock(`direct-${directCallId || "active"}`);
  }, [directCallId, endedInfo]);

  // Play gentle outgoing ringtone like Facebook Messenger while calling/ringing (even if callee is offline)
  useEffect(() => {
    const ring = outgoingRingRef.current;
    if (!ring) return;
    if (role === "caller" && !isConnected && !endedInfo) {
      ring.volume = 0.45;
      void ring.play().catch(() => {});
    } else {
      ring.pause();
      ring.currentTime = 0;
    }
    return () => {
      ring.pause();
      ring.currentTime = 0;
    };
  }, [role, isConnected, endedInfo]);

  // Live 1-second call duration timer once WebRTC connects
  useEffect(() => {
    if (!isConnected || endedInfo) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isConnected, endedInfo]);

  useEffect(() => {
    const owned = new CallResources();
    resources.current = owned;
    const socket = socketService.getSocket();
    let finished = false;
    let joined = false;
    let ready = false;
    let offered = false;
    let reportedConnected = false;
    let work = Promise.resolve();
    const earlySignals: ((pc: RTCPeerConnection) => Promise<void>)[] = [];
    const candidates: RTCIceCandidateInit[] = [];
    const matches = (value: DirectEvent) =>
      value.directCallId === directCallId &&
      (!value.from || value.from === remoteUserId);
    const payload = { directCallId, peerId: remoteUserId, to: remoteUserId };

    const finish = (options?: {
      notifyPeer?: boolean;
      closeWindow?: boolean;
      status?: string;
      durationSeconds?: number;
    }) => {
      const notifyPeer = options?.notifyPeer ?? true;
      const closeWindow = options?.closeWindow ?? false;
      if (finished) {
        if (closeWindow) onEnd.current();
        return;
      }
      finished = true;
      if (notifyPeer && directCallId) socket.emit("endCall", payload);
      if (screenStream.current) {
        screenStream.current.getTracks().forEach((t) => t.stop());
        screenStream.current = null;
      }
      owned.dispose();
      notifyCallComplete(directCallId || "");
      setIsConnected(false);
      setIsScreenSharing(false);
      setIsRemoteScreenSharing(false);

      if (closeWindow) {
        onEnd.current();
      } else {
        const finalDuration =
          typeof options?.durationSeconds === "number"
            ? options.durationSeconds
            : elapsedRef.current;
        setEndedInfo({
          title: endStatusTitle(options?.status),
          durationSeconds: finalDuration,
        });
      }
    };
    endCall.current = finish;

    owned.onDispose(() => {
      if (screenStream.current) {
        screenStream.current.getTracks().forEach((t) => t.stop());
        screenStream.current = null;
      }
      voiceProcessor.current?.dispose();
      voiceProcessor.current = null;
      if (rawAudioTrack.current) {
        rawAudioTrack.current.stop();
        rawAudioTrack.current = null;
      }
      localStream.current = null;
      peerConnection.current = null;
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
      earlySignals.length = 0;
      candidates.length = 0;
    });

    const fail = () => {
      if (owned.closed) return;
      finish({ notifyPeer: true, closeWindow: false, status: "cancelled" });
    };

    const enqueue = (run: (pc: RTCPeerConnection) => Promise<void>) => {
      if (owned.closed) return;
      const pc = peerConnection.current;
      if (!pc) {
        if (earlySignals.length < 256) earlySignals.push(run);
        return;
      }
      work = work
        .then(async () => {
          if (!owned.closed) await run(pc);
        })
        .catch(fail);
    };

    const flushCandidates = async (pc: RTCPeerConnection) => {
      for (const candidate of candidates.splice(0)) {
        if (owned.closed) return;
        await pc.addIceCandidate(candidate);
      }
    };

    const offerWhenReady = () => {
      if (
        role !== "caller" ||
        !joined ||
        !ready ||
        offered ||
        !peerConnection.current ||
        owned.closed
      )
        return;
      offered = true;
      enqueue(async (pc) => {
        const offer = await pc.createOffer();
        if (owned.closed) return;
        const tunedOffer = offer.sdp
          ? { ...offer, sdp: optimizeVoiceSdp(offer.sdp) }
          : offer;
        await pc.setLocalDescription(tunedOffer);
        if (!owned.closed)
          socket.emit("webrtc-offer", { ...payload, from: currentUserId, offer: tunedOffer });
      });
    };

    const onOffer = (value: Offer) => {
      if (!matches(value)) return;
      enqueue(async (pc) => {
        await pc.setRemoteDescription(value.offer);
        if (owned.closed) return;
        // Guarantee every negotiated audio/video transceiver is sendrecv and bound to our local tracks
        const localAudio =
          voiceProcessor.current?.getActiveTrack() ||
          localStream.current?.getAudioTracks()[0] ||
          null;
        const localVideo = localStream.current?.getVideoTracks()[0] || null;
        for (const t of pc.getTransceivers()) {
          if (t.receiver.track.kind === "audio") {
            t.direction = "sendrecv";
            if (localAudio && t.sender.track !== localAudio) {
              await t.sender.replaceTrack(localAudio);
            }
          } else if (t.receiver.track.kind === "video") {
            t.direction = "sendrecv";
            if (localVideo && t.sender.track !== localVideo) {
              await t.sender.replaceTrack(localVideo);
            }
          }
        }
        if (owned.closed) return;
        await flushCandidates(pc);
        const answer = await pc.createAnswer();
        if (owned.closed) return;
        const tunedAnswer = answer.sdp
          ? { ...answer, sdp: optimizeVoiceSdp(answer.sdp) }
          : answer;
        await pc.setLocalDescription(tunedAnswer);
        if (!owned.closed)
          socket.emit("webrtc-answer", {
            ...payload,
            from: currentUserId,
            answer: tunedAnswer,
          });
      });
    };

    const onAnswer = (value: Answer) => {
      if (!matches(value)) return;
      enqueue(async (pc) => {
        await pc.setRemoteDescription(value.answer);
        if (!owned.closed) await flushCandidates(pc);
      });
    };

    const onCandidate = (value: Candidate) => {
      if (!matches(value) || !value.candidate) return;
      enqueue(async (pc) => {
        if (pc.remoteDescription) await pc.addIceCandidate(value.candidate);
        else if (candidates.length < 256) candidates.push(value.candidate);
      });
    };

    const onReady = (value: DirectEvent) => {
      if (matches(value)) {
        ready = true;
        offerWhenReady();
      }
    };

    // IMPORTANT: Keep call modal open on remote end/cancel/reject and show Facebook-style Ended screen!
    const onEnded = (value: DirectEvent) => {
      if (value.directCallId && value.directCallId !== directCallId) return;
      finish({
        notifyPeer: false,
        closeWindow: false,
        status: value.status || "completed",
        durationSeconds: value.durationSeconds,
      });
    };

    const onRejected = (value: DirectEvent) => {
      if (value.directCallId && value.directCallId !== directCallId) return;
      finish({
        notifyPeer: false,
        closeWindow: false,
        status: "declined",
        durationSeconds: 0,
      });
    };

    const onVideo = (value: DirectEvent & { disabled: boolean }) => {
      if (matches(value) && !owned.closed) setIsRemoteVideoOff(value.disabled);
    };

    const onRemoteScreenShare = (value: DirectEvent & { sharing: boolean }) => {
      if (matches(value) && !owned.closed) {
        setIsRemoteScreenSharing(Boolean(value.sharing));
        if (value.sharing) setIsRemoteVideoOff(false);
      }
    };

    const onDisconnect = () =>
      finish({ notifyPeer: false, closeWindow: false, status: "completed" });
    const onUnload = () =>
      finish({ notifyPeer: true, closeWindow: true, status: "completed" });
    const onPromote = (value: { directCallId: string; call: GroupCall }) => {
      if (matches(value) && !owned.closed) {
        setPromotion(value);
        setPromotionError("");
      }
    };
    const onPromoted = (value: DirectEvent) => {
      if (matches(value)) finish({ notifyPeer: false, closeWindow: true });
    };
    const onPromotionFailed = (value: DirectEvent) => {
      if (!matches(value) || owned.closed) return;
      promotionWindow.current?.close();
      promotionWindow.current = null;
      setPromotion(null);
      setCallStatus(
        "Chuyển cuộc gọi nhóm không thành công. Cuộc gọi hiện tại được giữ nguyên."
      );
    };

    socket.on("webrtc-offer", onOffer);
    socket.on("webrtc-answer", onAnswer);
    socket.on("webrtc-ice-candidate", onCandidate);
    socket.on("direct:ready", onReady);
    socket.on("callEnded", onEnded);
    socket.on("callRejected", onRejected);
    socket.on("videoStatusChanged", onVideo);
    socket.on("screenShareStatusChanged", onRemoteScreenShare);
    socket.on("disconnect", onDisconnect);
    socket.on("group:call-promote", onPromote);
    socket.on("group:call-promoted", onPromoted);
    socket.on("group:call-promotion-failed", onPromotionFailed);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);

    owned.onDispose(() => {
      socket.off("webrtc-offer", onOffer);
      socket.off("webrtc-answer", onAnswer);
      socket.off("webrtc-ice-candidate", onCandidate);
      socket.off("direct:ready", onReady);
      socket.off("callEnded", onEnded);
      socket.off("callRejected", onRejected);
      socket.off("videoStatusChanged", onVideo);
      socket.off("screenShareStatusChanged", onRemoteScreenShare);
      socket.off("disconnect", onDisconnect);
      socket.off("group:call-promote", onPromote);
      socket.off("group:call-promoted", onPromoted);
      socket.off("group:call-promotion-failed", onPromotionFailed);
      socket.off("connect", setup);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
    });

    let setupStarted = false;
    async function setup() {
      if (owned.closed || setupStarted) return;
      setupStarted = true;
      try {
        if (
          !currentUserId ||
          !remoteUserId ||
          !directCallId ||
          !["audio", "video"].includes(initialType || "")
        )
          throw new Error("Liên kết cuộc gọi không hợp lệ.");

        setCallerLoading(true);
        void getUser(remoteUserId)
          .then((data) => {
            if (owned.closed) return;
            if (data.user) {
              setCallerInfo({
                username: data.user.username || "Người dùng",
                fullName: data.user.fullName || data.user.username || "Người dùng",
                profilePicture: data.user.profilePicture || "/user.jpg",
              });
            } else {
              setCallerInfo({
                username: "Người dùng",
                fullName: "Người dùng",
                profilePicture: "/user.jpg",
              });
            }
          })
          .catch(() => {
            if (owned.closed) return;
            setCallerInfo({
              username: "Người dùng",
              fullName: "Người dùng",
              profilePicture: "/user.jpg",
            });
          })
          .finally(() => {
            if (!owned.closed) setCallerLoading(false);
          });

        const result = await callAck<{ ok: boolean; ready?: boolean }>(
          socket,
          "direct:join",
          payload
        );
        if (owned.closed) return;
        joined = true;
        ready = ready || !!result.ready;
        setCallStatus(role === "caller" ? "Đang đổ chuông…" : "Đang kết nối…");

        const local = new MediaStream();
        if (!owned.ownStream(local)) return;
        localStream.current = local;

        const bindAudioTrackToPeer = (track: MediaStreamTrack) => {
          if (!peerConnection.current || owned.closed) return;
          enqueue(async (activePc) => {
            await bindPeerAudioTrack(activePc, local, track);
          });
        };

        // Bind mic/camera tracks seamlessly whenever browser permission resolves without blocking WebRTC connection
        const handleCapturedTrack = (track: MediaStreamTrack) => {
          if (owned.closed) {
            track.stop();
            return;
          }
          if (track.kind === "audio") {
            if (userTouchedMic.current) {
              track.stop();
              local.removeTrack(track);
              return;
            }
            rawAudioTrack.current = track;
            voiceProcessor.current?.dispose();
            voiceProcessor.current = createOutboundVoiceProcessor(
              track,
              (processedTrack) => {
                if (owned.closed) return;
                bindAudioTrackToPeer(processedTrack);
              },
              false
            );
            setMicMuted(false);
            setMediaError("");
            socket.emit("micStatusChanged", { ...payload, from: currentUserId, muted: false });
          } else if (track.kind === "video") {
            if (userTouchedVideo.current || screenStream.current) {
              track.stop();
              local.removeTrack(track);
              return;
            }
            if (localVideoRef.current) localVideoRef.current.srcObject = local;
            setVideoOff(false);
            setMediaError("");
            socket.emit("videoStatusChanged", { ...payload, from: currentUserId, disabled: false });
          }

          if (peerConnection.current) {
            const activeTrack =
              track.kind === "audio"
                ? voiceProcessor.current?.getActiveTrack() || track
                : track;
            if (track.kind === "audio") {
              bindAudioTrackToPeer(activeTrack);
            } else {
              enqueue(async (activePc) => {
                const transceiver = activePc
                  .getTransceivers()
                  .find(
                    (item) =>
                      item.receiver.track.kind === "video" ||
                      item.sender.track?.kind === "video"
                  );
                if (transceiver) {
                  transceiver.direction = "sendrecv";
                  if (transceiver.sender.track !== activeTrack) {
                    await transceiver.sender.replaceTrack(activeTrack);
                  }
                }
              });
            }
          }
        };

        // Request mic/camera concurrently in background so peers connect immediately after accepting the call
        void startCallMedia(
          local,
          initialType === "video" ? "video" : "audio",
          () => owned.closed,
          handleCapturedTrack
        ).then((captureError) => {
          if (owned.closed) return;
          const hasAudio = local.getAudioTracks().some((t) => t.enabled);
          const hasVideo =
            local.getVideoTracks().length > 0 || Boolean(screenStream.current);
          if (!userTouchedMic.current) {
            setMicMuted(!hasAudio);
            socket.emit("micStatusChanged", {
              ...payload,
              from: currentUserId,
              muted: !hasAudio,
            });
          }
          if (!userTouchedVideo.current && !screenStream.current) {
            setVideoOff(!hasVideo);
            socket.emit("videoStatusChanged", {
              ...payload,
              from: currentUserId,
              disabled: !hasVideo,
            });
          }
          if (captureError && (!hasAudio || (initialType === "video" && !hasVideo))) {
            setMediaError(captureError);
          }
        });

        const config: CreatePeerConnectionReturn = await createPeerConnection();
        if (!config) throw new Error("Không thể lấy cấu hình kết nối.");
        let pc: RTCPeerConnection;
        if (Array.isArray(config)) pc = new RTCPeerConnection({ iceServers: config });
        else if ("peer" in config) pc = config.peer;
        else
          pc = new RTCPeerConnection({
            iceServers: (config as unknown as { iceServers: RTCIceServer[] }).iceServers,
          });
        if (!owned.ownPeer(pc)) return;
        peerConnection.current = pc;

        if (role === "caller") {
          const audioTrack =
            voiceProcessor.current?.getActiveTrack() || local.getAudioTracks()[0];
          const videoTrack = local.getVideoTracks()[0];
          if (audioTrack) pc.addTrack(audioTrack, local);
          else pc.addTransceiver("audio", { direction: "sendrecv" });
          if (videoTrack) pc.addTrack(videoTrack, local);
          else pc.addTransceiver("video", { direction: "sendrecv" });
        }

        let disposeRemoteGuard: (() => void) | null = null;
        const tryPlayRemoteAudio = () => {
          const el = remoteAudioRef.current;
          if (!el || !el.srcObject) return;
          el.muted = false;
          if (!disposeRemoteGuard) el.volume = 0.9;
          void el
            .play()
            .then(() => {
              if (!owned.closed) setAudioBlocked(false);
            })
            .catch(() => {
              if (!owned.closed) setAudioBlocked(true);
            });
        };

        pc.onicecandidate = (event) => {
          if (event.candidate && !owned.closed)
            socket.emit("webrtc-ice-candidate", {
              ...payload,
              from: currentUserId,
              candidate: event.candidate.toJSON(),
            });
        };

        pc.onconnectionstatechange = () => {
          if (owned.closed) return;
          if (pc.connectionState === "connected") {
            setIsConnected(true);
            setCallStatus("Đã kết nối");
            tryPlayRemoteAudio();
            const currentAudioActive = local.getAudioTracks().some((t) => t.enabled);
            const currentVideoActive =
              local.getVideoTracks().length > 0 || Boolean(screenStream.current);
            socket.emit("micStatusChanged", {
              ...payload,
              from: currentUserId,
              muted: !currentAudioActive,
            });
            socket.emit("videoStatusChanged", {
              ...payload,
              from: currentUserId,
              disabled: !currentVideoActive,
            });
            if (!reportedConnected) {
              reportedConnected = true;
              void callAck(socket, "direct:connected", payload).catch(fail);
            }
          } else if (
            pc.connectionState === "failed" ||
            pc.connectionState === "closed"
          ) {
            finish({ notifyPeer: false, closeWindow: false, status: "completed" });
          } else if (pc.connectionState === "disconnected") {
            setIsConnected(false);
            setCallStatus("Đang kết nối lại…");
          }
        };

        const remoteAudio = new MediaStream();
        const remoteVideo = new MediaStream();
        pc.ontrack = (event) => {
          if (owned.closed) return;
          if (event.track.kind === "audio") {
            if (!remoteAudio.getTracks().some((track) => track.id === event.track.id)) {
              remoteAudio.addTrack(event.track);
            }
            if (remoteAudioRef.current) {
              remoteAudioRef.current.srcObject = remoteAudio;
              if (!disposeRemoteGuard) {
                disposeRemoteGuard = attachRemoteAudioGuard(
                  remoteAudioRef.current,
                  remoteAudio,
                  0.9
                );
                owned.onDispose(() => {
                  disposeRemoteGuard?.();
                  disposeRemoteGuard = null;
                });
              }
              tryPlayRemoteAudio();
            }
            event.track.addEventListener("unmute", tryPlayRemoteAudio);
            owned.onDispose(() => {
              event.track.removeEventListener("unmute", tryPlayRemoteAudio);
            });
          } else if (event.track.kind === "video") {
            if (!remoteVideo.getTracks().some((track) => track.id === event.track.id)) {
              remoteVideo.addTrack(event.track);
            }
            if (remoteVideoRef.current) {
              remoteVideoRef.current.srcObject = remoteVideo;
              void remoteVideoRef.current.play().catch(() => {});
            }
            const video = event.track;
            const update = () => {
              if (!owned.closed)
                setIsRemoteVideoOff(video.muted || video.readyState === "ended");
            };
            video.addEventListener("mute", update);
            video.addEventListener("unmute", update);
            video.addEventListener("ended", update);
            owned.onDispose(() => {
              video.removeEventListener("mute", update);
              video.removeEventListener("unmute", update);
              video.removeEventListener("ended", update);
            });
            update();
          }
        };

        setCallStatus(role === "caller" ? "Đang đổ chuông…" : "Đang kết nối…");
        earlySignals.splice(0).forEach(enqueue);
        offerWhenReady();
      } catch {
        fail();
      }
    }

    if (socket.connected) void setup();
    else socket.once("connect", setup);

    return () => {
      owned.dispose();
      // React Strict Mode replays effects; only a real departure ends the session.
      queueMicrotask(() => {
        if (resources.current === owned && !finished)
          finish({ notifyPeer: true, closeWindow: false });
      });
    };
  }, [currentUserId, remoteUserId, directCallId, initialType, role, bindPeerAudioTrack]);

  const getVideoSender = () => {
    const pc = peerConnection.current;
    if (!pc) return undefined;
    return (
      pc.getTransceivers().find((item) => item.receiver.track.kind === "video")?.sender ||
      pc.getSenders().find((s) => s.track?.kind === "video")
    );
  };

  const stopScreenShare = useCallback(async () => {
    const owned = resources.current;
    const local = localStream.current;
    const sender = getVideoSender();

    if (screenStream.current) {
      screenStream.current.getTracks().forEach((t) => t.stop());
      screenStream.current = null;
    }

    if (!owned || owned.closed || !local || !sender) {
      setIsScreenSharing(false);
      return;
    }

    local.getVideoTracks().forEach((track) => {
      track.stop();
      local.removeTrack(track);
    });

    const shouldResumeCamera = resumeCameraAfterShare.current;
    resumeCameraAfterShare.current = false;

    if (shouldResumeCamera) {
      try {
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!owned.ownStream(camera)) return;
        const camTrack = camera.getVideoTracks()[0];
        if (camTrack) {
          await sender.replaceTrack(camTrack);
          local.addTrack(camTrack);
          if (localVideoRef.current) localVideoRef.current.srcObject = local;
          setVideoOff(false);
          setIsScreenSharing(false);
          socketService.getSocket().emit("screenShareStatusChanged", {
            directCallId,
            to: remoteUserId,
            sharing: false,
          });
          socketService.getSocket().emit("videoStatusChanged", {
            directCallId,
            to: remoteUserId,
            disabled: false,
          });
          return;
        }
      } catch {
        // fallback to camera off
      }
    }

    await sender.replaceTrack(null);
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setVideoOff(true);
    setIsScreenSharing(false);
    socketService.getSocket().emit("screenShareStatusChanged", {
      directCallId,
      to: remoteUserId,
      sharing: false,
    });
    socketService.getSocket().emit("videoStatusChanged", {
      directCallId,
      to: remoteUserId,
      disabled: true,
    });
  }, [directCallId, remoteUserId]);

  const toggleScreenShare = async () => {
    const owned = resources.current;
    const local = localStream.current;
    const sender = getVideoSender();
    if (!owned || owned.closed || !local || !sender || togglingScreen.current) return;
    togglingScreen.current = true;
    try {
      if (isScreenSharing) {
        await stopScreenShare();
      } else {
        // Keep focus on the call window (do NOT jump/raise the captured window or browser tab to the front!)
        const CaptureControllerCtor = (
          window as unknown as {
            CaptureController?: new () => {
              setFocusBehavior?: (behavior: "focus-captured-surface" | "no-focus-change") => void;
            };
          }
        ).CaptureController;
        const controller = CaptureControllerCtor ? new CaptureControllerCtor() : undefined;
        const displayOptions: DisplayMediaStreamOptions & {
          controller?: unknown;
          selfBrowserSurface?: string;
          surfaceSwitching?: string;
        } = {
          video: true,
          audio: false,
          selfBrowserSurface: "exclude",
          surfaceSwitching: "include",
          ...(controller ? { controller } : {}),
        };
        const display = await navigator.mediaDevices.getDisplayMedia(displayOptions);
        try {
          controller?.setFocusBehavior?.("no-focus-change");
        } catch {
          // Some surfaces (e.g. entire monitor) do not support setFocusBehavior; ignore safely
        }
        if (owned.closed) {
          display.getTracks().forEach((t) => t.stop());
          return;
        }
        const screenTrack = display.getVideoTracks()[0];
        if (!screenTrack) {
          display.getTracks().forEach((t) => t.stop());
          return;
        }
        resumeCameraAfterShare.current = !videoOff;
        local.getVideoTracks().forEach((track) => {
          track.stop();
          local.removeTrack(track);
        });
        screenStream.current = display;
        await sender.replaceTrack(screenTrack);
        local.addTrack(screenTrack);
        if (localVideoRef.current) localVideoRef.current.srcObject = local;
        setIsScreenSharing(true);
        setVideoOff(false);
        socketService.getSocket().emit("videoStatusChanged", {
          directCallId,
          to: remoteUserId,
          disabled: false,
        });
        socketService.getSocket().emit("screenShareStatusChanged", {
          directCallId,
          to: remoteUserId,
          sharing: true,
        });
        screenTrack.onended = () => {
          void stopScreenShare();
        };
      }
    } catch (error) {
      if (!owned.closed && error instanceof Error && error.name !== "NotAllowedError") {
        setCallStatus(error.message || "Không thể chia sẻ màn hình.");
      }
    } finally {
      togglingScreen.current = false;
    }
  };

  const toggleMic = async () => {
    const owned = resources.current;
    const pc = peerConnection.current;
    const local = localStream.current;
    if (!owned || owned.closed || !local) return;
    userTouchedMic.current = true;

    if (micMuted && local.getAudioTracks().length === 0) {
      try {
        const audio = await getVoiceAudioStream();
        if (!owned.ownStream(audio)) return;
        const track = audio.getAudioTracks()[0];
        if (!track) return;
        track.enabled = true;
        rawAudioTrack.current = track;
        voiceProcessor.current?.dispose();
        voiceProcessor.current = createOutboundVoiceProcessor(
          track,
          (processedTrack) => {
            if (owned.closed) return;
            const activePc = peerConnection.current;
            if (activePc) {
              void bindPeerAudioTrack(activePc, local, processedTrack).catch(() => {});
            }
          },
          false
        );
        if (pc) await bindPeerAudioTrack(pc, local, voiceProcessor.current.getActiveTrack());
        local.addTrack(track);
        setMicMuted(false);
        setMediaError("");
        socketService.getSocket().emit("micStatusChanged", {
          directCallId,
          to: remoteUserId,
          muted: false,
        });
      } catch {
        setCallStatus("Không thể bật micro (chưa cấp quyền hoặc không có micro).");
      }
      return;
    }

    const nextMuted = !micMuted;
    if (voiceProcessor.current) {
      voiceProcessor.current.setMuted(nextMuted);
    } else {
      local.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    setMicMuted(nextMuted);
    socketService.getSocket().emit("micStatusChanged", {
      directCallId,
      to: remoteUserId,
      muted: nextMuted,
    });
  };

  const toggleVideo = async () => {
    const owned = resources.current;
    const pc = peerConnection.current;
    const local = localStream.current;
    if (!owned || owned.closed || !pc || !local || togglingVideo.current) return;
    userTouchedVideo.current = true;
    togglingVideo.current = true;
    try {
      if (isScreenSharing) {
        resumeCameraAfterShare.current = false;
        await stopScreenShare();
      }
      const sender = getVideoSender();
      if (!sender) throw new Error("Không tìm thấy kênh camera.");
      if (videoOff || isScreenSharing) {
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!owned.ownStream(camera)) return;
        const track = camera.getVideoTracks()[0];
        if (!track) throw new Error("Không tìm thấy camera.");
        await sender.replaceTrack(track);
        if (owned.closed) return;
        local.addTrack(track);
        if (localVideoRef.current) localVideoRef.current.srcObject = local;
        setVideoOff(false);
        setMediaError("");
        socketService.getSocket().emit("videoStatusChanged", {
          directCallId,
          to: remoteUserId,
          disabled: false,
        });
      } else {
        await sender.replaceTrack(null);
        if (owned.closed) return;
        local.getVideoTracks().forEach((track) => {
          track.stop();
          local.removeTrack(track);
        });
        if (localVideoRef.current) localVideoRef.current.srcObject = null;
        setVideoOff(true);
        socketService.getSocket().emit("videoStatusChanged", {
          directCallId,
          to: remoteUserId,
          disabled: true,
        });
      }
    } catch (error) {
      if (!owned.closed)
        setCallStatus(
          error instanceof Error ? error.message : "Không thể bật camera."
        );
    } finally {
      togglingVideo.current = false;
    }
  };

  const handleCallBackFromEnded = async () => {
    if (!currentUserId || !remoteUserId || restartingCall) return;
    const socket = socketService.getSocket();
    if (!socket.connected) {
      setCallStatus("Mất kết nối. Vui lòng thử lại.");
      return;
    }
    setRestartingCall(true);
    try {
      const nextCallType = initialType === "video" ? "video" : "audio";
      const result = await callAck<{ ok: boolean; directCallId: string }>(
        socket,
        "callUser",
        { calleeId: remoteUserId, callType: nextCallType }
      );
      if (!result.directCallId) throw new Error("Không thể khởi tạo cuộc gọi mới.");
      window.location.replace(
        `/call-modal?${new URLSearchParams({
          userId: currentUserId,
          calleeId: remoteUserId,
          callType: nextCallType,
          role: "caller",
          directCallId: result.directCallId,
        })}`
      );
    } catch (err) {
      setEndedInfo((prev) =>
        prev
          ? {
              ...prev,
              title:
                err instanceof Error
                  ? err.message
                  : "Không thể gọi lại lúc này.",
            }
          : prev
      );
      setRestartingCall(false);
    }
  };

  return (
    <>
      <audio ref={outgoingRingRef} src="/RingTone.mp3" loop preload="auto" data-call-media="true" />
      {promotion && (
        <IncomingCall
          caller={{ _id: remoteUserId || "", ...callerInfo }}
          groupName={promotion.call.groupName}
          type={promotion.call.type}
          error={promotionError}
          onReject={() => {
            socketService
              .getSocket()
              .emit("group:call-decline", { callId: promotion.call.callId });
            setPromotion(null);
          }}
          onAccept={() => {
            const child = openGroupCall(promotion.call);
            if (!child) {
              setPromotionError(
                "Trình duyệt chặn cửa sổ mới. Cuộc gọi hiện tại vẫn tiếp tục."
              );
              return;
            }
            promotionWindow.current = child;
            setPromotion(null);
          }}
        />
      )}
      {showInvite && (
        <InvitePeople
          excluded={[currentUserId || "", remoteUserId || ""]}
          onClose={() => setShowInvite(false)}
          onInvite={async (ids) => {
            if (!directCallId || resources.current?.closed)
              throw new Error("Cuộc gọi đã kết thúc.");
            await promoteDirectCall(directCallId, "Cuộc gọi nhóm", ids);
          }}
        />
      )}
      <CallModalUi
        onAddPeople={isConnected && !endedInfo ? () => setShowInvite(true) : undefined}
        callerInfo={callerInfo}
        callerLoading={callerLoading}
        handleEndCallLocal={() =>
          endCall.current({
            notifyPeer: true,
            closeWindow: false,
            status: isConnected ? "completed" : "cancelled",
          })
        }
        handleCloseWindow={() => endCall.current({ notifyPeer: false, closeWindow: true })}
        handleCallBack={remoteUserId ? () => void handleCallBackFromEnded() : undefined}
        restartingCall={restartingCall}
        micMuted={micMuted}
        handleToggleVideo={toggleVideo}
        handleToggleMic={toggleMic}
        handleToggleScreenShare={toggleScreenShare}
        canShareScreen={canShareScreen}
        isScreenSharing={isScreenSharing}
        isRemoteScreenSharing={isRemoteScreenSharing}
        mediaError={mediaError}
        audioBlocked={audioBlocked}
        onUnlockAudio={() => {
          const el = remoteAudioRef.current;
          if (!el) return;
          el.muted = false;
          void el.play().then(() => setAudioBlocked(false)).catch(() => {});
        }}
        callStatus={callStatus}
        elapsedSeconds={elapsedSeconds}
        isConnected={isConnected}
        endedInfo={endedInfo}
        videoOff={videoOff}
        remoteAudioRef={remoteAudioRef}
        localVideoRef={localVideoRef}
        remoteVideoRef={remoteVideoRef}
        callType={initialType === "video" ? "video" : "audio"}
        isRemoteVideoOff={isRemoteVideoOff}
      />
    </>
  );
}
