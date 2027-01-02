"use client";

import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
  useMemo,
  useCallback,
  useId,
} from "react";
import { FaExpand } from "react-icons/fa";
import { BsPauseFill } from "react-icons/bs";
import { HiMiniPlay } from "react-icons/hi2";
import { Volume2, VolumeX } from "lucide-react";
import { getCompatibleVideoUrl, getOptimizedImageUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import {
  getCachedMediaDuration,
  setCachedMediaDuration,
} from "@/utils/mediaDurationCache";
import {
  applyVideoCrossOrigin,
  canRouteVideoAudio,
  prepareVideoAudio,
  releaseVideoAudio,
  claimSharedVideo,
  isSharedVideoUnlocked,
  markSharedVideoUnlocked,
  primeSharedVideoOnGesture,
  releaseSharedVideo,
  shouldUseVideoCrossOrigin,
  subscribeMediaGestureUnlock,
} from "@/utils/iosVideoPool";
import { isIOSStandalonePwa } from "@/components/common/IOSDetector";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;
import {
  acquireVideoModalLock,
  clearActivePlayingVideo,
  consumeLastModalVideoState,
  takeFeedResume,
  getGlobalMutedState,
  getGlobalVolumeState,
  isVideoModalLocked,
  peekLastModalVideoState,
  registerExclusiveVideoPlay,
  releaseVideoModalLock,
  setActiveModalPlayback,
  setGlobalMutedState,
  setGlobalVolumeState,
  subscribeGlobalMute,
  subscribeGlobalVolume,
  subscribeModalLock,
} from "./videoPlayerCoordinator";
import {
  isActiveCallMediaLocked,
  subscribeActiveCallMediaLock,
} from "@/utils/callMediaLock";
import styles from "./VideoPlayer.module.scss";

export {
  acquireVideoModalLock,
  isVideoModalLocked,
  registerExclusiveVideoPlay,
  releaseVideoModalLock,
};

interface VideoPlayerProps {
  src: string;
  postId?: string;
  slideIndex?: number;
  posterUrl?: string;
  caption?: string;
  initialTime?: number;
  className?: string;
  objectFit?: "cover" | "contain";
  onClick?: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
  onLoadedMetadata?: (e: React.SyntheticEvent<HTMLVideoElement, Event>) => void;
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
  onMuteChange?: (muted: boolean) => void;
  onVideoElement?: (el: HTMLVideoElement | null) => void;
  autoPlay?: boolean;
  /** Temporarily pause/resume playback (e.g. while Reels is scrolling) without releasing the shared pool. */
  suspended?: boolean;
  /** Hard-pause playback (e.g. while Comment sheet or fullscreen overlay covers the video) and block all auto-resume paths until cleared. */
  forcePaused?: boolean;
  /** Play the incoming slide silently without changing the user's mute preference. */
  silentPreview?: boolean;
  routeEmbeddedAudio?: boolean;
  loop?: boolean;
  muted?: boolean;
  playsInline?: boolean;
  preload?: "auto" | "metadata" | "none";
  preloadPreview?: boolean;
  showFullscreen?: boolean;
  isModalPlayer?: boolean;
  compact?: boolean;
  useSharedPool?: boolean;
  showProgressBar?: boolean;
  showVolumeSlider?: boolean;
  onExpand?: (currentTime: number) => void;
  containerStyle?: React.CSSProperties;
  style?: React.CSSProperties;
}

const VideoPlayer = forwardRef<HTMLVideoElement, VideoPlayerProps>(
  (
    {
      src,
      postId,
      slideIndex,
      posterUrl: posterUrlProp,
      caption,
      initialTime = 0,
      className,
      objectFit = "cover",
      onClick,
      onLoadedMetadata,
      onPlay,
      onPause,
      onEnded,
      onMuteChange,
      onVideoElement,
      autoPlay = false,
      suspended = false,
      forcePaused = false,
      silentPreview = false,
      routeEmbeddedAudio = false,
      loop = true,
      muted: mutedProp,
      playsInline = true,
      preload: preloadProp,
      preloadPreview = false,
      showFullscreen = false,
      isModalPlayer = false,
      compact = false,
      useSharedPool = false,
      showProgressBar = true,
      showVolumeSlider: allowVolumeSlider = true,
      onExpand,
      containerStyle,
      style,
    },
    ref,
  ) => {
    const ownerId = useId();
    const localRef = useRef<HTMLVideoElement>(null);
    const sharedSlotRef = useRef<HTMLDivElement>(null);
    const sharedVideoRef = useRef<HTMLVideoElement | null>(null);
    const hideBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );
    // Track whether this video was temporarily muted solely by browser autoplay policy (not by user)
    const policyMutedRef = useRef(false);
    const lastPolicyUnlockAtRef = useRef(0);
    const userPausedRef = useRef(false);
    const modalPausedByLock = useRef(false);
    const hasSeekedInitialRef = useRef(!(isModalPlayer && initialTime > 0.1));
    const modalSeekFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const modalPausedTimeRef = useRef<number | null>(null);
    const prevAutoPlayRef = useRef(autoPlay);
    const suspendedRef = useRef(suspended);
    suspendedRef.current = suspended;
    // A snap changes audibility, not the pool lease or playback position.
    const silentPreviewRef = useRef(silentPreview);
    silentPreviewRef.current = silentPreview;
    const forcePausedRef = useRef(forcePaused);
    forcePausedRef.current = forcePaused;

    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isPlayingState, setIsPlayingState] = useState(false);
    const [isMutedState, setIsMutedState] = useState<boolean>(
      mutedProp !== undefined ? mutedProp : getGlobalMutedState(),
    );
    const [policyMutedUi, setPolicyMutedUi] = useState(false);
    const [sharedActive, setSharedActive] = useState(false);
    const [sharedFrameReady, setSharedFrameReady] = useState(false);
    const [volumeState, setVolumeState] = useState<number>(
      getGlobalVolumeState(),
    );
    const [showVolumeSlider, setShowVolumeSlider] = useState(false);
    const [isDraggingVolume, setIsDraggingVolume] = useState(false);
    const volumeTrackRef = useRef<HTMLDivElement>(null);
    const volumeCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );
    const [showControls, setShowControls] = useState(false);
    const [showCenterBadge, setShowCenterBadge] = useState(false);
    const [badgeIcon, setBadgeIcon] = useState<"play" | "pause">("pause");
    const [badgeSeq, setBadgeSeq] = useState(0);
    const [hasError, setHasError] = useState(false);
    const [hasFirstFrame, setHasFirstFrame] = useState(false);
    const [posterLoaded, setPosterLoaded] = useState(false);
    const [posterFailed, setPosterFailed] = useState(false);
    const [posterDismissed, setPosterDismissed] = useState(false);
    const [fallbackStage, setFallbackStage] = useState<0 | 1 | 2>(0);
    const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const posterImgRef = useRef<HTMLImageElement>(null);

    const onPlayRef = useRef(onPlay);
    const onPauseRef = useRef(onPause);
    const onEndedRef = useRef(onEnded);
    const onLoadedMetadataRef = useRef(onLoadedMetadata);
    const fallbackStageRef = useRef(fallbackStage);
    const initialTimeRef = useRef(initialTime);
    const classNameRef = useRef(className);
    const styleRef = useRef(style);
    onPlayRef.current = onPlay;
    onPauseRef.current = onPause;
    onEndedRef.current = onEnded;
    onLoadedMetadataRef.current = onLoadedMetadata;
    fallbackStageRef.current = fallbackStage;
    initialTimeRef.current = initialTime;
    classNameRef.current = className;
    styleRef.current = style;

    const shouldUseSharedPool = Boolean(
      useSharedPool && autoPlay && !isModalPlayer && !compact,
    );

    const primarySrc = useMemo(() => getCompatibleVideoUrl(src), [src]);
    const compatibleSrc = useMemo(() => {
      if (fallbackStage === 2 && src && src !== primarySrc) return src;
      return primarySrc;
    }, [fallbackStage, primarySrc, src]);
    const routeAudio = routeEmbeddedAudio && fallbackStage === 0 && canRouteVideoAudio(compatibleSrc);
    const posterSrc = useMemo(
      () =>
        getOptimizedImageUrl(
          posterUrlProp || getVideoPosterUrl(src),
          undefined,
          compact ? "thumb" : "feed",
        ),
      [posterUrlProp, src, compact],
    );

    const getActiveVideo = useCallback((): HTMLVideoElement | null => {
      return sharedVideoRef.current || localRef.current;
    }, []);

    useEffect(() => {
      userPausedRef.current = false;
      setHasError(false);
      setHasFirstFrame(false);
      setSharedFrameReady(false);
      setPosterLoaded(false);
      setPosterFailed(false);
      setPosterDismissed(false);
      setFallbackStage(0);
      setCurrentTime(0);
      hasSeekedInitialRef.current = !(isModalPlayer && initialTimeRef.current > 0.1);
      if (modalSeekFallbackTimerRef.current) {
        clearTimeout(modalSeekFallbackTimerRef.current);
        modalSeekFallbackTimerRef.current = null;
      }
      setDuration(getCachedMediaDuration(src));
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      return () => {
        if (retryTimerRef.current) {
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }
      };
    }, [src, isModalPlayer]);

    useEffect(() => {
      setPosterLoaded(false);
      const img = posterImgRef.current;
      if (posterSrc && img && img.complete && img.naturalWidth > 0) {
        setPosterLoaded(true);
      }
    }, [posterSrc]);

    const expectsPoster = Boolean(posterSrc) && !posterFailed;
    const effectivePreload = preloadPreview && !expectsPoster
      ? "auto"
      : preloadProp ?? (autoPlay || isModalPlayer ? "auto" : "metadata");
    // Keep an already decoded, muted preview above the pool until its first frame.
    const [previewSrc, setPreviewSrc] = useState<string>();
    const keepLocalPreview = shouldUseSharedPool && !sharedFrameReady &&
      !expectsPoster && !!previewSrc && previewSrc === compatibleSrc;
    const shouldAttachLocalSrc =
      (!shouldUseSharedPool || keepLocalPreview) && effectivePreload !== "none";
    useEffect(() => {
      if (!shouldAttachLocalSrc) setPreviewSrc(undefined);
    }, [shouldAttachLocalSrc]);
    // A detached local video cannot cover the slide, even if it played before.
    const isVideoFrameVisibleForPoster = shouldUseSharedPool
      ? sharedActive && sharedFrameReady
      : shouldAttachLocalSrc && hasFirstFrame;
    useEffect(() => {
      if (!isVideoFrameVisibleForPoster) {
        setPosterDismissed(false);
        return;
      }
      const timer = window.setTimeout(() => setPosterDismissed(true), 220);
      return () => window.clearTimeout(timer);
    }, [isVideoFrameVisibleForPoster]);

    useImperativeHandle(
      ref,
      () =>
        (sharedActive
          ? sharedVideoRef.current || localRef.current
          : localRef.current) as HTMLVideoElement,
      [sharedActive],
    );

    useEffect(() => {
      onMuteChange?.(isMutedState);
    }, [isMutedState, onMuteChange]);

    useEffect(() => {
      onVideoElement?.(getActiveVideo());
      return () => {
        onVideoElement?.(null);
      };
    }, [onVideoElement, compatibleSrc, sharedActive, getActiveVideo]);

    useEffect(() => {
      const video = localRef.current;
      if (!video || !routeAudio || shouldUseSharedPool) return;
      return () => releaseVideoAudio(video);
    }, [routeAudio, shouldUseSharedPool, compatibleSrc]);

    // Sync with global mute preference when muted prop isn't forced
    useEffect(() => {
      if (mutedProp !== undefined) {
        setIsMutedState(mutedProp);
        return;
      }
      if (!policyMutedRef.current) {
        setIsMutedState(getGlobalMutedState());
      }
      return subscribeGlobalMute((m: boolean) => {
        policyMutedRef.current = false;
        setPolicyMutedUi(false);
        setIsMutedState(m);
      });
    }, [mutedProp]);

    // Sync global volume & keep DOM video.muted / video.volume synced
    const muteActiveVideo = useCallback(() => {
      const video = sharedVideoRef.current;
      if (video) video.muted = silentPreviewRef.current || policyMutedRef.current || (!isModalPlayer && isVideoModalLocked()) || (mutedProp ?? getGlobalMutedState());
    }, [isModalPlayer, mutedProp]);
    useEffect(() => {
      muteActiveVideo();
      return subscribeGlobalMute(muteActiveVideo);
    }, [isMutedState, silentPreview, muteActiveVideo]);
    useEffect(() => {
      return subscribeGlobalVolume((v: number) => setVolumeState(v));
    }, []);

    useEffect(() => {
      const effectiveMuted =
        silentPreviewRef.current || policyMutedRef.current || (!isModalPlayer && isVideoModalLocked()) || isMutedState;
      if (sharedVideoRef.current) {
        sharedVideoRef.current.muted = effectiveMuted;
        sharedVideoRef.current.volume = volumeState;
      }
      if (localRef.current) {
        localRef.current.muted = shouldUseSharedPool || mutedProp === true || effectiveMuted;
        localRef.current.volume = volumeState;
      }
    }, [isMutedState, volumeState, sharedActive, shouldUseSharedPool, isModalPlayer, silentPreview, mutedProp]);

    // Set initial playback timestamp when provided (e.g. opening modal from feed)
    useEffect(() => {
      setHasError(false);
      const video = getActiveVideo();
      // The shared element is positioned when claimed; seeking it again while it plays stalls iOS.
      if (video && initialTime > 0 && video !== sharedVideoRef.current) {
        video.currentTime = initialTime;
        setCurrentTime(initialTime);
      }
    }, [initialTime, compatibleSrc, getActiveVideo]);

    // Attempt autoplay with sound first; only fall back to temporary mute on NotAllowedError
    const attemptPlay = useCallback(
      (targetVideo?: HTMLVideoElement | null) => {
        const video = targetVideo ?? getActiveVideo();
        if (!video) return;
        if (isActiveCallMediaLocked()) {
          if (!video.paused) video.pause();
          return;
        }
        if (!isModalPlayer && isVideoModalLocked()) {
          if (!video.paused) video.pause();
          return;
        }
        if (
          !autoPlay ||
          suspendedRef.current ||
          forcePausedRef.current ||
          userPausedRef.current ||
          video.dataset.userPaused
        )
          return;

        const baseDesiredMuted =
          mutedProp !== undefined ? mutedProp : getGlobalMutedState();
        // Only a real gesture clears a previous browser-policy rejection.
        const desiredMuted = silentPreviewRef.current || policyMutedRef.current || baseDesiredMuted;
        video.muted = desiredMuted;
        video.volume = getGlobalVolumeState();
        if (!silentPreviewRef.current) setIsMutedState(desiredMuted);

        if (routeAudio) prepareVideoAudio(video);
        const playPromise = video.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              if (video !== getActiveVideo()) return;
              if (!video.muted) {
                policyMutedRef.current = false;
                setPolicyMutedUi(false);
                markSharedVideoUnlocked();
              }
            })
            .catch((err: unknown) => {
              if (video !== getActiveVideo()) return;
              const errName =
                err && typeof err === "object" && "name" in err
                  ? String((err as { name?: unknown }).name)
                  : "";
              if (errName !== "NotAllowedError" || video.muted) return;
              policyMutedRef.current = true;
              setPolicyMutedUi(true);
              video.muted = true;
              setIsMutedState(true);
              video.play().catch(() => {});
            });
        }
      },
      [autoPlay, isModalPlayer, mutedProp, getActiveVideo, routeAudio],
    );

    // Claim the persistent shared <video> element synchronously before paint when active so iOS Safari
    // keeps unmuted playback unlocked and starts frame decode with zero post-paint delay.
    useIsomorphicLayoutEffect(() => {
      if (!shouldUseSharedPool) {
        if (sharedVideoRef.current) {
          sharedVideoRef.current = null;
          releaseSharedVideo(ownerId);
          setSharedActive(false);
          setSharedFrameReady(false);
          setPolicyMutedUi(false);
        }
        return;
      }

      const slot = sharedSlotRef.current;
      if (!slot) return;

      // Ensure the dormant local <video> never plays alongside the shared pool element
      if (localRef.current) {
        if (!localRef.current.paused) localRef.current.pause();
        localRef.current.muted = true;
      }

      let disposed = false;
      let attachedVideo: HTMLVideoElement | null = null;
      let detachListeners: (() => void) | null = null;

      const handleReleased = () => {
        if (disposed) return;
        disposed = true;
        detachListeners?.();
        detachListeners = null;
        if (attachedVideo) {
          clearActivePlayingVideo(attachedVideo);
        }
        sharedVideoRef.current = null;
        setSharedActive(false);
        setSharedFrameReady(false);
        setPosterDismissed(false);
        setIsPlayingState(false);
        setPolicyMutedUi(false);
      };

      const expectedSrc = compatibleSrc;
      const video = claimSharedVideo(
        ownerId,
        slot,
        handleReleased,
        expectedSrc,
        routeAudio,
      );
      if (!video) return;
      attachedVideo = video;
      sharedVideoRef.current = video;

      const isCurrent = () =>
        !disposed &&
        sharedVideoRef.current === video &&
        video.dataset.poolSrc === expectedSrc;

      video.className = [styles.video, classNameRef.current || ""]
        .filter(Boolean)
        .join(" ");
      video.style.position = "absolute";
      video.style.inset = "0";
      video.style.objectFit = objectFit;
      video.style.width = "100%";
      video.style.height = "100%";
      video.style.visibility = "visible";
      video.style.borderRadius =
        styleRef.current?.borderRadius !== undefined
          ? String(styleRef.current.borderRadius)
          : "";
      video.controls = false;
      video.removeAttribute("controls");
      video.loop = loop;
      video.playsInline = playsInline;
      video.setAttribute("playsinline", "true");
      video.setAttribute("webkit-playsinline", "true");
      video.preload = "auto";
      applyVideoCrossOrigin(video, expectedSrc, routeAudio);

      const desiredMuted =
        policyMutedRef.current || (mutedProp !== undefined ? mutedProp : getGlobalMutedState());
      video.muted = silentPreviewRef.current || desiredMuted;
      video.volume = getGlobalVolumeState();
      setIsMutedState(desiredMuted);

      const trackPlaybackTime = showProgressBar || isModalPlayer;

      const syncValidDuration = (v: HTMLVideoElement) => {
        if (Number.isFinite(v.duration) && v.duration > 0) {
          setCachedMediaDuration(expectedSrc, v.duration);
          if (trackPlaybackTime) {
            setDuration(v.duration);
          }
        }
      };

      const hasDecodedDims = (v: HTMLVideoElement) =>
        v.videoWidth > 0 && v.videoHeight > 0;

      const claimedAt = Date.now();
      let resumes = 0;
      let resumeTimer: number | undefined;
      let presentedFrameScheduled = false;
      const markPresentedFrame = () => {
        if (!isCurrent() || !hasDecodedDims(video)) return;
        setSharedFrameReady(true);
        setHasFirstFrame(true);
      };
      const schedulePresentedFrame = () => {
        if (presentedFrameScheduled || !hasDecodedDims(video)) return;
        presentedFrameScheduled = true;
        const rvfc = (
          video as HTMLVideoElement & {
            requestVideoFrameCallback?: (cb: () => void) => number;
          }
        ).requestVideoFrameCallback;
        if (typeof rvfc === "function") {
          rvfc.call(video, () => {
            presentedFrameScheduled = false;
            markPresentedFrame();
          });
          return;
        }
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            presentedFrameScheduled = false;
            markPresentedFrame();
          });
        });
      };

      const handleTimeUpdate = () => {
        if (!isCurrent()) return;
        syncValidDuration(video);
        const t = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        if (t > 0 && hasDecodedDims(video)) {
          schedulePresentedFrame();
        }
        if (trackPlaybackTime) {
          setCurrentTime(t);
        }
      };

      const handleDurationChange = () => {
        if (!isCurrent()) return;
        syncValidDuration(video);
      };

      const handleLoadedMetadata = (ev: Event) => {
        if (!isCurrent()) return;
        syncValidDuration(video);
        if (initialTimeRef.current > 0 && video.currentTime < 0.1) {
          video.currentTime = initialTimeRef.current;
        }
        onLoadedMetadataRef.current?.({
          nativeEvent: ev,
          currentTarget: video,
          target: video,
        } as unknown as React.SyntheticEvent<HTMLVideoElement, Event>);
      };

      const handleVideoResize = () => {
        if (!isCurrent()) return;
        // Dimensions alone do not prove iOS has presented a clean frame.
      };

      const handleLoadedData = () => {
        if (!isCurrent()) return;
        syncValidDuration(video);
        setHasError(false);
        if (autoPlay && video.paused && !userPausedRef.current) {
          attemptPlay(video);
        }
      };

      const handleCanPlay = () => {
        if (!isCurrent()) return;
        syncValidDuration(video);
        setHasError(false);
        if (autoPlay && video.paused && !userPausedRef.current) {
          attemptPlay(video);
        }
      };

      const handlePlaying = () => {
        if (!isCurrent()) return;
        if (isActiveCallMediaLocked() || (!isModalPlayer && isVideoModalLocked())) {
          video.pause();
          return;
        }
        registerExclusiveVideoPlay(video);
        schedulePresentedFrame();
        setIsPlayingState(true);
        if (!video.muted) {
          policyMutedRef.current = false;
          setPolicyMutedUi(false);
          markSharedVideoUnlocked();
        }
      };

      const handlePlay = () => {
        if (!isCurrent()) return;
        if (isActiveCallMediaLocked() || (!isModalPlayer && isVideoModalLocked())) {
          video.pause();
          return;
        }
        registerExclusiveVideoPlay(video);
        userPausedRef.current = false;
        delete video.dataset.userPaused;
        setIsPlayingState(true);
        onPlayRef.current?.();
      };

      const handlePause = () => {
        if (!isCurrent()) return;
        setIsPlayingState(false);
        onPauseRef.current?.();
        // iOS can stop the moved element just after it opens and no media event restarts it.
        // Retry with sound, then muted; later pauses (lock screen, headphones) are left alone.
        if (resumes >= 2 || Date.now() - claimedAt > 4000) return;
        window.clearTimeout(resumeTimer);
        resumeTimer = window.setTimeout(() => {
          if (!isCurrent() || !video.paused || video.ended || document.hidden) return;
          if (userPausedRef.current || video.dataset.userPaused) return;
          resumes += 1;
          if (resumes === 2) {
            policyMutedRef.current = true;
            setPolicyMutedUi(true);
          }
          attemptPlay(video);
        }, 250);
      };

      const handleError = () => {
        if (!isCurrent()) return;
        const stage = fallbackStageRef.current;
        if (stage === 0) {
          setFallbackStage(1);
          if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
          retryTimerRef.current = setTimeout(() => {
            if (!isCurrent()) return;
            video.load();
            if (autoPlay && !userPausedRef.current) {
              attemptPlay(video);
            }
          }, 900);
          return;
        }
        if (stage === 1 && src && src !== primarySrc) {
          setFallbackStage(2);
          return;
        }
        setHasError(true);
      };

      video.addEventListener("timeupdate", handleTimeUpdate);
      video.addEventListener("durationchange", handleDurationChange);
      video.addEventListener("loadedmetadata", handleLoadedMetadata);
      video.addEventListener("resize", handleVideoResize);
      video.addEventListener("loadeddata", handleLoadedData);
      video.addEventListener("canplay", handleCanPlay);
      video.addEventListener("playing", handlePlaying);
      video.addEventListener("play", handlePlay);
      video.addEventListener("pause", handlePause);
      video.addEventListener("error", handleError);

      detachListeners = () => {
        video.removeEventListener("timeupdate", handleTimeUpdate);
        video.removeEventListener("durationchange", handleDurationChange);
        video.removeEventListener("loadedmetadata", handleLoadedMetadata);
        video.removeEventListener("resize", handleVideoResize);
        video.removeEventListener("loadeddata", handleLoadedData);
        video.removeEventListener("canplay", handleCanPlay);
        video.removeEventListener("playing", handlePlaying);
        video.removeEventListener("play", handlePlay);
        video.removeEventListener("pause", handlePause);
        video.removeEventListener("error", handleError);
      };

      const handoff = takeFeedResume(postId, src);
      if (handoff !== null) {
        initialTimeRef.current = handoff;
        // The modal-lock release runs after this claim; drop the pre-overlay time so it can't rewind.
        modalPausedTimeRef.current = null;
      }

      const srcChanged =
        video.dataset.poolSrc !== expectedSrc ||
        Boolean(video.error) ||
        (!video.getAttribute("src") && !video.currentSrc);
      if (srcChanged) {
        setSharedFrameReady(false);
        setHasFirstFrame(false);
        setDuration(getCachedMediaDuration(expectedSrc));
        setCurrentTime(0);
        video.pause();
        video.dataset.poolSrc = expectedSrc;
        video.src = expectedSrc;
        video.load();
        // A re-render resets initialTimeRef before metadata arrives, so seek the handoff here.
        if (handoff !== null) {
          video.addEventListener(
            "loadedmetadata",
            () => {
              if (!disposed && video.dataset.poolSrc === expectedSrc) video.currentTime = handoff;
            },
            { once: true },
          );
        }
      } else if (video.readyState >= 2 && hasDecodedDims(video)) {
        // Same element reused (e.g. feed -> reels overlay): resume at the handed-off time.
        const resumeAt = initialTimeRef.current;
        // Seeking to (nearly) the current position still stalls decode, so leave it running.
        // A still-playing element was handed over live, however far it has moved on.
        const continuing = !video.ended && (video.paused === false ||
          (resumeAt > 0 && Math.abs(video.currentTime - resumeAt) < 0.5));
        if (!continuing && (resumeAt > 0 || video.ended || video.currentTime > 0.4)) {
          try {
            video.currentTime = resumeAt > 0 ? resumeAt : 0;
          } catch {
            // Ignore seek errors
          }
        }
        // The moved element already holds the live frame; covering it with the poster would flash.
        setSharedFrameReady(continuing);
        setHasFirstFrame(continuing);
        if (continuing) setPosterDismissed(true);
        else schedulePresentedFrame();
        if (!isNaN(video.duration) && video.duration > 0) {
          setCachedMediaDuration(expectedSrc, video.duration);
          setDuration(video.duration);
        }
        setCurrentTime(video.currentTime || 0);
      } else {
        // Metadata may already be loaded, so `loadedmetadata` will not fire again.
        if (video.readyState >= 1 && initialTimeRef.current > 0 && video.paused !== false) {
          video.currentTime = initialTimeRef.current;
        }
        setSharedFrameReady(false);
        setHasFirstFrame(false);
      }

      setSharedActive(true);
      attemptPlay(video);

      return () => {
        if (!disposed) {
          disposed = true;
          detachListeners?.();
          detachListeners = null;
          sharedVideoRef.current = null;
          releaseSharedVideo(ownerId);
          setSharedActive(false);
          setSharedFrameReady(false);
          setIsPlayingState(false);
          setPolicyMutedUi(false);
        }
      };
    }, [
      shouldUseSharedPool,
      ownerId,
      compatibleSrc,
      routeAudio,
      loop,
      playsInline,
      objectFit,
      autoPlay,
      isModalPlayer,
      showProgressBar,
      mutedProp,
      attemptPlay,
      primarySrc,
      src,
    ]);

    // Hard-pause playback immediately when covered by a sheet/overlay (e.g. Comment drawer)
    // and prevent any media event or autoplay path from restarting it until forcePaused clears.
    useIsomorphicLayoutEffect(() => {
      const video = getActiveVideo();
      if (!video) return;
      if (forcePaused) {
        if (!video.paused) {
          video.pause();
        }
        setIsPlayingState(false);
        return;
      }
      if (
        autoPlay &&
        !suspendedRef.current &&
        !userPausedRef.current &&
        !video.dataset.userPaused &&
        !isActiveCallMediaLocked() &&
        (isModalPlayer || !isVideoModalLocked())
      ) {
        attemptPlay(video);
      }
    }, [forcePaused, autoPlay, isModalPlayer, attemptPlay, getActiveVideo]);

    // Pause/resume without releasing the shared pool or remounting the <video> (mobile Reels swipe).
    useEffect(() => {
      if (!shouldUseSharedPool) return;
      const video = getActiveVideo();
      if (!video) return;
      if (suspended) {
        if (!video.paused) video.pause();
        return;
      }
      if (forcePausedRef.current) {
        if (!video.paused) video.pause();
        return;
      }
      if (
        autoPlay &&
        !userPausedRef.current &&
        !video.dataset.userPaused &&
        !isActiveCallMediaLocked() &&
        (isModalPlayer || !isVideoModalLocked())
      ) {
        attemptPlay(video);
      }
    }, [suspended, shouldUseSharedPool, autoPlay, attemptPlay, getActiveVideo, isModalPlayer]);

    // Run autoplay / pause for non-pooled videos whenever visibility or source changes
    useEffect(() => {
      const video = localRef.current;
      if (!video) return;
      const turnedActive = autoPlay && !prevAutoPlayRef.current;
      prevAutoPlayRef.current = autoPlay;
      if (shouldUseSharedPool) {
        if (!video.paused) video.pause();
        return;
      }
      if (turnedActive && (!isModalPlayer || initialTimeRef.current <= 0)) {
        userPausedRef.current = false;
        delete video.dataset.userPaused;
      }
      if (isActiveCallMediaLocked() || forcePausedRef.current) {
        if (!video.paused) video.pause();
        return;
      }
      if (!isModalPlayer && isVideoModalLocked()) {
        if (!video.paused) video.pause();
        video.muted = true;
        return;
      }
      if (autoPlay && !userPausedRef.current && !video.dataset.userPaused) {
        attemptPlay(video);
      } else if (!autoPlay) {
        if (!video.paused) video.pause();
        video.muted = true;
      }
    }, [
      autoPlay,
      compatibleSrc,
      isModalPlayer,
      attemptPlay,
      shouldUseSharedPool,
    ]);

    // If browser/iOS autoplay policy forced temporary mute before a valid gesture,
    // unlock audio synchronously on pointerdown / touchend / click / keydown (preventing React re-renders from re-muting).
    useEffect(() => {
      if (mutedProp !== undefined) return;
      const unlockAudio = () => {
        const video = getActiveVideo();
        if (
          !video ||
          !autoPlay ||
          userPausedRef.current ||
          video.dataset.userPaused ||
          getGlobalMutedState() ||
          silentPreviewRef.current ||
          (!policyMutedRef.current && !video.muted && !video.paused && isSharedVideoUnlocked())
        ) {
          return;
        }
        if (isActiveCallMediaLocked() || forcePausedRef.current) return;
        if (!isModalPlayer && isVideoModalLocked()) return;

        const wasPolicyMuted = policyMutedRef.current || video.muted;
        // Update DOM + React state synchronously so onTimeUpdate re-renders never flip <video muted={true}> back!
        video.muted = false;
        video.volume = getGlobalVolumeState();
        policyMutedRef.current = false;
        setPolicyMutedUi(false);
        setIsMutedState(false);
        if (wasPolicyMuted) {
          lastPolicyUnlockAtRef.current = Date.now();
        }

        if (routeAudio) prepareVideoAudio(video);
        const playPromise = video.play();
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              if (video !== getActiveVideo()) return;
              markSharedVideoUnlocked();
              primeSharedVideoOnGesture();
            })
            .catch((err: unknown) => {
              if (video !== getActiveVideo()) return;
              const errName =
                err && typeof err === "object" && "name" in err
                  ? String((err as { name?: unknown }).name)
                  : "";
              if (errName !== "NotAllowedError") return;
              // Gesture did not qualify for iOS unmute: keep muted playback running & stay armed!
              policyMutedRef.current = true;
              setPolicyMutedUi(true);
              video.muted = true;
              setIsMutedState(true);
              if (
                video.paused &&
                autoPlay &&
                !userPausedRef.current &&
                !video.dataset.userPaused
              ) {
                video.play().catch(() => {});
              }
            });
        }
      };

      return subscribeMediaGestureUnlock(unlockAudio);
    }, [mutedProp, autoPlay, isModalPlayer, getActiveVideo, routeAudio]);

    // A Home Screen app is suspended and resumed, not reloaded: iOS can bring the element back
    // paused, errored, or "playing" with no sound, and no media event restarts it.
    useEffect(() => {
      if (!autoPlay || !isIOSStandalonePwa()) return;
      let wasHidden = false;
      const onVisibility = () => {
        if (document.visibilityState !== "visible") {
          wasHidden = true;
          return;
        }
        if (!wasHidden) return;
        wasHidden = false;
        const video = getActiveVideo();
        if (!video || userPausedRef.current || video.dataset.userPaused) return;
        if (video.error) video.load();
        // A fresh pause/play reattaches the audio output; attemptPlay keeps every other guard.
        else if (!video.paused) video.pause();
        attemptPlay(video);
      };
      document.addEventListener("visibilitychange", onVisibility);
      return () => document.removeEventListener("visibilitychange", onVisibility);
    }, [autoPlay, attemptPlay, getActiveVideo]);

    // Pause ALL post/feed/Reels/modal videos immediately while any direct or group call is active (same-tab or cross-tab)
    useEffect(() => {
      const listener = (callLocked: boolean) => {
        const video = getActiveVideo();
        if (!video) return;
        if (callLocked) {
          if (!video.paused) {
            video.pause();
          }
        } else if (
          autoPlay &&
          !forcePausedRef.current &&
          !userPausedRef.current &&
          !video.dataset.userPaused &&
          (isModalPlayer || !isVideoModalLocked())
        ) {
          attemptPlay(video);
        }
      };
      return subscribeActiveCallMediaLock(listener);
    }, [isModalPlayer, autoPlay, attemptPlay, getActiveVideo]);

    // Subscribe feed videos to modal lock so background videos pause+mute immediately on open & resume from synced modal state (or exact paused position if another post) on close
    useEffect(() => {
      if (isModalPlayer) return;
      const listener = (locked: boolean) => {
        const video = getActiveVideo();
        if (!video) return;
        if (locked) {
          modalPausedByLock.current = autoPlay && !video.paused && !userPausedRef.current && !video.dataset.userPaused;
          if (modalPausedTimeRef.current === null && Number.isFinite(video.currentTime)) {
            modalPausedTimeRef.current = video.currentTime;
          }
          if (!video.paused) {
            video.pause();
          }
          video.muted = true;
        } else {
          const pendingState = peekLastModalVideoState();
          const matchesThisVideo = Boolean(
            pendingState &&
              pendingState.src === compatibleSrc &&
              (!postId || !pendingState.postId || pendingState.postId === postId) &&
              (slideIndex === undefined ||
                pendingState.slideIndex === undefined ||
                pendingState.slideIndex === slideIndex),
          );
          const resumeAt = matchesThisVideo && pendingState
            ? pendingState.currentTime
            : modalPausedTimeRef.current;
          if (matchesThisVideo) {
            consumeLastModalVideoState();
          }
          modalPausedTimeRef.current = null;
          const wasPlayingBeforeModalLock = modalPausedByLock.current;
          modalPausedByLock.current = false;
          if (
            resumeAt !== null &&
            Number.isFinite(resumeAt) &&
            Math.abs(video.currentTime - resumeAt) > 0.05
          ) {
            video.currentTime = resumeAt;
            setCurrentTime(resumeAt);
          }
          const desiredMuted =
            mutedProp !== undefined ? mutedProp : getGlobalMutedState();
          video.muted = silentPreviewRef.current || desiredMuted;
          video.volume = getGlobalVolumeState();
          setIsMutedState(desiredMuted);
          const mayResume = wasPlayingBeforeModalLock &&
            autoPlay &&
            !forcePausedRef.current &&
            !userPausedRef.current &&
            !video.dataset.userPaused &&
            !isActiveCallMediaLocked();
          if (mayResume) attemptPlay(video);
        }
      };
      return subscribeModalLock(listener);
    }, [isModalPlayer, compatibleSrc, postId, slideIndex, mutedProp, autoPlay, attemptPlay, getActiveVideo]);

    useEffect(() => {
      const video = localRef.current;
      return () => {
        if (video) {
          if (!video.paused) video.pause();
          video.muted = true;
          clearActivePlayingVideo(video);
        }
        releaseSharedVideo(ownerId);
        if (hideBadgeTimerRef.current) {
          clearTimeout(hideBadgeTimerRef.current);
        }
        if (modalSeekFallbackTimerRef.current) {
          clearTimeout(modalSeekFallbackTimerRef.current);
        }
      };
    }, [ownerId]);

    const flashCenterBadge = useCallback((icon: "play" | "pause") => {
      setBadgeIcon(icon);
      setBadgeSeq((s) => s + 1);
      setShowCenterBadge(true);
      if (hideBadgeTimerRef.current) {
        clearTimeout(hideBadgeTimerRef.current);
      }
      hideBadgeTimerRef.current = setTimeout(() => {
        setShowCenterBadge(false);
      }, 360);
    }, []);

    useEffect(() => {
      const video = localRef.current;
      if (video && playsInline) {
        video.setAttribute("webkit-playsinline", "true");
      }
    }, [playsInline, compatibleSrc]);

    const togglePlayPause = useCallback(
      (e?: React.MouseEvent) => {
        e?.stopPropagation();
        if (forcePausedRef.current) return;
        primeSharedVideoOnGesture();
        const video = getActiveVideo();
        if (!video) return;

        // Avoid pausing a video on the exact same tap whose touchend/capture just unlocked its policy-muted audio
        if (Date.now() - lastPolicyUnlockAtRef.current < 450) {
          return;
        }

        // If iOS had silently policy-muted this playing video, tapping it unmutes instead of pausing!
        if (
          !video.paused &&
          policyMutedRef.current &&
          !getGlobalMutedState() &&
          mutedProp === undefined
        ) {
          video.muted = false;
          video.volume = getGlobalVolumeState();
          policyMutedRef.current = false;
          setPolicyMutedUi(false);
          setIsMutedState(false);
          void video
            .play()
            .then(() => {
              markSharedVideoUnlocked();
            })
            .catch(() => {});
          return;
        }

        if (video.paused) {
          userPausedRef.current = false;
          delete video.dataset.userPaused;
          const desiredMuted =
            mutedProp !== undefined ? mutedProp : getGlobalMutedState();
          video.muted = desiredMuted;
          video.volume = getGlobalVolumeState();
          setIsMutedState(desiredMuted);
          policyMutedRef.current = false;
          setPolicyMutedUi(false);
          if (routeAudio) prepareVideoAudio(video);
          video
            .play()
            .then(() => {
              if (!video.muted) {
                markSharedVideoUnlocked();
                primeSharedVideoOnGesture();
              }
              flashCenterBadge("play");
            })
            .catch((err: unknown) => {
              if (video !== getActiveVideo()) return;
              const errName =
                err && typeof err === "object" && "name" in err
                  ? String((err as { name?: unknown }).name)
                  : "";
              if (errName !== "NotAllowedError" || video.muted) return;
              policyMutedRef.current = true;
              setPolicyMutedUi(true);
              video.muted = true;
              setIsMutedState(true);
              video.play().catch(() => {});
            });
        } else {
          userPausedRef.current = true;
          video.dataset.userPaused = "true";
          video.pause();
          flashCenterBadge("pause");
        }
      },
      [flashCenterBadge, mutedProp, getActiveVideo, routeAudio],
    );

    const toggleMute = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        primeSharedVideoOnGesture();
        // touchend/click capture may already have unmuted on this same tap; never toggle it back
        const justUnlocked = Date.now() - lastPolicyUnlockAtRef.current < 450;
        lastPolicyUnlockAtRef.current = 0;
        const nextMuted = justUnlocked ? false : !isMutedState;
        policyMutedRef.current = false;
        setPolicyMutedUi(false);
        if (!nextMuted && volumeState === 0) {
          setVolumeState(0.75);
          setGlobalVolumeState(0.75);
        }
        const video = getActiveVideo();
        if (video) {
          if (!nextMuted && routeAudio) prepareVideoAudio(video);
          video.muted = nextMuted;
          if (!nextMuted) {
            video.volume = volumeState === 0 ? 0.75 : volumeState;
            if (video.paused && autoPlay && !userPausedRef.current) {
              void video
                .play()
                .then(() => {
                  markSharedVideoUnlocked();
                  primeSharedVideoOnGesture();
                })
                .catch(() => {});
            } else if (!video.paused) {
              markSharedVideoUnlocked();
              primeSharedVideoOnGesture();
            }
          }
        }
        setIsMutedState(nextMuted);
        setGlobalMutedState(nextMuted);
      },
      [isMutedState, volumeState, autoPlay, getActiveVideo, routeAudio],
    );

    const updateVolumeFromClientY = useCallback(
      (clientY: number) => {
        const track = volumeTrackRef.current;
        if (!track) return;
        const rect = track.getBoundingClientRect();
        const raw = (rect.bottom - clientY) / Math.max(1, rect.height);
        const nextVol = Math.round(Math.max(0, Math.min(1, raw)) * 100) / 100;
        const nextMuted = nextVol <= 0.01;
        policyMutedRef.current = false;
        setPolicyMutedUi(false);
        const video = getActiveVideo();
        if (video) {
          if (!nextMuted && routeAudio) prepareVideoAudio(video);
          video.volume = nextVol;
          video.muted = nextMuted;
          if (!nextMuted && !video.paused) {
            markSharedVideoUnlocked();
          }
        }
        setVolumeState(nextVol);
        setGlobalVolumeState(nextVol);
        setIsMutedState(nextMuted);
        setGlobalMutedState(nextMuted);
      },
      [getActiveVideo, routeAudio],
    );

    const openVolumeSlider = () => {
      if (volumeCloseTimerRef.current) {
        clearTimeout(volumeCloseTimerRef.current);
        volumeCloseTimerRef.current = null;
      }
      setShowVolumeSlider(true);
    };

    const scheduleCloseVolumeSlider = () => {
      if (isDraggingVolume) return;
      if (volumeCloseTimerRef.current)
        clearTimeout(volumeCloseTimerRef.current);
      volumeCloseTimerRef.current = setTimeout(() => {
        setShowVolumeSlider(false);
      }, 160);
    };

    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
      e.stopPropagation();
      const time = parseFloat(e.target.value);
      const video = getActiveVideo();
      if (video) {
        video.currentTime = time;
        setCurrentTime(time);
      }
    };

    const handleFullscreen = (e: React.MouseEvent) => {
      e.stopPropagation();
      const video = getActiveVideo();
      if (video?.requestFullscreen) {
        video.requestFullscreen();
      }
    };

    const formatTime = (time: number) => {
      if (!Number.isFinite(time) || time <= 0) return "0:00";
      const minutes = Math.floor(time / 60);
      const seconds = Math.floor(time % 60);
      return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
    };

    const safeDuration =
      Number.isFinite(duration) && duration > 0 ? duration : 0;
    const safeCurrentTime =
      safeDuration > 0
        ? Math.max(
            0,
            Math.min(
              safeDuration,
              Number.isFinite(currentTime) ? currentTime : 0,
            ),
          )
        : 0;
    const progressPercent =
      safeDuration > 0
        ? Math.min(100, (safeCurrentTime / safeDuration) * 100)
        : 0;

    const isVideoFrameVisible = isVideoFrameVisibleForPoster;
    const hasPreviewFrame = shouldAttachLocalSrc && !!previewSrc && previewSrc === compatibleSrc;
    const showPreviewPlaceholder =
      preloadPreview && !hasError && !isVideoFrameVisible &&
      !(expectsPoster && posterLoaded) && !hasPreviewFrame;
    // On iOS Safari, compact chat videos without a stored poster stay black/blank until tapped;
    // appending #t=0.001 prompts WebKit to decode and paint the opening frame immediately.
    const localVideoSrc = useMemo(() => {
      if (!shouldAttachLocalSrc || !compatibleSrc) return undefined;
      if (
        compact &&
        !posterSrc &&
        !/#t=/.test(compatibleSrc) &&
        !compatibleSrc.startsWith("blob:") &&
        !compatibleSrc.startsWith("data:")
      ) {
        return `${compatibleSrc}#t=0.001`;
      }
      return compatibleSrc;
    }, [shouldAttachLocalSrc, compatibleSrc, compact, posterSrc]);
    // Show center Play/Pause badge ONLY briefly (<= 400ms) right after an explicit toggle —
    // never permanently stuck while paused or during normal playback.
    const shouldShowCenterBadge = !hasError && showCenterBadge;

    return (
      <div
        className={
          compact
            ? `${styles.videoContainer} ${styles.videoContainerCompact}`
            : styles.videoContainer
        }
        style={containerStyle}
        onClick={onClick || togglePlayPause}
        onMouseEnter={() => setShowControls(true)}
        onMouseLeave={() => setShowControls(false)}
      >
        {(!shouldUseSharedPool || keepLocalPreview) && (
        <video
          key={routeAudio ? "routed" : "native"}
          ref={localRef}
          src={localVideoSrc}
          crossOrigin={
            shouldAttachLocalSrc &&
            (routeAudio || (shouldUseVideoCrossOrigin(compatibleSrc) &&
            compatibleSrc.startsWith("http")))
              ? "anonymous"
              : undefined
          }
          poster={compact ? posterSrc : undefined}
          data-managed-player="true"
          data-modal-player={isModalPlayer ? "true" : undefined}
          className={[
            styles.video,
            compact ? styles.videoCompact : "",
            className || "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={{ objectFit, ...style, ...(keepLocalPreview && { position: "relative", zIndex: 2 }) }}
          muted={shouldUseSharedPool || silentPreview || mutedProp === true || isMutedState}
          loop={loop}
          playsInline={playsInline}
          preload={shouldAttachLocalSrc ? effectivePreload : "none"}
          controlsList="nodownload"
          draggable={false}
          onTimeUpdate={() => {
            if (shouldUseSharedPool) return;
            if (localRef.current) {
              const v = localRef.current;
              const t = Number.isFinite(v.currentTime) ? v.currentTime : 0;
              if (
                t > 0 &&
                !hasFirstFrame &&
                (hasSeekedInitialRef.current ||
                  Math.abs(t - initialTimeRef.current) < 0.5)
              ) {
                hasSeekedInitialRef.current = true;
                setHasFirstFrame(true);
              }
              if (showProgressBar || isModalPlayer) {
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  setCachedMediaDuration(compatibleSrc, v.duration);
                  setDuration(v.duration);
                }
                setCurrentTime(t);
              }
              if (isModalPlayer) {
                setActiveModalPlayback({
                  postId,
                  slideIndex,
                  src: compatibleSrc,
                  currentTime: t,
                });
              }
            }
          }}
          onDurationChange={() => {
            if (shouldUseSharedPool) return;
            if (
              localRef.current &&
              Number.isFinite(localRef.current.duration) &&
              localRef.current.duration > 0
            ) {
              setCachedMediaDuration(compatibleSrc, localRef.current.duration);
              setDuration(localRef.current.duration);
            }
          }}
          onLoadedMetadata={(e) => {
            if (!shouldUseSharedPool && localRef.current) {
              if (
                Number.isFinite(localRef.current.duration) &&
                localRef.current.duration > 0
              ) {
                setCachedMediaDuration(compatibleSrc, localRef.current.duration);
                setDuration(localRef.current.duration);
              }
              if (initialTime > 0 && localRef.current.currentTime < 0.1) {
                hasSeekedInitialRef.current = false;
                localRef.current.currentTime = initialTime;
                if (modalSeekFallbackTimerRef.current) {
                  clearTimeout(modalSeekFallbackTimerRef.current);
                }
                modalSeekFallbackTimerRef.current = setTimeout(() => {
                  hasSeekedInitialRef.current = true;
                  setHasFirstFrame(true);
                }, 600);
              }
            }
            if (!sharedActive) {
              onLoadedMetadata?.(e);
            }
          }}
          onLoadedData={() => {
            if (shouldUseSharedPool) return;
            if (useSharedPool && !expectsPoster) setPreviewSrc(compatibleSrc);
            setHasError(false);
            if (isModalPlayer && hasSeekedInitialRef.current) {
              setHasFirstFrame(true);
            }
            if (
              autoPlay &&
              localRef.current?.paused &&
              !userPausedRef.current &&
              !localRef.current.dataset.userPaused
            ) {
              attemptPlay(localRef.current);
            }
          }}
          onCanPlay={() => {
            if (shouldUseSharedPool) return;
            setHasError(false);
            if (isModalPlayer && hasSeekedInitialRef.current) {
              setHasFirstFrame(true);
            }
            if (
              autoPlay &&
              localRef.current?.paused &&
              !userPausedRef.current &&
              !localRef.current.dataset.userPaused
            ) {
              attemptPlay(localRef.current);
            }
          }}
          onPlaying={() => {
            if (shouldUseSharedPool) return;
            if (forcePausedRef.current || (!isModalPlayer && isVideoModalLocked())) {
              localRef.current?.pause();
              return;
            }
            if (localRef.current) {
              registerExclusiveVideoPlay(localRef.current);
              if (!localRef.current.muted) {
                policyMutedRef.current = false;
                setPolicyMutedUi(false);
                markSharedVideoUnlocked();
              }
            }
            if (hasSeekedInitialRef.current) {
              setHasFirstFrame(true);
            }
            setIsPlayingState(true);
          }}
          onPlay={() => {
            if (shouldUseSharedPool) return;
            if (
              isActiveCallMediaLocked() ||
              forcePausedRef.current ||
              (!isModalPlayer && isVideoModalLocked())
            ) {
              localRef.current?.pause();
              return;
            }
            if (localRef.current) {
              registerExclusiveVideoPlay(localRef.current);
              userPausedRef.current = false;
              delete localRef.current.dataset.userPaused;
            }
            setIsPlayingState(true);
            onPlay?.();
          }}
          onPause={() => {
            if (shouldUseSharedPool) return;
            setIsPlayingState(false);
            onPause?.();
          }}
          onSeeked={() => {
            if (shouldUseSharedPool || !localRef.current) return;
            const t = Number.isFinite(localRef.current.currentTime)
              ? localRef.current.currentTime
              : 0;
            setCurrentTime(t);
            if (!hasSeekedInitialRef.current) {
              hasSeekedInitialRef.current = true;
              if (modalSeekFallbackTimerRef.current) {
                clearTimeout(modalSeekFallbackTimerRef.current);
                modalSeekFallbackTimerRef.current = null;
              }
              setHasFirstFrame(true);
            }
          }}
          onEnded={() => {
            if (shouldUseSharedPool) return;
            if (
              isActiveCallMediaLocked() ||
              forcePausedRef.current ||
              (!isModalPlayer && isVideoModalLocked())
            ) {
              return;
            }
            onEndedRef.current?.();
          }}
          onError={() => {
            if (shouldUseSharedPool) return;
            // Retry once on transient network/transcode glitch, then fallback to raw URL before showing error
            if (fallbackStage === 0) {
              setFallbackStage(1);
              if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
              retryTimerRef.current = setTimeout(() => {
                const v = localRef.current;
                if (v) {
                  v.load();
                  if (autoPlay && !userPausedRef.current) attemptPlay(v);
                }
              }, 900);
              return;
            }
            if (fallbackStage === 1 && src && src !== primarySrc) {
              setFallbackStage(2);
              return;
            }
            setHasError(true);
          }}
        />
        )}

        {/* Imperative host slot for the persistent iOS shared <video> pool (never contains React children).
            Keep opacity:1 as soon as sharedActive is true so iOS WebKit never throttles decode on an opacity:0 video;
            the poster <img> sits above at z-[2] until the first frame is decoded. */}
        {useSharedPool && !isModalPlayer && !compact && (
          <div
            ref={sharedSlotRef}
            className={`${styles.sharedVideoSlot} ${
              sharedActive ? styles.sharedVideoSlotReady : ""
            }`}
          />
        )}

        {showPreviewPlaceholder && (
          <div aria-hidden="true" className="ig-skeleton absolute inset-0 z-[2] pointer-events-none" />
        )}

        {/* Custom poster <img> overlay so mobile Safari/Chrome ALWAYS honor object-fit: cover before first frame decodes */}
        {/* Remount the poster in the same render the frame hides, so a swiped-away slide never paints black */}
        {expectsPoster && (!posterDismissed || !isVideoFrameVisible) && !hasError && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={posterImgRef}
            src={posterSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            onLoad={() => setPosterLoaded(true)}
            onError={() => setPosterFailed(true)}
            fetchPriority={autoPlay || effectivePreload === "auto" || compact ? "high" : "low"}
            loading="eager"
            className={`absolute inset-0 w-full h-full pointer-events-none select-none z-[2] ${
              posterLoaded && !isVideoFrameVisible
                ? "opacity-100"
                : "transition-opacity duration-200 opacity-0"
            }`}
            style={{ objectFit }}
          />
        )}

        {/* Fallback message if video fails to load */}
        {hasError && (
          <div className={styles.errorOverlay}>
            <span>Không thể phát video</span>
          </div>
        )}

        {/* Center play/pause badge: flashes briefly (360ms) only when user clicks to toggle */}
        {shouldShowCenterBadge && (
          <div className={styles.centerIconOverlay}>
            <div
              key={badgeSeq}
              className={
                compact
                  ? `${styles.centerBadge} ${styles.centerBadgeCompact}`
                  : styles.centerBadge
              }
            >
              {badgeIcon === "pause" ? (
                <BsPauseFill
                  className={
                    compact
                      ? `${styles.centerIcon} ${styles.centerIconCompact}`
                      : styles.centerIcon
                  }
                />
              ) : (
                <HiMiniPlay
                  className={
                    compact
                      ? `${styles.centerIcon} ${styles.centerIconCompact}`
                      : styles.centerIcon
                  }
                  style={{ marginLeft: compact ? 2 : 3 }}
                />
              )}
            </div>
          </div>
        )}

        {caption && <div className={styles.caption}>{caption}</div>}

        {/* Bottom-right actions: optional Zoom button + ImageLyfe-style mute/volume control */}
        <div
          data-video-controls="true"
          className={
            onExpand ? styles.bottomRightActions : styles.volumeControl
          }
          onClick={(e) => e.stopPropagation()}
          // Touch taps emulate mouse hover, so gate the slider on a real mouse.
          onPointerEnter={(e) => {
            if (allowVolumeSlider && e.pointerType === "mouse") openVolumeSlider();
          }}
          onPointerLeave={(e) => {
            if (allowVolumeSlider && e.pointerType === "mouse") scheduleCloseVolumeSlider();
          }}
        >
          {onExpand && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const video = getActiveVideo();
                const time = video ? video.currentTime : 0;
                if (video && !video.paused) {
                  video.pause();
                }
                onExpand(time);
              }}
              className={styles.muteButton}
              aria-label="Phóng to video"
              title="Phóng to video"
            >
              <FaExpand size={12} />
            </button>
          )}

          <div className={styles.volumeControlInline}>
            {allowVolumeSlider && showVolumeSlider && (
              <div
                className={styles.volumeSliderPill}
                role="slider"
                aria-label="Âm lượng"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(
                  (isMutedState ? 0 : volumeState) * 100,
                )}
                tabIndex={0}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setIsDraggingVolume(true);
                  updateVolumeFromClientY(e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!isDraggingVolume) return;
                  e.stopPropagation();
                  updateVolumeFromClientY(e.clientY);
                }}
                onPointerUp={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  setIsDraggingVolume(false);
                }}
                onPointerCancel={() => setIsDraggingVolume(false)}
              >
                <div ref={volumeTrackRef} className={styles.volumeTrack}>
                  <div
                    className={styles.volumeFill}
                    style={{
                      height: `${(isMutedState ? 0 : volumeState) * 100}%`,
                    }}
                  />
                  <div
                    className={styles.volumeThumb}
                    style={{
                      bottom: `${(isMutedState ? 0 : volumeState) * 100}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className={styles.muteActionRow}>
              {!compact &&
                policyMutedUi &&
                isMutedState &&
                !getGlobalMutedState() &&
                mutedProp === undefined && (
                  <button
                    type="button"
                    onClick={toggleMute}
                    className={styles.unmuteHintPill}
                    aria-label="Chạm để bật tiếng"
                  >
                    Chạm để bật tiếng
                  </button>
                )}

              <button
                type="button"
                onClick={toggleMute}
                className={styles.muteButton}
                aria-label={isMutedState ? "Bật âm thanh" : "Tắt âm thanh"}
                title={isMutedState ? "Bật âm thanh" : "Tắt âm thanh"}
              >
                {isMutedState ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            </div>
          </div>
        </div>

        {/* Sleek bottom scrub bar shown on hover or while paused */}
        {showProgressBar &&
          (showControls || !isPlayingState) &&
          safeDuration > 0 && (
            <div
              className={styles.controls}
              onClick={(e) => e.stopPropagation()}
            >
              <span className={styles.time}>
                {formatTime(safeCurrentTime)} / {formatTime(safeDuration)}
              </span>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{
                    width: `${progressPercent}%`,
                    transition:
                      safeCurrentTime > 0.25 ? "width 120ms linear" : "none",
                  }}
                />
                <input
                  type="range"
                  min={0}
                  max={safeDuration}
                  value={safeCurrentTime}
                  step={0.1}
                  onChange={handleSeek}
                  className={styles.progressInput}
                  aria-label="Tua video"
                />
              </div>
              {showFullscreen && (
                <button
                  type="button"
                  onClick={handleFullscreen}
                  className={styles.fullscreenBtn}
                  aria-label="Toàn màn hình"
                >
                  <FaExpand size={13} />
                </button>
              )}
            </div>
          )}
      </div>
    );
  },
);

VideoPlayer.displayName = "VideoPlayer";

export default VideoPlayer;
