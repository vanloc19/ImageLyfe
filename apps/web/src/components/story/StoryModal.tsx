"use client";

import React, { useEffect, useLayoutEffect, useCallback, useState, useRef } from "react";
import { X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "@/store";
import { listenStoryViewedSocket, markStorySlideViewed } from "@/store/story";
import type { AppDispatch } from "@/store";
import { socketService } from "@/libs/SocketClient";
import { markStoryViewedApi } from "@/services/StoryService";
import {
  acquireVideoModalLock,
  releaseVideoModalLock,
} from "@/components/common/VideoPlayer";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import { isActiveCallMediaLocked, subscribeActiveCallMediaLock } from "@/utils/callMediaLock";
import { getSessionUserId } from "@/utils/authSession";
import { prefetchStoryItems } from "@/utils/mediaPrefetch";
import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import {
  getCachedMediaDuration,
  setCachedMediaDuration,
} from "@/utils/mediaDurationCache";
import {
  canPreloadNextVideo,
  markStoryVideoUnlocked,
  pauseAllStoryVideos,
  prepareVideoAudio,
  primeStoryVideoOnGesture,
  requiresMediaGestureElement,
  subscribeMediaGestureUnlock,
  supportsVideoPreload,
  warmStoryVideoUrl,
} from "@/utils/iosVideoPool";
import StoryUi from "./StoryViewer";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import {
  type Author,
  type AuthorPreview,
  type Story,
  type StoryAuthorCarouselItem,
  selectStoryAudio,
  shouldMuteStoryVideo,
} from "./StoryTypes";

export type { StoryAuthorCarouselItem };

interface StoryModalProps {
  open: boolean;
  onClose: () => void;
  stories: Story[];
  author: Author;
  initialIndex?: number;
  durations?: number[];
  profileOpen?: boolean;
  deltail?: boolean;
  hasPrevAuthor?: boolean;
  hasNextAuthor?: boolean;
  prevAuthorPreview?: AuthorPreview | null;
  nextAuthorPreview?: AuthorPreview | null;
  carouselAuthors?: StoryAuthorCarouselItem[];
  onPrevAuthor?: () => void;
  onNextAuthor?: () => void;
  onSelectAuthor?: (authorId: string) => void;
  isSwitchingAuthor?: boolean;
  externalAudioRef?: React.MutableRefObject<HTMLAudioElement | null>;
}

const StoryModal: React.FC<
  StoryModalProps & {
    waitForConfirm?: boolean;
    onConfirm?: () => Promise<boolean> | boolean;
  }
> = ({
  open,
  onClose,
  stories,
  author,
  initialIndex = 0,
  durations = [],
  waitForConfirm = false,
  onConfirm,
  profileOpen,
  deltail,
  hasPrevAuthor = false,
  hasNextAuthor = false,
  prevAuthorPreview = null,
  nextAuthorPreview = null,
  carouselAuthors = [],
  onPrevAuthor,
  onNextAuthor,
  onSelectAuthor,
  isSwitchingAuthor = false,
  externalAudioRef,
}) => {
  const [isPlaying, setIsPlaying] = useState(true);
  const [isViewersOpen, setIsViewersOpen] = useState(false);
  const [isCubeDragging, setIsCubeDragging] = useState(false);
  const isViewersOpenRef = useRef(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoPolicyMuted, setVideoPolicyMuted] = useState(false);
  const videoPolicyMutedRef = useRef(false);

  // Calls suspend playback without revoking the pooled element or changing user intent.
  const callLocked = React.useSyncExternalStore(
    subscribeActiveCallMediaLock, isActiveCallMediaLocked, () => false,
  );
  const effectivePlaying = isPlaying && !isViewersOpen && !isCubeDragging && !callLocked;

  const handleViewersOpenChange = useCallback((nextOpen: boolean) => {
    isViewersOpenRef.current = nextOpen;
    setIsViewersOpen(nextOpen);
  }, []);

  const handleCubeInteractingChange = useCallback((active: boolean) => {
    setIsCubeDragging(active);
  }, []);
  const progressBarFillRef = useRef<HTMLDivElement | null>(null);
  const progressRatioRef = useRef<number>(0);
  const attachProgressBarFill = useCallback((el: HTMLDivElement | null) => {
    progressBarFillRef.current = el;
    if (el) {
      progressRatioRef.current = 0;
      el.style.transform = "scaleX(0)";
    }
  }, []);
  const [isBuffering, setIsBuffering] = useState(false);
  const [videoRef, setVideoRef] = useState<HTMLVideoElement | null>(null);
  const [duration, setDuration] = useState<number>(7000);
  const [current, setCurrent] = useState(initialIndex);
  const [slideAuthorId, setSlideAuthorId] = useState(author._id);
  if (slideAuthorId !== author._id) {
    // Reset before children commit so the old index cannot claim the incoming video pool.
    setSlideAuthorId(author._id);
    setCurrent(Math.max(0, Math.min(initialIndex, stories.length - 1)));
  }
  const currentIndexRef = useRef<number>(initialIndex);
  currentIndexRef.current = current;

  // Leave React's DOM refs intact. Only swap the roles of these two elements.
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const primaryAudioRef = externalAudioRef ?? localAudioRef;
  const usingPreloadRef = useRef(false);
  const getAudioEl = useCallback(
    () => usingPreloadRef.current ? preloadAudioRef.current : primaryAudioRef.current,
    [primaryAudioRef]
  );
  const getStandbyAudio = useCallback(
    () => usingPreloadRef.current ? primaryAudioRef.current : preloadAudioRef.current,
    [primaryAudioRef]
  );
  const rafRef = useRef<number | null>(null);
  const elapsedRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const advanceLockRef = useRef<boolean>(false);
  const pendingAuthorSwitchRef = useRef<"next" | "prev" | null>(null);
  const pendingSwitchTimerRef = useRef<number | null>(null);
  const audioPlayTokenRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(isMuted);
  isMutedRef.current = isMuted;

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const checkMobile = () => setIsMobileViewport(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const useDesktopCarousel =
    !isMobileViewport && Boolean(carouselAuthors && carouselAuthors.length > 1);

  const story = stories[current];

  const [storyFitStyles, setStoryFitStyles] = useState<
    Record<string, "object-contain" | "object-cover">
  >({});

  const prevPathRef = useRef<string>("/");
  const wasOpenRef = useRef<boolean>(false);
  const dispatch: AppDispatch = useDispatch();
  const storyViewers = useSelector(
    (state: RootState) => state.story.storyViewers
  );
  const userId =
    typeof window !== "undefined" ? getSessionUserId() : null;

  // Invalidate old callbacks without removing src and losing WebKit's gesture unlock.
  const stopAndClearAudio = useCallback((audio: HTMLAudioElement | null) => {
    audioPlayTokenRef.current += 1;
    if (!audio) return;
    try {
      audio.pause();
      audio.muted = true;
      audio.removeAttribute("data-story-src");
      audio.removeAttribute("data-preload-src");
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek before ready
      }
    } catch {
      // Ignore cleanup errors on detached media elements
    }
  }, []);

  const claimAudio = useCallback((url: string, clipStart: number) => {
    const active = getAudioEl();
    if (active?.dataset.storySrc === url) return active;
    const audio = selectStoryAudio(active, getStandbyAudio(), url, canPreloadNextVideo());
    if (!audio) return null;
    stopAndClearAudio(active);
    if (audio !== active) usingPreloadRef.current = !usingPreloadRef.current;
    delete audio.dataset.preloadSrc;
    audio.dataset.storySrc = url;
    if (audio.getAttribute("src") !== url || audio.error) {
      audio.src = url;
      audio.load();
    }
    try {
      audio.currentTime = clipStart;
    } catch {
      // Some WebKit versions require metadata before seeking.
    }
    return audio;
  }, [getAudioEl, getStandbyAudio, stopAndClearAudio]);

  // Start in the user gesture, including on WebKit's persistent unlocked element.
  const unlockStoryAudio = useCallback((slide: Story | undefined) => {
    if (isViewersOpenRef.current || isActiveCallMediaLocked()) return;
    primeStoryVideoOnGesture();
    if (!slide?.audioUrl) return;
    const audio = claimAudio(slide.audioUrl, Math.max(0, Number(slide.audioStart) || 0));
    if (!audio) return;
    audio.muted = isMutedRef.current;
    if (audio.paused) void audio.play().catch(() => {});
  }, [claimAudio]);

  const handleClose = useCallback(() => {
    pauseAllStoryVideos();
    stopAndClearAudio(getAudioEl());
    stopAndClearAudio(getStandbyAudio());
    if (deltail) {
      onClose();
    } else {
      window.history.replaceState({}, "", prevPathRef.current || "/");
      onClose();
    }
  }, [deltail, getAudioEl, getStandbyAudio, onClose, stopAndClearAudio]);

  // Capture both nodes before React clears refs, regardless of their playback roles.
  useEffect(() => {
    const primary = primaryAudioRef.current;
    const preload = preloadAudioRef.current;
    return () => {
      pauseAllStoryVideos();
      stopAndClearAudio(primary);
      stopAndClearAudio(preload);
    };
  }, [primaryAudioRef, stopAndClearAudio]);

  // Synchronously stop all pooled story videos whenever the modal is closed or the active slide is NOT a video
  useLayoutEffect(() => {
    if (!open || !story?.mediaType?.startsWith("video")) {
      pauseAllStoryVideos();
    }
  }, [open, story?._id, story?.mediaType]);

  const setProgressDom = useCallback((ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    progressRatioRef.current = clamped;
    const el = progressBarFillRef.current;
    if (el) {
      el.style.transform = `scaleX(${clamped})`;
    }
  }, []);

  const resetProgress = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    elapsedRef.current = 0;
    lastTickRef.current = performance.now();
    advanceLockRef.current = false;
    setProgressDom(0);
  }, [setProgressDom]);

  const stopPlaybackForTransition = useCallback(() => {
    pauseAllStoryVideos();
    stopAndClearAudio(getAudioEl());
    resetProgress();
    setIsBuffering(false);
  }, [getAudioEl, resetProgress, stopAndClearAudio]);

  const clearPendingSwitchTimer = useCallback(() => {
    if (pendingSwitchTimerRef.current !== null) {
      window.clearTimeout(pendingSwitchTimerRef.current);
      pendingSwitchTimerRef.current = null;
    }
  }, []);

  const commitAuthorSwitch = useCallback(
    (dir: "next" | "prev") => {
      if (pendingAuthorSwitchRef.current) return;
      clearPendingSwitchTimer();
      pendingAuthorSwitchRef.current = dir;
      setIsCubeDragging(false);
      pauseAllStoryVideos();
      stopAndClearAudio(getAudioEl());
      resetProgress();
      pendingSwitchTimerRef.current = window.setTimeout(() => {
        pendingSwitchTimerRef.current = null;
        pendingAuthorSwitchRef.current = null;
      }, 800);
      if (dir === "next" && onNextAuthor) {
        onNextAuthor();
      } else if (dir === "prev" && onPrevAuthor) {
        onPrevAuthor();
      }
    },
    [clearPendingSwitchTimer, getAudioEl, onNextAuthor, onPrevAuthor, resetProgress, stopAndClearAudio]
  );

  const handleSelectAuthor = useCallback(
    (targetAuthorId: string) => {
      if (!targetAuthorId || targetAuthorId === author._id) return;
      setIsCubeDragging(false);
      pauseAllStoryVideos();
      stopAndClearAudio(getAudioEl());
      primeStoryVideoOnGesture();
      onSelectAuthor?.(targetAuthorId);
    },
    [author._id, getAudioEl, onSelectAuthor, stopAndClearAudio]
  );

  const clampedInitialIndex = Math.max(
    0,
    Math.min(initialIndex, Math.max(0, stories.length - 1))
  );
  const initialSlideAudioUrl = stories[clampedInitialIndex]?.audioUrl;

  // Reset slide index and cube drag state synchronously before paint when author changes or modal opens.
  // Depend on primitive values (not `stories` identity) so background revalidation never resets the active slide.
  useLayoutEffect(() => {
    if (!open) return;
    clearPendingSwitchTimer();
    pendingAuthorSwitchRef.current = null;
    setIsCubeDragging(false);
    if (!initialSlideAudioUrl) {
      stopAndClearAudio(getAudioEl());
    }
    currentIndexRef.current = clampedInitialIndex;
    setCurrent(clampedInitialIndex);
    setIsBuffering(false);
    resetProgress();
    return () => {
      clearPendingSwitchTimer();
    };
  }, [
    open,
    author._id,
    initialIndex,
    stories.length,
    clampedInitialIndex,
    initialSlideAudioUrl,
    resetProgress,
    clearPendingSwitchTimer,
    stopAndClearAudio,
    getAudioEl,
  ]);

  useLayoutEffect(() => {
    resetProgress();
  }, [current, story?._id, resetProgress]);

  const advanceToNext = useCallback(() => {
    if (pendingAuthorSwitchRef.current) return;
    primeStoryVideoOnGesture();
    setIsCubeDragging(false);
    setIsPlaying(true);
    const curr = currentIndexRef.current;
    if (curr < stories.length - 1) {
      const nextIdx = curr + 1;
      const nextSlide = stories[nextIdx];
      currentIndexRef.current = nextIdx;
      stopPlaybackForTransition();
      unlockStoryAudio(nextSlide);
      // Update ref & state synchronously so rapid taps never collapse onto the same index.
      setCurrent(nextIdx);
      clearPendingSwitchTimer();
      return;
    }
    if (hasNextAuthor && onNextAuthor) {
      commitAuthorSwitch("next");
    } else if (!deltail) {
      handleClose();
    }
  }, [
    unlockStoryAudio,
    stories,
    hasNextAuthor,
    onNextAuthor,
    deltail,
    handleClose,
    clearPendingSwitchTimer,
    commitAuthorSwitch,
    stopPlaybackForTransition,
  ]);

  const goToPrev = useCallback(() => {
    if (pendingAuthorSwitchRef.current) return;
    primeStoryVideoOnGesture();
    setIsCubeDragging(false);
    setIsPlaying(true);
    const curr = currentIndexRef.current;
    if (curr > 0) {
      const prevIdx = curr - 1;
      const prevSlide = stories[prevIdx];
      currentIndexRef.current = prevIdx;
      stopPlaybackForTransition();
      unlockStoryAudio(prevSlide);
      setCurrent(prevIdx);
      clearPendingSwitchTimer();
      return;
    }
    if (hasPrevAuthor && onPrevAuthor) {
      commitAuthorSwitch("prev");
    }
  }, [
    unlockStoryAudio,
    stories,
    hasPrevAuthor,
    onPrevAuthor,
    clearPendingSwitchTimer,
    commitAuthorSwitch,
    stopPlaybackForTransition,
  ]);

  // Compute exact duration for current slide
  useEffect(() => {
    const s = stories[current];
    if (!s) {
      setDuration(7000);
      return;
    }

    if (s.mediaType === "video" && !s.audioUrl) {
      if (
        videoRef &&
        Number.isFinite(videoRef.duration) &&
        videoRef.duration > 0 &&
        videoRef.readyState >= 1
      ) {
        setCachedMediaDuration(s.mediaUrl, videoRef.duration);
        setDuration(Math.min(Math.round(videoRef.duration * 1000), 60000));
        return;
      }
      if (s.videoDuration && s.videoDuration > 0) {
        setCachedMediaDuration(s.mediaUrl, s.videoDuration);
        setDuration(Math.min(Math.round(s.videoDuration * 1000), 60000));
        return;
      }
      const cachedDur = getCachedMediaDuration(s.mediaUrl);
      if (cachedDur > 0) {
        setDuration(Math.min(Math.round(cachedDur * 1000), 60000));
        return;
      }
      setDuration(15000);
      return;
    }

    if (s.audioUrl) {
      if (s.mediaType === "video") {
        // Video + Music: match video's real duration if available, else audioDuration
        if (
          videoRef &&
          Number.isFinite(videoRef.duration) &&
          videoRef.duration > 0 &&
          videoRef.readyState >= 1
        ) {
          setCachedMediaDuration(s.mediaUrl, videoRef.duration);
          setDuration(Math.min(Math.round(videoRef.duration * 1000), 60000));
          return;
        }
        if (s.videoDuration && s.videoDuration > 0) {
          setCachedMediaDuration(s.mediaUrl, s.videoDuration);
          setDuration(Math.min(Math.round(s.videoDuration * 1000), 60000));
          return;
        }
        const cachedDur = getCachedMediaDuration(s.mediaUrl);
        if (cachedDur > 0) {
          setDuration(Math.min(Math.round(cachedDur * 1000), 60000));
          return;
        }
      }
      if (s.audioDuration && s.audioDuration > 0) {
        setDuration(Math.round(s.audioDuration * 1000));
        return;
      }
      if (durations[current] && durations[current] > 0) {
        setDuration(Math.round(durations[current] * 1000));
        return;
      }
      setDuration(15000);
      return;
    }

    // Pure image story
    if (durations[current] && durations[current] > 0) {
      setDuration(Math.round(durations[current] * 1000));
    } else {
      setDuration(6000);
    }
  }, [
    current,
    stories,
    durations,
    videoRef,
    videoRef?.duration,
    videoRef?.readyState,
  ]);

  // Persistent iOS-safe audio controller for image/audio & video/audio stories
  useEffect(() => {
    const targetUrl = story?.audioUrl;
    const clipStart = Math.max(0, Number(story?.audioStart) || 0);
    if (!open || !targetUrl) {
      stopAndClearAudio(getAudioEl());
      setIsBuffering(false);
      return;
    }

    const audio = claimAudio(targetUrl, clipStart);
    if (!audio) return;
    audio.muted = isMuted;
    if (!effectivePlaying || isActiveCallMediaLocked()) {
      audio.pause();
      setIsBuffering(false);
      return;
    }

    // A rapid gesture can already have reused this element before effect cleanup.
    const runToken = audioPlayTokenRef.current;
    const isCurrent = () => runToken === audioPlayTokenRef.current && audio.dataset.storySrc === targetUrl;
    const handlePlaying = () => {
      if (isCurrent()) setIsBuffering(false);
    };
    const handleReady = () => {
      if (!isCurrent() || isActiveCallMediaLocked()) return;
      if (audio.readyState >= 1 && audio.currentTime < clipStart && !audio.seeking) {
        audio.currentTime = clipStart;
      }
      if (audio.readyState >= 3) setIsBuffering(false);
      if (audio.paused) void audio.play().catch(handlePlaying);
    };
    const handleWaiting = () => {
      if (isCurrent() && audio.readyState < 3) setIsBuffering(true);
    };

    audio.addEventListener("loadedmetadata", handleReady);
    audio.addEventListener("canplay", handleReady);
    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("waiting", handleWaiting);
    audio.addEventListener("error", handlePlaying);
    setIsBuffering(audio.readyState < 3);
    const safetyTimer = window.setTimeout(handlePlaying, 900);
    handleReady();

    return () => {
      if (isCurrent()) audioPlayTokenRef.current += 1;
      window.clearTimeout(safetyTimer);
      audio.removeEventListener("loadedmetadata", handleReady);
      audio.removeEventListener("canplay", handleReady);
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("waiting", handleWaiting);
      audio.removeEventListener("error", handlePlaying);
    };
  }, [open, story?._id, story?.audioUrl, story?.audioStart, effectivePlaying, isMuted, claimAudio, getAudioEl, stopAndClearAudio]);

  useEffect(() => {
    if (open) return () => warmStoryVideoUrl(null);
  }, [open]);

  // Preload & eagerly decode neighboring slides (next/prev images & video posters)
  // plus next/prev author previews so committing a slide or cube face never flashes black.
  useEffect(() => {
    if (!open) return;

    const warmImage = (url?: string | null) => {
      if (!url || typeof Image === "undefined") return;
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      if (typeof img.decode === "function") {
        img.decode().catch(() => {});
      }
    };

    const candidates = [
      stories[current + 1],
      stories[current + 2],
      stories[current - 1],
      nextAuthorPreview?.story,
      prevAuthorPreview?.story,
    ].filter((s): s is Story => Boolean(s));

    for (const item of candidates) {
      if (item.mediaType?.startsWith("video")) {
        warmImage(getVideoPosterUrl(item.mediaUrl, item.posterUrl));
      } else {
        warmImage(item.mediaUrl);
      }
    }

    const nextSlide = stories[current + 1];
    const next = nextSlide ?? nextAuthorPreview?.story;
    warmStoryVideoUrl(
      next?.mediaType?.startsWith("video") ? getCompatibleVideoUrl(next.mediaUrl) : null,
      !!next && !shouldMuteStoryVideo(next, false),
    );
    const pre = getStandbyAudio();
    if (next?.audioUrl && pre && (nextSlide || canPreloadNextVideo()) &&
        (pre.dataset.preloadSrc !== next.audioUrl || pre.error)) {
      pre.pause();
      pre.muted = true;
      pre.dataset.preloadSrc = next.audioUrl;
      pre.src = next.audioUrl;
      pre.load();
    }
    if (nextSlide) prefetchStoryItems(stories, current + 1, 2);
    else if (next) prefetchStoryItems([next], 0, 1);
  }, [open, current, stories, nextAuthorPreview, prevAuthorPreview, getStandbyAudio]);

  // Control active <video> playback & mute state with iOS Safari NotAllowedError fallback + gesture unmute recovery
  useEffect(() => {
    const isVideoSlide = Boolean(story?.mediaType?.startsWith("video"));
    const expectedOwner = story?._id ? `story:${story._id}` : "";

    if (!open || !isVideoSlide) {
      if (videoRef) {
        try {
          videoRef.pause();
          videoRef.muted = true;
        } catch {
          // Ignore pause errors
        }
      }
      pauseAllStoryVideos();
      return;
    }

    if (!videoRef || videoRef.dataset.poolOwner !== expectedOwner) return;

    let cancelled = false;
    const isStaleVideoRun = () =>
      cancelled || videoRef.dataset.poolOwner !== expectedOwner;

    const shouldMuteVideo = shouldMuteStoryVideo({
      audioUrl: story?.audioUrl,
      muteOriginalAudio: story?.muteOriginalAudio,
    }, isMuted);

    if (shouldMuteVideo) {
      videoPolicyMutedRef.current = false;
      setVideoPolicyMuted(false);
    }

    videoRef.muted = shouldMuteVideo || videoPolicyMutedRef.current;
    videoRef.volume = 1;

    const tryPlayVideo = () => {
      if (isStaleVideoRun() || !effectivePlaying || isActiveCallMediaLocked()) return;
      const desiredMuted = shouldMuteVideo || videoPolicyMutedRef.current;
      videoRef.muted = desiredMuted;
      if (!videoRef.paused) {
        if (!videoRef.muted) {
          markStoryVideoUnlocked();
          videoPolicyMutedRef.current = false;
          setVideoPolicyMuted(false);
        }
        return;
      }

      if (!shouldMuteVideo) prepareVideoAudio(videoRef);
      const playPromise = videoRef.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise
          .then(() => {
            if (isStaleVideoRun()) return;
            setIsBuffering(false);
            if (!videoRef.muted) {
              markStoryVideoUnlocked();
              videoPolicyMutedRef.current = false;
              setVideoPolicyMuted(false);
            }
          })
          .catch((err: unknown) => {
            if (isStaleVideoRun() || !effectivePlaying) return;
            const errName =
              err && typeof err === "object" && "name" in err
                ? String((err as { name?: string }).name)
                : "";
            // Only fall back to muted on explicit autoplay-policy NotAllowedError (never AbortError on swipe)
            if (errName !== "NotAllowedError") return;

            if (!videoRef.muted) {
              videoPolicyMutedRef.current = true;
              setVideoPolicyMuted(true);
              videoRef.muted = true;
              videoRef.play().catch(() => {});
            }
          });
      }
    };

    const handleWaiting = () => {
      if (!isStaleVideoRun() && effectivePlaying && videoRef.readyState < 3) {
        setIsBuffering(true);
      }
    };
    const handlePlaying = () => {
      if (isStaleVideoRun()) return;
      setIsBuffering(false);
      if (!videoRef.muted) {
        markStoryVideoUnlocked();
        videoPolicyMutedRef.current = false;
        setVideoPolicyMuted(false);
      }
    };
    const handleReady = () => {
      if (isStaleVideoRun()) return;
      setIsBuffering(false);
      tryPlayVideo();
    };

    videoRef.addEventListener("waiting", handleWaiting);
    videoRef.addEventListener("playing", handlePlaying);
    videoRef.addEventListener("canplay", handleReady);
    videoRef.addEventListener("loadeddata", handleReady);

    // If iOS forced policy-mute on an unprimed session, unmute immediately on the very next touch anywhere
    const unsubscribeGesture = subscribeMediaGestureUnlock(() => {
      if (isStaleVideoRun() || !effectivePlaying || shouldMuteVideo) return;
      if (!videoPolicyMutedRef.current && !videoRef.paused) return;
      videoRef.muted = false;
      const retry = videoRef.play();
      if (retry && typeof retry.then === "function") {
        retry
          .then(() => {
            if (isStaleVideoRun()) return;
            markStoryVideoUnlocked();
            videoPolicyMutedRef.current = false;
            setVideoPolicyMuted(false);
          })
          .catch(() => {
            if (!isStaleVideoRun() && videoPolicyMutedRef.current) {
              videoRef.muted = true;
            }
          });
      }
    });

    if (effectivePlaying) {
      setIsBuffering(videoRef.readyState < 2);
      tryPlayVideo();
    } else {
      videoRef.pause();
      setIsBuffering(false);
    }

    return () => {
      cancelled = true;
      unsubscribeGesture();
      videoRef.removeEventListener("waiting", handleWaiting);
      videoRef.removeEventListener("playing", handlePlaying);
      videoRef.removeEventListener("canplay", handleReady);
      videoRef.removeEventListener("loadeddata", handleReady);
    };
  }, [
    videoRef,
    open,
    effectivePlaying,
    isMuted,
    story?._id,
    story?.mediaType,
    story?.mediaUrl,
    story?.audioUrl,
    story?.muteOriginalAudio,
  ]);

  // Progress is clock-driven for images and video-time-driven when a decoded video is playing.
  // Transient buffering must not freeze the active bar at its previous ratio.
  useEffect(() => {
    if (!open || !effectivePlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    lastTickRef.current = performance.now();

    const update = (now: number) => {
      const dt = Math.min(120, Math.max(0, now - lastTickRef.current));
      lastTickRef.current = now;

      const isVideoSlide = Boolean(story?.mediaType?.startsWith("video"));
      let actualDuration = duration;
      if (
        isVideoSlide &&
        videoRef &&
        Number.isFinite(videoRef.duration) &&
        videoRef.duration > 0 &&
        videoRef.readyState >= 1
      ) {
        actualDuration = Math.min(Math.round(videoRef.duration * 1000), 60000);
      }

      // When native video is playing, sync progress accurately to video.currentTime;
      // never tick progress forward while a video slide is still stalled/buffering on iOS!
      if (isVideoSlide) {
        if (
          videoRef &&
          !videoRef.paused &&
          actualDuration > 0
        ) {
          elapsedRef.current = Math.max(
            elapsedRef.current,
            videoRef.currentTime * 1000
          );
        }
      } else {
        elapsedRef.current += dt;
      }

      const newRatio = Math.min(
        1,
        elapsedRef.current / Math.max(1000, actualDuration)
      );
      setProgressDom(newRatio);

      if (!deltail && elapsedRef.current >= actualDuration) {
        setProgressDom(1);
        if (!advanceLockRef.current) {
          advanceLockRef.current = true;
          advanceToNext();
        }
        return;
      }

      rafRef.current = requestAnimationFrame(update);
    };

    rafRef.current = requestAnimationFrame(update);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    open,
    effectivePlaying,
    duration,
    story,
    videoRef,
    deltail,
    advanceToNext,
    setProgressDom,
  ]);

  // URL sync (/story/:id, preserving ?scope=single for single-author playback)
  const isSingleAuthorScope = carouselAuthors.length <= 1;
  useEffect(() => {
    if (deltail || !stories[current]?._id) return;

    const targetUrl = isSingleAuthorScope
      ? `/story/${stories[current]._id}?scope=single`
      : `/story/${stories[current]._id}`;

    if (open && !wasOpenRef.current) {
      prevPathRef.current = window.location.pathname + window.location.search;
      wasOpenRef.current = true;
      const timer = window.setTimeout(() => {
        window.history.pushState({}, "", targetUrl);
      }, 180);
      return () => window.clearTimeout(timer);
    } else if (open && wasOpenRef.current) {
      const timer = window.setTimeout(() => {
        window.history.replaceState({}, "", targetUrl);
      }, 180);
      return () => window.clearTimeout(timer);
    }
  }, [open, current, stories, deltail, isSingleAuthorScope]);

  useEffect(() => {
    if (deltail) return;
    if (!open && wasOpenRef.current) {
      window.history.replaceState({}, "", prevPathRef.current || "/");
      wasOpenRef.current = false;
    }
  }, [open, deltail]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === "Escape") handleClose();
      if (e.key === "ArrowLeft") goToPrev();
      if (e.key === "ArrowRight") advanceToNext();
      if (e.key === " ") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, handleClose, goToPrev, advanceToNext]);

  const handleCommitSlide = useCallback(
    (realIdx: number) => {
      clearPendingSwitchTimer();
      const clamped = Math.max(0, Math.min(stories.length - 1, realIdx));
      setIsCubeDragging(false);
      if (clamped === currentIndexRef.current) return;
      const targetSlide = stories[clamped];
      currentIndexRef.current = clamped;
      stopPlaybackForTransition();
      if (!isViewersOpenRef.current) {
        unlockStoryAudio(targetSlide);
        setIsPlaying(true);
      }
      setCurrent(clamped);
    },
    [stories, unlockStoryAudio, clearPendingSwitchTimer, stopPlaybackForTransition]
  );

  const handleSelectStorySlide = useCallback(
    (realIdx: number) => {
      const clamped = Math.max(0, Math.min(stories.length - 1, realIdx));
      setIsCubeDragging(false);
      if (clamped === currentIndexRef.current) return;
      currentIndexRef.current = clamped;
      stopPlaybackForTransition();
      setCurrent(clamped);
    },
    [stories.length, stopPlaybackForTransition]
  );

  const [confirmed, setConfirmed] = useState(!waitForConfirm);

  useEffect(() => {
    if (waitForConfirm && open && !confirmed) {
      (async () => {
        let ok = true;
        if (onConfirm) {
          ok = await onConfirm();
        }
        setConfirmed(ok);
      })();
    } else if (!open) {
      setConfirmed(!waitForConfirm);
    }
  }, [waitForConfirm, open, confirmed, onConfirm]);

  useEffect(() => {
    if (deltail) {
      setIsPlaying(true);
    }
  }, [deltail]);

  const shouldShow = deltail
    ? true
    : profileOpen !== undefined
    ? profileOpen
    : open;

  useBodyScrollLock(shouldShow);

  const markedViewedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!shouldShow) {
      markedViewedRef.current.clear();
      return;
    }
    acquireVideoModalLock();
    return () => {
      releaseVideoModalLock();
    };
  }, [shouldShow]);

  useEffect(() => {
    dispatch(listenStoryViewedSocket());
    return () => {
      socketService.offStoryViewed(() => {});
    };
  }, [dispatch]);

  useEffect(() => {
    const activeStoryId = stories[current]?._id;
    if (!shouldShow || !activeStoryId) return;

    dispatch(
      markStorySlideViewed({
        storyId: activeStoryId,
        authorId: author._id,
        totalAuthorStoryIds: stories.map((s) => s._id),
      })
    );

    if (!markedViewedRef.current.has(activeStoryId)) {
      markedViewedRef.current.add(activeStoryId);
      markStoryViewedApi(activeStoryId).catch(() => {});
      if (userId) {
        socketService.emitStoryView({ storyId: activeStoryId, userId });
      }
    }
  }, [shouldShow, current, userId, stories, author._id, dispatch]);

  const currentStoryId = stories[current]?._id;
  const rawViewers = storyViewers[currentStoryId] || [];
  const uniqueViewerCount = new Set(rawViewers.map((v) => v._id)).size;

  if (!shouldShow || (waitForConfirm && !confirmed)) return null;

  // Keep the current Story visible during background author fetches instead of
  // replacing the entire screen with a black spinner frame.
  if (isSwitchingAuthor && (!stories || stories.length === 0)) {
    return (
      <div data-story-stage-loading="true">
        <LoadingSpinner />
      </div>
    );
  }

  if (!stories || stories.length === 0) {
    return (
      <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-[#0c1014]/90">
        <div className="bg-[#212328] rounded-xl shadow-lg p-8 min-w-[320px] min-h-[200px] flex flex-col items-center">
          <div className="flex items-center justify-between w-full mb-4">
            <span className="text-[#f5f5f5] text-ig-title font-semibold">
              Không có story nào để hiển thị
            </span>
            <button
              onClick={handleClose}
              className="p-2 rounded-full hover:bg-white/10 transition-colors"
            >
              <X className="w-6 h-6 text-[#f5f5f5]" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // iOS cannot promote a standby without losing sound; buffer the next clip with a video that never plays.
  const upcoming = stories[current + 1] ?? nextAuthorPreview?.story;
  const iosNextVideoUrl =
    upcoming?.mediaType?.startsWith("video") && requiresMediaGestureElement() && supportsVideoPreload()
      ? getCompatibleVideoUrl(upcoming.mediaUrl)
      : null;

  return (
    <>
      {iosNextVideoUrl && (
        <video key={iosNextVideoUrl} src={iosNextVideoUrl} preload="auto" muted playsInline aria-hidden="true" className="hidden" />
      )}
      {/* Fallback <audio> when StoryModal renders standalone (/story/[id]); provider passes externalAudioRef on Home */}
      {!externalAudioRef && (
        <audio
          ref={localAudioRef}
          preload="auto"
          playsInline
          className="hidden"
        />
      )}
      <audio ref={preloadAudioRef} preload="auto" muted className="hidden" />

      <StoryUi
        author={author}
        stories={stories}
        current={current}
        attachProgressBarFill={attachProgressBarFill}
        isMuted={isMuted || videoPolicyMuted}
        isPlaying={effectivePlaying}
        onViewersOpenChange={handleViewersOpenChange}
        isBuffering={isBuffering}
        hasPrev={current > 0 || hasPrevAuthor}
        hasNext={current < stories.length - 1 || hasNextAuthor}
        onClose={handleClose}
        prevStory={goToPrev}
        nextStory={advanceToNext}
        setIsMuted={(updater) => {
          const currentEffectiveMuted = isMuted || videoPolicyMutedRef.current;
          const nextMuted =
            typeof updater === "function"
              ? updater(currentEffectiveMuted)
              : updater;
          videoPolicyMutedRef.current = false;
          setVideoPolicyMuted(false);
          isMutedRef.current = nextMuted;
          if (effectivePlaying) unlockStoryAudio(story);
          if (
            videoRef &&
            story?.mediaType?.startsWith("video") &&
            videoRef.dataset.poolOwner === `story:${story._id}`
          ) {
            const nextVideoMute = shouldMuteStoryVideo(story, nextMuted);
            videoRef.muted = nextVideoMute;
            if (!nextVideoMute) {
              markStoryVideoUnlocked();
            }
            if (effectivePlaying && videoRef.paused) {
              videoRef.play().catch(() => {});
            }
          }
          setIsMuted(nextMuted);
        }}
        setIsPlaying={(updater) => {
          const nextPlaying = typeof updater === "function" ? updater(isPlaying) : updater;
          const canPlay = !isViewersOpen && !isCubeDragging && !isActiveCallMediaLocked();
          if (nextPlaying && canPlay) unlockStoryAudio(story);
          // A playback toggle can recover policy mute, but an explicit hold must always pause.
          if (
            typeof updater === "function" && canPlay && videoRef &&
            story?.mediaType?.startsWith("video") &&
            videoRef.dataset.poolOwner === `story:${story._id}` &&
            (videoPolicyMutedRef.current || (effectivePlaying && videoRef.paused))
          ) {
            const shouldMuteVideo = shouldMuteStoryVideo(story, isMuted);
            videoPolicyMutedRef.current = false;
            setVideoPolicyMuted(false);
            videoRef.muted = shouldMuteVideo;
            videoRef.play().catch(() => {});
            setIsPlaying(true);
            return;
          }
          setIsPlaying(updater);
        }}
        hasPrevAuthor={Boolean(hasPrevAuthor)}
        hasNextAuthor={Boolean(hasNextAuthor)}
        prevAuthorPreview={prevAuthorPreview}
        nextAuthorPreview={nextAuthorPreview}
        carouselAuthors={carouselAuthors}
        useDesktopCarousel={useDesktopCarousel}
        onSelectAuthor={handleSelectAuthor}
        onCommitSlide={handleCommitSlide}
        onCommitAuthorSwitch={commitAuthorSwitch}
        onCubeInteractingChange={handleCubeInteractingChange}
        onSelectStorySlide={handleSelectStorySlide}
        storyFitStyles={storyFitStyles}
        setStoryFitStyles={setStoryFitStyles}
        activeVideoEl={videoRef}
        setVideoRef={setVideoRef}
        uniqueViewerCount={uniqueViewerCount}
      />
    </>
  );
};

export default StoryModal;
