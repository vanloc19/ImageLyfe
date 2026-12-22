"use client";

import React, { useEffect, useLayoutEffect, useCallback, useState, useRef } from "react";
import { X } from "lucide-react";
import SwiperCore from "swiper";
import "swiper/css";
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
import { getSessionUserId } from "@/utils/authSession";
import { getCompatibleVideoUrl } from "@/utils/mediaUrl";
import {
  isIOSWebKit,
  isStoryVideoUnlocked,
  markStoryVideoUnlocked,
  pauseAllStoryVideos,
  prepareStoryVideoOnGesture,
  primeStoryVideoOnGesture,
  subscribeMediaGestureUnlock,
  warmStoryVideoUrl,
} from "@/utils/iosVideoPool";
import StoryUi from "./StoryViewer";
import type {
  Author,
  AuthorPreview,
  Story,
  StoryAuthorCarouselItem,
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
  externalAudioRef,
}) => {
  const [isPlaying, setIsPlaying] = useState(true);
  const [isViewersOpen, setIsViewersOpen] = useState(false);
  const isViewersOpenRef = useRef(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoPolicyMuted, setVideoPolicyMuted] = useState(false);
  const videoPolicyMutedRef = useRef(false);

  const effectivePlaying = isPlaying && !isViewersOpen;

  const handleViewersOpenChange = useCallback((nextOpen: boolean) => {
    isViewersOpenRef.current = nextOpen;
    setIsViewersOpen(nextOpen);
  }, []);
  const progressBarFillRef = useRef<HTMLDivElement | null>(null);
  const progressRatioRef = useRef<number>(0);
  const attachProgressBarFill = useCallback((el: HTMLDivElement | null) => {
    progressBarFillRef.current = el;
    if (el) {
      el.style.transform = `scaleX(${progressRatioRef.current})`;
    }
  }, []);
  const [isBuffering, setIsBuffering] = useState(false);
  const [videoRef, setVideoRef] = useState<HTMLVideoElement | null>(null);
  const [duration, setDuration] = useState<number>(7000);
  const [current, setCurrent] = useState(initialIndex);

  // Use shared always-mounted <audio> from StoryContext when available (already gesture-unlocked at click time),
  // falling back to a local <audio> for standalone /story/:id page mounts.
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const getAudioEl = useCallback(
    () => externalAudioRef?.current || localAudioRef.current,
    [externalAudioRef]
  );

  // Pause Story video & audio immediately whenever any direct or group call is active
  useEffect(() => {
    if (!open) return;
    let unsub: (() => void) | undefined;
    let cancelled = false;
    void import("@/utils/callMediaLock").then(({ isActiveCallMediaLocked, subscribeActiveCallMediaLock }) => {
      if (cancelled) return;
      if (isActiveCallMediaLocked()) {
        setIsPlaying(false);
        pauseAllStoryVideos();
        getAudioEl()?.pause();
      }
      unsub = subscribeActiveCallMediaLock((locked) => {
        if (locked) {
          setIsPlaying(false);
          pauseAllStoryVideos();
          getAudioEl()?.pause();
        }
      });
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [open, getAudioEl]);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const swiperRef = useRef<SwiperCore | null>(null);
  const rafRef = useRef<number | null>(null);
  const elapsedRef = useRef<number>(0);
  const lastTickRef = useRef<number>(0);
  const advanceLockRef = useRef<boolean>(false);
  const pendingAuthorSwitchRef = useRef<"next" | "prev" | null>(null);
  const pendingSwitchTimerRef = useRef<number | null>(null);
  const isSyncingSwiperRef = useRef<boolean>(false);
  const audioPlayTokenRef = useRef<number>(0);
  const activeAudioTargetRef = useRef<string | null>(null);
  const shouldPlayAudioRef = useRef<boolean>(false);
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
  // Base sentinel presence ONLY on synchronously-known hasPrevAuthor / hasNextAuthor
  // (never wait for async preview fetches, which used to flip leadOffset and remount Swiper mid-playback!).
  const hasPrevSentinel = !useDesktopCarousel && Boolean(hasPrevAuthor);
  const hasNextSentinel = !useDesktopCarousel && Boolean(hasNextAuthor);
  const leadOffset = hasPrevSentinel ? 1 : 0;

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

  // Pause & mute cleanly without calling removeAttribute("src") + load(), which revokes Chrome/Safari autoplay blessing,
  // and clear activeAudioTargetRef so any in-flight play() Promise for an older slide immediately pauses on resolve.
  const stopAndClearAudio = useCallback((audio: HTMLAudioElement | null) => {
    audioPlayTokenRef.current += 1;
    activeAudioTargetRef.current = null;
    shouldPlayAudioRef.current = false;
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

  // Synchronously unlock only the target slide's audio + Story video pool inside direct user click/touch gestures (iOS Safari requirement)
  const unlockStoryAudio = useCallback(
    (expectedUrl?: string) => {
      primeStoryVideoOnGesture();
      const audio = getAudioEl();
      if (!audio) return;
      if (!expectedUrl) {
        stopAndClearAudio(audio);
        return;
      }
      const prevSrc = audio.getAttribute("data-story-src");
      const token =
        prevSrc === expectedUrl
          ? audioPlayTokenRef.current
          : ++audioPlayTokenRef.current;
      activeAudioTargetRef.current = expectedUrl;
      shouldPlayAudioRef.current = !isViewersOpenRef.current;
      try {
        if (prevSrc !== expectedUrl) {
          audio.pause();
          audio.setAttribute("data-story-src", expectedUrl);
          if (audio.src !== expectedUrl) {
            audio.src = expectedUrl;
            audio.load();
          }
        }
        audio.muted = isMutedRef.current;
        if (audio.paused && shouldPlayAudioRef.current) {
          const p = audio.play();
          if (p && typeof p.then === "function") {
            p.then(() => {
              if (
                activeAudioTargetRef.current !== expectedUrl ||
                !shouldPlayAudioRef.current ||
                audio.getAttribute("data-story-src") !== expectedUrl
              ) {
                audio.pause();
                audio.muted = true;
                return;
              }
              if (token === audioPlayTokenRef.current) {
                audio.muted = isMutedRef.current;
              }
            }).catch(() => {});
          }
        }
      } catch {
        // Ignore transient gesture lock errors
      }
    },
    [getAudioEl, stopAndClearAudio]
  );

  const handleClose = useCallback(() => {
    pauseAllStoryVideos();
    stopAndClearAudio(getAudioEl());
    stopAndClearAudio(preloadAudioRef.current);
    if (deltail) {
      onClose();
    } else {
      window.history.replaceState({}, "", prevPathRef.current || "/");
      onClose();
    }
  }, [deltail, getAudioEl, onClose, stopAndClearAudio]);

  // Ensure audio & pooled video pause immediately if StoryModal unmounts
  useEffect(() => {
    const preload = preloadAudioRef.current;
    return () => {
      pauseAllStoryVideos();
      stopAndClearAudio(getAudioEl());
      stopAndClearAudio(preload);
    };
  }, [getAudioEl, stopAndClearAudio]);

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

  const clearPendingSwitchTimer = useCallback(() => {
    if (pendingSwitchTimerRef.current !== null) {
      window.clearTimeout(pendingSwitchTimerRef.current);
      pendingSwitchTimerRef.current = null;
    }
  }, []);

  const commitAuthorSwitch = useCallback(
    (dir: "next" | "prev") => {
      clearPendingSwitchTimer();
      pendingAuthorSwitchRef.current = null;
      pauseAllStoryVideos();
      stopAndClearAudio(getAudioEl());
      if (dir === "next" && onNextAuthor) {
        onNextAuthor();
      } else if (dir === "prev" && onPrevAuthor) {
        onPrevAuthor();
      }
    },
    [clearPendingSwitchTimer, getAudioEl, onNextAuthor, onPrevAuthor, stopAndClearAudio]
  );

  const handleSelectAuthor = useCallback(
    (targetAuthorId: string) => {
      if (!targetAuthorId || targetAuthorId === author._id) return;
      pauseAllStoryVideos();
      stopAndClearAudio(getAudioEl());
      primeStoryVideoOnGesture();
      onSelectAuthor?.(targetAuthorId);
    },
    [author._id, getAudioEl, onSelectAuthor, stopAndClearAudio]
  );

  // Reset slide index when author changes or modal opens (instant 0ms jump because sentinel already painted the exact same cover)
  useEffect(() => {
    if (open) {
      clearPendingSwitchTimer();
      pendingAuthorSwitchRef.current = null;
      const clamped = Math.max(0, Math.min(initialIndex, Math.max(0, stories.length - 1)));
      if (!stories[clamped]?.audioUrl) {
        stopAndClearAudio(getAudioEl());
      }
      setCurrent(clamped);
      setIsBuffering(false);
      resetProgress();
      const targetSwiperIdx = clamped + leadOffset;
      if (swiperRef.current) {
        isSyncingSwiperRef.current = true;
        swiperRef.current.update();
        if (swiperRef.current.activeIndex !== targetSwiperIdx) {
          swiperRef.current.slideTo(targetSwiperIdx, 0, false);
        }
        window.requestAnimationFrame(() => {
          isSyncingSwiperRef.current = false;
        });
      }
    }
    return () => {
      clearPendingSwitchTimer();
    };
  }, [open, author._id, initialIndex, stories.length, resetProgress, leadOffset, clearPendingSwitchTimer]);

  useLayoutEffect(() => {
    resetProgress();
  }, [current, story?._id, resetProgress]);

  const advanceToNext = useCallback(() => {
    if (pendingAuthorSwitchRef.current) return;
    setIsPlaying(true);
    if (current < stories.length - 1) {
      const nextSlide = stories[current + 1];
      if (nextSlide?.mediaType?.startsWith("video") && nextSlide.mediaUrl) {
        const shouldMuteNext = nextSlide.audioUrl
          ? nextSlide.muteOriginalAudio !== false
          : isMutedRef.current;
        prepareStoryVideoOnGesture(
          getCompatibleVideoUrl(nextSlide.mediaUrl),
          shouldMuteNext
        );
      } else {
        pauseAllStoryVideos();
      }
      unlockStoryAudio(nextSlide?.audioUrl);
      if (swiperRef.current) {
        swiperRef.current.slideNext();
      } else {
        setCurrent((c) => Math.min(stories.length - 1, c + 1));
      }
      return;
    }
    if (hasNextSentinel && swiperRef.current && onNextAuthor) {
      if (nextAuthorPreview?.story?.mediaType?.startsWith("video") && nextAuthorPreview.story.mediaUrl) {
        const shouldMuteNext = nextAuthorPreview.story.audioUrl
          ? nextAuthorPreview.story.muteOriginalAudio !== false
          : isMutedRef.current;
        prepareStoryVideoOnGesture(
          getCompatibleVideoUrl(nextAuthorPreview.story.mediaUrl),
          shouldMuteNext
        );
      } else {
        pauseAllStoryVideos();
      }
      stopAndClearAudio(getAudioEl());
      pendingAuthorSwitchRef.current = "next";
      swiperRef.current.slideNext();
      clearPendingSwitchTimer();
      pendingSwitchTimerRef.current = window.setTimeout(() => {
        if (pendingAuthorSwitchRef.current === "next") {
          commitAuthorSwitch("next");
        }
      }, isMobileViewport ? 160 : 340);
      return;
    }
    pauseAllStoryVideos();
    stopAndClearAudio(getAudioEl());
    if (hasNextAuthor && onNextAuthor) {
      onNextAuthor();
      return;
    }
    if (!deltail) {
      handleClose();
    }
  }, [
    unlockStoryAudio,
    stopAndClearAudio,
    getAudioEl,
    current,
    stories,
    hasNextSentinel,
    hasNextAuthor,
    nextAuthorPreview,
    onNextAuthor,
    deltail,
    handleClose,
    clearPendingSwitchTimer,
    commitAuthorSwitch,
    isMobileViewport,
  ]);

  const goToPrev = useCallback(() => {
    if (pendingAuthorSwitchRef.current) return;
    setIsPlaying(true);
    if (current > 0) {
      const prevSlide = stories[current - 1];
      if (prevSlide?.mediaType?.startsWith("video") && prevSlide.mediaUrl) {
        const shouldMutePrev = prevSlide.audioUrl
          ? prevSlide.muteOriginalAudio !== false
          : isMutedRef.current;
        prepareStoryVideoOnGesture(
          getCompatibleVideoUrl(prevSlide.mediaUrl),
          shouldMutePrev
        );
      } else {
        pauseAllStoryVideos();
      }
      unlockStoryAudio(prevSlide?.audioUrl);
      if (swiperRef.current) {
        swiperRef.current.slidePrev();
      } else {
        setCurrent((c) => Math.max(0, c - 1));
      }
      return;
    }
    if (hasPrevSentinel && swiperRef.current && onPrevAuthor) {
      if (prevAuthorPreview?.story?.mediaType?.startsWith("video") && prevAuthorPreview.story.mediaUrl) {
        const shouldMutePrev = prevAuthorPreview.story.audioUrl
          ? prevAuthorPreview.story.muteOriginalAudio !== false
          : isMutedRef.current;
        prepareStoryVideoOnGesture(
          getCompatibleVideoUrl(prevAuthorPreview.story.mediaUrl),
          shouldMutePrev
        );
      } else {
        pauseAllStoryVideos();
      }
      stopAndClearAudio(getAudioEl());
      pendingAuthorSwitchRef.current = "prev";
      swiperRef.current.slidePrev();
      clearPendingSwitchTimer();
      pendingSwitchTimerRef.current = window.setTimeout(() => {
        if (pendingAuthorSwitchRef.current === "prev") {
          commitAuthorSwitch("prev");
        }
      }, isMobileViewport ? 160 : 340);
      return;
    }
    pauseAllStoryVideos();
    stopAndClearAudio(getAudioEl());
    if (hasPrevAuthor && onPrevAuthor) {
      onPrevAuthor();
    }
  }, [
    unlockStoryAudio,
    stopAndClearAudio,
    getAudioEl,
    current,
    stories,
    hasPrevSentinel,
    hasPrevAuthor,
    prevAuthorPreview,
    onPrevAuthor,
    clearPendingSwitchTimer,
    commitAuthorSwitch,
    isMobileViewport,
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
        setDuration(Math.min(Math.round(videoRef.duration * 1000), 60000));
        return;
      }
      if (s.videoDuration && s.videoDuration > 0) {
        setDuration(Math.min(Math.round(s.videoDuration * 1000), 60000));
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
          setDuration(Math.min(Math.round(videoRef.duration * 1000), 60000));
          return;
        }
        if (s.videoDuration && s.videoDuration > 0) {
          setDuration(Math.min(Math.round(s.videoDuration * 1000), 60000));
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
    const audio = getAudioEl();
    if (!audio) return;

    const targetUrl = story?.audioUrl || "";
    const clipStart = Math.max(0, Number(story?.audioStart) || 0);

    if (!open || !targetUrl) {
      stopAndClearAudio(audio);
      setIsBuffering(false);
      return;
    }

    let cancelled = false;
    const isSameSrc = audio.getAttribute("data-story-src") === targetUrl;
    const runToken = isSameSrc
      ? audioPlayTokenRef.current
      : ++audioPlayTokenRef.current;
    activeAudioTargetRef.current = targetUrl;
    shouldPlayAudioRef.current = effectivePlaying;

    const isStaleAudioRun = () =>
      cancelled ||
      activeAudioTargetRef.current !== targetUrl ||
      !shouldPlayAudioRef.current ||
      audio.getAttribute("data-story-src") !== targetUrl;

    const enforcePauseIfStale = () => {
      if (
        activeAudioTargetRef.current !== targetUrl ||
        !shouldPlayAudioRef.current ||
        audio.getAttribute("data-story-src") !== targetUrl
      ) {
        audio.pause();
        audio.muted = true;
        return true;
      }
      return cancelled || runToken !== audioPlayTokenRef.current;
    };

    const tryPlayAudio = () => {
      if (enforcePauseIfStale()) {
        return;
      }
      audio.muted = isMuted;
      try {
        if (
          Math.abs(audio.currentTime - clipStart) > 0.4 &&
          elapsedRef.current < 300
        ) {
          audio.currentTime = clipStart;
        }
      } catch {
        // Seek will apply after loadedmetadata
      }
      if (!effectivePlaying) {
        audio.pause();
        setIsBuffering(false);
        return;
      }
      // Never auto-mute or force-pause on AbortError / rapid slide switch: simply wait for canplay and play!
      const playPromise = audio.play();
      if (playPromise) {
        playPromise
          .then(() => {
            if (enforcePauseIfStale()) {
              return;
            }
            setIsBuffering(false);
          })
          .catch(() => {
            if (!cancelled && audio.readyState >= 3) {
              setIsBuffering(false);
            }
          });
      }
    };

    const handleReady = () => {
      if (enforcePauseIfStale()) {
        return;
      }
      if (elapsedRef.current < 300 && clipStart > 0 && Math.abs(audio.currentTime - clipStart) > 0.6) {
        try {
          audio.currentTime = clipStart;
        } catch {}
      }
      setIsBuffering(false);
      if (effectivePlaying && audio.paused) {
        audio.muted = isMuted;
        const p = audio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            enforcePauseIfStale();
          }).catch(() => {});
        }
      }
    };

    const handleWaiting = () => {
      if (!isStaleAudioRun() && effectivePlaying && audio.readyState < 3) {
        setIsBuffering(true);
      }
    };

    const handlePlaying = () => {
      if (enforcePauseIfStale()) {
        return;
      }
      setIsBuffering(false);
    };

    const handleError = () => {
      if (!cancelled) setIsBuffering(false);
    };

    audio.addEventListener("loadeddata", handleReady);
    audio.addEventListener("canplay", handleReady);
    audio.addEventListener("seeked", handlePlaying);
    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("waiting", handleWaiting);
    audio.addEventListener("error", handleError);

    if (!isSameSrc) {
      setIsBuffering(true);
      audio.pause();
      audio.setAttribute("data-story-src", targetUrl);
      if (audio.src !== targetUrl) {
        audio.src = targetUrl;
        audio.load();
      }
    } else if (audio.readyState >= 3) {
      setIsBuffering(false);
    }

    // Safety guard so spinner never lingers if cached audio already ready
    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) setIsBuffering(false);
    }, 900);

    tryPlayAudio();

    return () => {
      cancelled = true;
      shouldPlayAudioRef.current = false;
      window.clearTimeout(safetyTimer);
      try {
        audio.pause();
        audio.muted = true;
      } catch {
        // Ignore cleanup errors
      }
      audio.removeEventListener("loadeddata", handleReady);
      audio.removeEventListener("canplay", handleReady);
      audio.removeEventListener("seeked", handlePlaying);
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("waiting", handleWaiting);
      audio.removeEventListener("error", handleError);
    };
  }, [open, story?._id, story?.audioUrl, story?.audioStart, effectivePlaying, isMuted, getAudioEl, stopAndClearAudio]);

  // Preload NEXT slide's audio & image so switching slides plays with 0ms delay
  useEffect(() => {
    const nextSlide = stories[current + 1];
    if (!open) return;

    if (nextSlide) {
      if (nextSlide.mediaType === "image" && nextSlide.mediaUrl) {
        const img = new window.Image();
        img.src = nextSlide.mediaUrl;
      } else if (nextSlide.mediaType === "video" && nextSlide.mediaUrl) {
        warmStoryVideoUrl(getCompatibleVideoUrl(nextSlide.mediaUrl));
      }

      if (nextSlide.audioUrl && preloadAudioRef.current) {
        const pre = preloadAudioRef.current;
        if (pre.getAttribute("data-preload-src") !== nextSlide.audioUrl) {
          pre.setAttribute("data-preload-src", nextSlide.audioUrl);
          pre.src = nextSlide.audioUrl;
          pre.load();
        }
      }
      return;
    }

    // On the last slide of the current author, pre-warm the next author's first Story video in the standby Story pool slot
    if (
      nextAuthorPreview?.story?.mediaType === "video" &&
      nextAuthorPreview.story.mediaUrl
    ) {
      warmStoryVideoUrl(getCompatibleVideoUrl(nextAuthorPreview.story.mediaUrl));
    }
  }, [open, current, stories, nextAuthorPreview]);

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

    if (!videoRef) return;
    if (videoRef.dataset.poolOwner !== expectedOwner) {
      try {
        videoRef.pause();
        videoRef.muted = true;
      } catch {
        // Ignore stale ref pause errors
      }
      return;
    }

    let cancelled = false;
    const isStaleVideoRun = () =>
      cancelled || videoRef.dataset.poolOwner !== expectedOwner;

    const shouldMuteVideo = story?.audioUrl
      ? story.muteOriginalAudio !== false
      : isMuted;

    if (shouldMuteVideo) {
      videoPolicyMutedRef.current = false;
      setVideoPolicyMuted(false);
    } else if (isIOSWebKit() && !isStoryVideoUnlocked()) {
      // Keep muted until next gesture unlock; unmuting an unprimed iOS <video> mid-play causes WebKit to pause it!
      videoPolicyMutedRef.current = true;
      setVideoPolicyMuted(true);
    }

    videoRef.muted = shouldMuteVideo || videoPolicyMutedRef.current;
    videoRef.volume = 1;

    const tryPlayVideo = () => {
      if (isStaleVideoRun() || !effectivePlaying) {
        if (isStaleVideoRun()) {
          try {
            videoRef.pause();
            videoRef.muted = true;
          } catch {
            // Ignore pause errors
          }
        }
        return;
      }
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

      const playPromise = videoRef.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise
          .then(() => {
            if (isStaleVideoRun()) {
              try {
                videoRef.pause();
                videoRef.muted = true;
              } catch {
                // Ignore stale pause errors
              }
              return;
            }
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
            if (errName === "AbortError") return;

            // iOS Safari / WebKit blocked unmuted autoplay (e.g. direct /story/[id] open without prior tap):
            // immediately fall back to muted playback so video NEVER stalls, then auto-unmute on first touch.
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
      if (isStaleVideoRun()) {
        try {
          videoRef.pause();
          videoRef.muted = true;
        } catch {
          // Ignore stale pause errors
        }
        return;
      }
      setIsBuffering(false);
      if (!videoRef.muted) {
        markStoryVideoUnlocked();
        videoPolicyMutedRef.current = false;
        setVideoPolicyMuted(false);
      }
    };
    const handleReady = () => {
      if (isStaleVideoRun()) {
        try {
          videoRef.pause();
          videoRef.muted = true;
        } catch {
          // Ignore stale pause errors
        }
        return;
      }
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
            if (isStaleVideoRun()) {
              try {
                videoRef.pause();
                videoRef.muted = true;
              } catch {
                // Ignore stale pause errors
              }
              return;
            }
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

  // Smooth RAF progress bar — pauses while buffering or viewing details sheet!
  useEffect(() => {
    if (!open || !effectivePlaying || isBuffering) {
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
          videoRef.readyState >= 2 &&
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
    isBuffering,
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

  const handleSlideChange = useCallback(
    (swiper: SwiperCore) => {
      if (isSyncingSwiperRef.current) return;
      const swIdx = swiper.activeIndex;

      if (hasPrevSentinel && swIdx === 0) {
        pauseAllStoryVideos();
        stopAndClearAudio(getAudioEl());
        primeStoryVideoOnGesture();
        pendingAuthorSwitchRef.current = "prev";
        clearPendingSwitchTimer();
        pendingSwitchTimerRef.current = window.setTimeout(() => {
          if (pendingAuthorSwitchRef.current === "prev") {
            commitAuthorSwitch("prev");
          }
        }, isMobileViewport ? 250 : 390);
        return;
      }

      if (hasNextSentinel && swIdx === leadOffset + stories.length) {
        pauseAllStoryVideos();
        stopAndClearAudio(getAudioEl());
        primeStoryVideoOnGesture();
        pendingAuthorSwitchRef.current = "next";
        clearPendingSwitchTimer();
        pendingSwitchTimerRef.current = window.setTimeout(() => {
          if (pendingAuthorSwitchRef.current === "next") {
            commitAuthorSwitch("next");
          }
        }, isMobileViewport ? 250 : 390);
        return;
      }

      const realIdx = Math.max(0, Math.min(stories.length - 1, swIdx - leadOffset));
      const targetSlide = stories[realIdx];
      primeStoryVideoOnGesture();
      if (!targetSlide?.mediaType?.startsWith("video")) {
        pauseAllStoryVideos();
      }
      if (!isViewersOpenRef.current) {
        unlockStoryAudio(targetSlide?.audioUrl);
        setIsPlaying(true);
      }
      setCurrent(realIdx);
    },
    [
      hasPrevSentinel,
      hasNextSentinel,
      leadOffset,
      stories,
      getAudioEl,
      stopAndClearAudio,
      unlockStoryAudio,
      clearPendingSwitchTimer,
      commitAuthorSwitch,
      isMobileViewport,
    ]
  );

  const handleSlideChangeTransitionEnd = useCallback(
    (swiper: SwiperCore) => {
      if (isSyncingSwiperRef.current) return;
      if (
        pendingAuthorSwitchRef.current === "next" ||
        (hasNextSentinel && swiper.activeIndex === leadOffset + stories.length)
      ) {
        commitAuthorSwitch("next");
        return;
      }
      if (
        pendingAuthorSwitchRef.current === "prev" ||
        (hasPrevSentinel && swiper.activeIndex === 0)
      ) {
        commitAuthorSwitch("prev");
      }
    },
    [hasNextSentinel, hasPrevSentinel, leadOffset, stories.length, commitAuthorSwitch]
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

  if (!stories || stories.length === 0) {
    return (
      <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#0c1014]/90">
        <div className="bg-[#212328] rounded-xl shadow-lg p-8 min-w-[320px] min-h-[200px] flex flex-col items-center">
          <div className="flex items-center justify-between w-full mb-4">
            <span className="text-[#f5f5f5] text-lg font-semibold">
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

  return (
    <>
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
          unlockStoryAudio(story?.audioUrl);
          if (
            videoRef &&
            story?.mediaType?.startsWith("video") &&
            videoRef.dataset.poolOwner === `story:${story._id}`
          ) {
            const nextVideoMute = story?.audioUrl
              ? story.muteOriginalAudio !== false
              : nextMuted;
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
          unlockStoryAudio(story?.audioUrl);
          // If iOS policy-muted or stalled a video slide, first tap unlocks sound & resumes instead of pausing
          if (
            videoRef &&
            story?.mediaType?.startsWith("video") &&
            videoRef.dataset.poolOwner === `story:${story._id}` &&
            (videoPolicyMutedRef.current || (effectivePlaying && videoRef.paused))
          ) {
            const shouldMuteVideo = story?.audioUrl
              ? story.muteOriginalAudio !== false
              : isMuted;
            videoPolicyMutedRef.current = false;
            setVideoPolicyMuted(false);
            videoRef.muted = shouldMuteVideo;
            videoRef.play().catch(() => {});
            setIsPlaying(true);
            return;
          }
          setIsPlaying(updater);
        }}
        initialIndex={initialIndex}
        leadOffset={leadOffset}
        hasPrevSentinel={hasPrevSentinel}
        hasNextSentinel={hasNextSentinel}
        prevAuthorPreview={prevAuthorPreview}
        nextAuthorPreview={nextAuthorPreview}
        carouselAuthors={carouselAuthors}
        useDesktopCarousel={useDesktopCarousel}
        onSelectAuthor={handleSelectAuthor}
        swiperRef={swiperRef}
        handleSlideChange={handleSlideChange}
        handleSlideChangeTransitionEnd={handleSlideChangeTransitionEnd}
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
