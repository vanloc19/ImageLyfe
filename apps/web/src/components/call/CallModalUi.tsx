"use client";

import Image from "next/image";
import { MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  FlipHorizontal2,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  UserPlus,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import styles from "./CallModalUi.module.scss";
import { SkeletonBox } from "@/components/skeleton/FeedSkeleton";

export type CallEndedInfo = {
  title: string;
  durationSeconds: number;
};

type CallModalUiProps = {
  callerInfo: {
    profilePicture: string;
    username: string;
    fullName?: string;
  };
  callerLoading?: boolean;
  handleEndCallLocal: () => void;
  handleCloseWindow?: () => void;
  handleCallBack?: () => void;
  restartingCall?: boolean;
  micMuted: boolean;
  handleToggleVideo: () => void;
  handleToggleMic: () => void;
  handleToggleScreenShare?: () => void;
  canShareScreen?: boolean;
  isScreenSharing?: boolean;
  isRemoteScreenSharing?: boolean;
  mediaError?: string;
  audioBlocked?: boolean;
  onUnlockAudio?: () => void;
  callStatus: string;
  elapsedSeconds?: number;
  isConnected?: boolean;
  endedInfo?: CallEndedInfo | null;
  videoOff: boolean;
  remoteAudioRef: MutableRefObject<HTMLAudioElement | null>;
  localVideoRef: MutableRefObject<HTMLVideoElement | null>;
  remoteVideoRef: MutableRefObject<HTMLVideoElement | null>;
  callType: "audio" | "video" | null;
  isRemoteVideoOff: boolean;
  onAddPeople?: () => void;
};

function formatClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function CallAvatar({
  src,
  alt,
  sizes,
  loading = false,
}: {
  src?: string;
  alt: string;
  sizes: string;
  loading?: boolean;
}) {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
  }, [src]);

  if (loading) {
    return <SkeletonBox className="w-full h-full rounded-full" />;
  }

  const resolvedSrc = !imgError && src ? src : "/user.jpg";

  return (
    <>
      {!imgLoaded && (
        <SkeletonBox className="absolute inset-0 w-full h-full rounded-full z-[1]" />
      )}
      <Image
        src={resolvedSrc}
        alt={alt}
        fill
        sizes={sizes}
        onLoad={() => setImgLoaded(true)}
        onError={() => {
          setImgError(true);
          setImgLoaded(true);
        }}
        className={`object-cover transition-opacity duration-200 ${
          imgLoaded ? "opacity-100" : "opacity-0"
        }`}
      />
    </>
  );
}

export default function CallModalUi({
  callerInfo,
  callerLoading = false,
  handleEndCallLocal,
  handleCloseWindow,
  handleCallBack,
  restartingCall = false,
  micMuted,
  handleToggleVideo,
  handleToggleMic,
  handleToggleScreenShare,
  canShareScreen = false,
  isScreenSharing = false,
  isRemoteScreenSharing = false,
  mediaError = "",
  audioBlocked = false,
  onUnlockAudio,
  callStatus,
  elapsedSeconds = 0,
  isConnected = false,
  endedInfo = null,
  videoOff,
  remoteAudioRef,
  localVideoRef,
  remoteVideoRef,
  callType,
  isRemoteVideoOff,
  onAddPeople,
}: CallModalUiProps) {
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [remoteUseContain, setRemoteUseContain] = useState(true);
  const [mirrorRemote, setMirrorRemote] = useState(true);
  const [localOrientation, setLocalOrientation] = useState<"landscape" | "portrait" | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const displayName = callerInfo.fullName?.trim() || callerInfo.username || "Người dùng";

  const evaluateRemoteFit = useCallback(() => {
    if (isRemoteScreenSharing) {
      setRemoteUseContain(true);
      return;
    }
    const videoEl = remoteVideoRef.current;
    const stageEl = stageRef.current;
    if (!videoEl || !stageEl) return;

    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    const sw = stageEl.clientWidth;
    const sh = stageEl.clientHeight;
    if (!vw || !vh || !sw || !sh) {
      setRemoteUseContain(true);
      return;
    }

    const videoRatio = vw / vh;
    const stageRatio = sw / sh;
    const videoIsPortrait = vh > vw;
    const stageIsPortrait = sh > sw;
    const ratioMismatch = Math.max(videoRatio / stageRatio, stageRatio / videoRatio);

    // Avoid aggressive zoom/crop whenever orientations disagree (e.g. phone 9:16 <-> PC 16:9)
    // or aspect ratios differ significantly (> 1.28x); match Facebook Messenger / FaceTime framing.
    setRemoteUseContain(videoIsPortrait !== stageIsPortrait || ratioMismatch > 1.28);
  }, [isRemoteScreenSharing, remoteVideoRef]);

  useEffect(() => {
    const checkRemoteVideo = () => {
      const videoEl = remoteVideoRef.current;
      if (videoEl && videoEl.srcObject) {
        const videoTracks = (videoEl.srcObject as MediaStream).getVideoTracks();
        setHasRemoteVideo(
          videoTracks.length > 0 && (!isRemoteVideoOff || isRemoteScreenSharing)
        );
      } else {
        setHasRemoteVideo(false);
      }
      evaluateRemoteFit();
    };
    checkRemoteVideo();

    const remoteVideoEl = remoteVideoRef.current;
    if (remoteVideoEl) {
      remoteVideoEl.addEventListener("loadedmetadata", checkRemoteVideo);
      remoteVideoEl.addEventListener("resize", evaluateRemoteFit);
      remoteVideoEl.addEventListener("playing", checkRemoteVideo);
    }

    const stageEl = stageRef.current;
    let ro: ResizeObserver | null = null;
    if (stageEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(evaluateRemoteFit);
      ro.observe(stageEl);
    }
    window.addEventListener("resize", evaluateRemoteFit);

    return () => {
      if (remoteVideoEl) {
        remoteVideoEl.removeEventListener("loadedmetadata", checkRemoteVideo);
        remoteVideoEl.removeEventListener("resize", evaluateRemoteFit);
        remoteVideoEl.removeEventListener("playing", checkRemoteVideo);
      }
      ro?.disconnect();
      window.removeEventListener("resize", evaluateRemoteFit);
    };
  }, [isRemoteVideoOff, isRemoteScreenSharing, remoteVideoRef, evaluateRemoteFit]);

  useEffect(() => {
    evaluateRemoteFit();
  }, [hasRemoteVideo, evaluateRemoteFit]);

  useEffect(() => {
    const syncLocalOrientation = () => {
      if (isScreenSharing) {
        setLocalOrientation("landscape");
        return;
      }
      const el = localVideoRef.current;
      if (!el || !el.videoWidth || !el.videoHeight) return;
      setLocalOrientation(el.videoHeight > el.videoWidth ? "portrait" : "landscape");
    };
    syncLocalOrientation();

    const el = localVideoRef.current;
    if (!el) return;
    el.addEventListener("loadedmetadata", syncLocalOrientation);
    el.addEventListener("resize", syncLocalOrientation);
    el.addEventListener("playing", syncLocalOrientation);
    return () => {
      el.removeEventListener("loadedmetadata", syncLocalOrientation);
      el.removeEventListener("resize", syncLocalOrientation);
      el.removeEventListener("playing", syncLocalOrientation);
    };
  }, [isScreenSharing, videoOff, localVideoRef]);

  // Facebook Messenger "Cuộc gọi đã kết thúc" view
  if (endedInfo) {
    return (
      <div className={styles.container} data-call-state="ended">
        <div className={styles.topBar}>
          <div />
          <button
            type="button"
            aria-label="Đóng cửa sổ cuộc gọi"
            className={styles.closeBtn}
            onClick={handleCloseWindow || handleEndCallLocal}
          >
            <X size={20} />
          </button>
        </div>

        <div className={styles.endedScreen}>
          <div className={styles.avatarRing}>
            <CallAvatar
              src={callerInfo.profilePicture}
              alt={displayName}
              sizes="120px"
              loading={callerLoading}
            />
          </div>
          {callerLoading ? (
            <SkeletonBox className="h-7 w-40 rounded-md" />
          ) : (
            <h2 className={styles.fallbackName}>{displayName}</h2>
          )}
          <p className={styles.fallbackStatus} data-call-ended-title>
            {endedInfo.title}
          </p>
          <p className={styles.endedDuration} data-call-ended-duration>
            {formatClock(endedInfo.durationSeconds)}
          </p>

          <div className={styles.endedActions}>
            {handleCallBack && (
              <div className={styles.endedActionItem}>
                <button
                  type="button"
                  className={styles.endedBtnCallback}
                  onClick={handleCallBack}
                  disabled={restartingCall}
                  aria-label="Gọi lại"
                  title="Gọi lại"
                >
                  {callType === "video" ? <Video size={24} /> : <Phone size={24} />}
                </button>
                <span>{restartingCall ? "Đang gọi..." : "Gọi lại"}</span>
              </div>
            )}

            <div className={styles.endedActionItem}>
              <button
                type="button"
                className={styles.endedBtnClose}
                onClick={handleCloseWindow || handleEndCallLocal}
                aria-label="Đóng"
                title="Đóng"
              >
                <X size={24} />
              </button>
              <span>Đóng</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const showRemoteStream = hasRemoteVideo && (!isRemoteVideoOff || isRemoteScreenSharing);
  const showLocalPip = !videoOff || isScreenSharing;
  const applyRemoteMirror = mirrorRemote && !isRemoteScreenSharing;

  return (
    <div className={styles.container} data-call-state="active">
      {/* Floating top bar */}
      <div className={styles.topBar}>
        <div className={styles.peerBadge}>
          <div className={styles.peerAvatarSmall}>
            <CallAvatar
              src={callerInfo.profilePicture}
              alt={displayName}
              sizes="38px"
              loading={callerLoading}
            />
          </div>
          <div className={styles.peerMeta}>
            {callerLoading ? (
              <SkeletonBox className="h-4 w-24 rounded mb-1" />
            ) : (
              <strong>{displayName}</strong>
            )}
            <span>{isConnected ? formatClock(elapsedSeconds) : callStatus}</span>
          </div>
        </div>

        <div className={styles.topRight}>
          {isScreenSharing && (
            <span className={styles.sharingPill}>
              <MonitorUp size={14} />
              Đang chia sẻ màn hình
            </span>
          )}
          {!isScreenSharing && isRemoteScreenSharing && (
            <span className={styles.sharingPill}>
              <MonitorUp size={14} />
              {displayName} đang chia sẻ màn hình
            </span>
          )}
          {showRemoteStream && !isRemoteScreenSharing && (
            <button
              type="button"
              aria-label={mirrorRemote ? "Tắt lật gương đối phương" : "Bật lật gương đối phương"}
              aria-pressed={mirrorRemote}
              title={mirrorRemote ? "Góc nhìn gương (bấm để đảo)" : "Góc nhìn gốc (bấm để lật gương)"}
              className={`${styles.closeBtn} ${mirrorRemote ? styles.topActionActive : ""}`}
              onClick={() => setMirrorRemote((prev) => !prev)}
            >
              <FlipHorizontal2 size={18} />
            </button>
          )}
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Mở tab mới để lướt app trong khi gọi"
            title="Lướt app ở tab mới (giữ nguyên cuộc gọi)"
            className={styles.closeBtn}
            style={{ textDecoration: "none" }}
          >
            <ExternalLink size={17} />
          </a>
          <button
            type="button"
            aria-label="Kết thúc cuộc gọi"
            className={styles.closeBtn}
            onClick={handleEndCallLocal}
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Full-bleed video stage */}
      <div ref={stageRef} className={styles.stage}>
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          muted
          data-call-media="true"
          className={`${styles.remoteVideo} ${
            isRemoteScreenSharing || remoteUseContain ? styles.remoteVideoContain : ""
          } ${applyRemoteMirror ? styles.remoteVideoMirrored : ""} ${
            showRemoteStream ? "block" : "hidden"
          }`}
        />

        {!showRemoteStream && (
          <div className={styles.fallbackCenter}>
            <div className={styles.avatarRing}>
              <CallAvatar
                src={callerInfo.profilePicture}
                alt={displayName}
                sizes="120px"
                loading={callerLoading}
              />
            </div>
            {callerLoading ? (
              <SkeletonBox className="h-7 w-40 rounded-md" />
            ) : (
              <h2 className={styles.fallbackName}>{displayName}</h2>
            )}
            <p className={styles.fallbackStatus}>
              {isConnected ? formatClock(elapsedSeconds) : callStatus}
            </p>
            {micMuted && <div className={styles.mutedChip}>Micro của bạn đang tắt</div>}
            {callType === "video" && isRemoteVideoOff && isConnected && (
              <p className={styles.fallbackStatus}>Đối phương đang tắt camera</p>
            )}
          </div>
        )}

        {/* PiP local camera / screen share preview */}
        <div
          className={`${styles.localPip} ${
            localOrientation === "portrait"
              ? styles.localPipPortrait
              : localOrientation === "landscape"
              ? styles.localPipLandscape
              : ""
          } ${showLocalPip ? "block" : "hidden"}`}
        >
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            data-call-media="true"
            className={`${styles.localVideo} ${
              isScreenSharing ? styles.localVideoUnmirrored : ""
            }`}
          />
          <span className={styles.pipLabel}>
            {isScreenSharing ? "Màn hình của bạn" : "Bạn"}
          </span>
        </div>
      </div>

      <audio ref={remoteAudioRef} autoPlay playsInline data-call-media="true" />

      {/* Floating Facebook Messenger bottom control dock */}
      <div className={styles.controlDockWrap}>
        {mediaError && <p role="alert" className={styles.sharingPill}>{mediaError}</p>}
        {audioBlocked && onUnlockAudio && (
          <button
            type="button"
            onClick={onUnlockAudio}
            className={styles.sharingPill}
            style={{ pointerEvents: "auto", cursor: "pointer", border: 0 }}
          >
            Bấm để bật loa cuộc gọi
          </button>
        )}
        <div className={styles.controlDock}>
          <button
            type="button"
            className={`${styles.controlBtn} ${micMuted ? styles.controlBtnMuted : ""}`}
            onClick={handleToggleMic}
            title={micMuted ? "Bật micro" : "Tắt micro"}
            aria-label={micMuted ? "Bật micro" : "Tắt micro"}
            aria-pressed={micMuted}
          >
            {micMuted ? <MicOff size={21} /> : <Mic size={21} />}
          </button>

          <button
            type="button"
            className={`${styles.controlBtn} ${
              videoOff && !isScreenSharing ? styles.controlBtnMuted : ""
            }`}
            onClick={handleToggleVideo}
            title={videoOff ? "Bật camera" : "Tắt camera"}
            aria-label={videoOff ? "Bật camera" : "Tắt camera"}
            aria-pressed={!videoOff}
          >
            {videoOff && !isScreenSharing ? <VideoOff size={21} /> : <Video size={21} />}
          </button>

          {canShareScreen && handleToggleScreenShare && (
            <button
              type="button"
              className={`${styles.controlBtn} ${
                isScreenSharing ? styles.controlBtnActive : ""
              }`}
              onClick={handleToggleScreenShare}
              title={isScreenSharing ? "Dừng chia sẻ màn hình" : "Chia sẻ màn hình"}
              aria-label={isScreenSharing ? "Dừng chia sẻ màn hình" : "Chia sẻ màn hình"}
              aria-pressed={isScreenSharing}
            >
              {isScreenSharing ? <MonitorOff size={21} /> : <MonitorUp size={21} />}
            </button>
          )}

          <button
            type="button"
            className={styles.controlBtn}
            title="Thêm người"
            aria-label="Thêm người"
            onClick={onAddPeople}
            disabled={!onAddPeople}
          >
            <UserPlus size={20} />
          </button>

          <button
            type="button"
            className={`${styles.controlBtn} ${styles.controlBtnEnd}`}
            onClick={handleEndCallLocal}
            title="Kết thúc cuộc gọi"
            aria-label="Kết thúc cuộc gọi"
          >
            <PhoneOff size={21} />
          </button>
        </div>
      </div>
    </div>
  );
}
