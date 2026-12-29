// contexts/StoryContext.tsx
"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStoryHome, getStoryById } from "@/store/story";
import { getStoriesByUser } from "@/services/StoryService";
import { useBodyScrollLock } from "@/utils/bodyScrollLock";
import { isActiveCallMediaLocked } from "@/utils/callMediaLock";
import StoryModal, {
  type StoryAuthorCarouselItem,
} from "@/components/story/StoryModal";
import type { Story, StoryMusicInfo } from "@/types/Story";
import { clearLegacyStoryLocalStorage } from "@/utils/storyLocalStorage";
import { getPlayableVideoUrl, prefetchStoryItems } from "@/utils/mediaPrefetch";
import { getCompatibleVideoUrl, getVideoPosterUrl } from "@/utils/mediaUrl";
import {
  getCachedMediaDuration,
  setCachedMediaDuration,
} from "@/utils/mediaDurationCache";
import {
  isMobileVideoEnvironment,
  pauseAllStoryVideos,
  prepareStoryVideoOnGesture,
  primeStoryVideoOnGesture,
} from "@/utils/iosVideoPool";
import { dedupeRequest } from "@/utils/fastCache";

// Tiny 44-byte silent PCM WAV to unlock unmuted autoplay inside user click gestures before async story API resolves
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

export interface StoryAuthorType {
  _id: string;
  username: string;
  profilePicture?: string;
  checkMark?: boolean;
}

export interface StoryModalItem {
  _id: string;
  mediaUrl: string;
  posterUrl?: string | null;
  mediaType: "image" | "video";
  audioUrl?: string;
  audioStart?: number;
  audioDuration?: number;
  videoDuration?: number;
  muteOriginalAudio?: boolean;
  musicInfo?: StoryMusicInfo | null;
  showMusicCard?: boolean;
  captionPos?: { x: number; y: number } | null;
  caption?: string;
  createdAt: string;
  expiresAt?: string;
  hasViewed?: boolean;
}

interface StoryContextType {
  openStory: (
    author: StoryAuthorType,
    initialIndex?: number,
    authorQueue?: StoryAuthorType[]
  ) => Promise<void>;
  prefetchStoryAuthors: (authors: StoryAuthorType[], maxCount?: number) => void;
  isLoading: boolean;
  isAuthorViewed: (authorId: string, fallbackViewed?: boolean) => boolean;
  viewedStatusVersion: number;
}

const StoryContext = createContext<StoryContextType | undefined>(undefined);

export const useStory = () => {
  const context = useContext(StoryContext);
  if (!context) {
    throw new Error("useStory must be used within a StoryProvider");
  }
  return context;
};

function transformRawStories(stories: Story[]): StoryModalItem[] {
  return (stories || [])
    .filter((s) => Boolean(s?.media && s?.mediaType))
    .map((s) => {
      const mediaType: "image" | "video" = s.mediaType?.includes("video")
        ? "video"
        : "image";
      const mediaUrl = s.media || "";
      const cachedVideoDur =
        mediaType === "video" ? getCachedMediaDuration(mediaUrl) : 0;
      const resolvedVideoDur =
        s.videoDuration && s.videoDuration > 0
          ? s.videoDuration
          : cachedVideoDur > 0
          ? cachedVideoDur
          : undefined;
      if (mediaType === "video" && s.videoDuration && s.videoDuration > 0) {
        setCachedMediaDuration(mediaUrl, s.videoDuration);
      }
      if (s.audio && s.audioDuration && s.audioDuration > 0) {
        setCachedMediaDuration(s.audio, s.audioDuration);
      }
      return {
        _id: s._id,
        mediaUrl,
        posterUrl: s.posterUrl || null,
        mediaType,
        audioUrl: s.audio || undefined,
        audioStart: Number(s.audioStart) || 0,
        audioDuration: s.audioDuration || undefined,
        videoDuration: resolvedVideoDur,
        muteOriginalAudio:
          s.muteOriginalAudio === undefined
            ? Boolean(s.audio)
            : Boolean(s.muteOriginalAudio),
        musicInfo: s.musicInfo || null,
        showMusicCard: s.showMusicCard !== false,
        captionPos: s.captionPos || null,
        caption: s.caption || undefined,
        createdAt: s.createdAt || new Date().toISOString(),
        expiresAt: s.expiresAt || undefined,
        hasViewed: Boolean(s.hasViewed),
      };
    });
}

export const StoryProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const dispatch = useAppDispatch();
  const viewedAuthorIds = useAppSelector(
    (state) => state.story.viewedAuthorIds
  );
  const homeStoryGroups = useAppSelector((state) => state.story.stories);
  const homeStoryPage = useAppSelector((state) => state.story.page);
  const homeStoryHasMore = useAppSelector((state) => state.story.hasMore);
  const homeStoryLoadingMore = useAppSelector((state) => state.story.loadingMore);
  const homeStorySeed = useAppSelector((state) => state.story.seed);
  const isHomeQueueRef = useRef(false);

  const [showModal, setShowModal] = useState(false);
  const showModalRef = useRef(false);
  showModalRef.current = showModal;
  const [modalAuthor, setModalAuthor] = useState<StoryAuthorType | null>(null);
  const [modalInitialIndex, setModalInitialIndex] = useState(0);
  const [modalStories, setModalStories] = useState<StoryModalItem[]>([]);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSwitchingAuthor, setIsSwitchingAuthor] = useState(false);
  const authorSwitchTokenRef = useRef(0);
  const openRequestTokenRef = useRef(0);
  const pendingOpenArgsRef = useRef<{
    author: StoryAuthorType;
    initialIndex: number;
    explicitQueue?: StoryAuthorType[];
  } | null>(null);
  const [modalDurations, setModalDurations] = useState<number[]>([]);
  const [authorQueue, setAuthorQueue] = useState<StoryAuthorType[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [prevAuthorPreview, setPrevAuthorPreview] = useState<{
    author: StoryAuthorType;
    story: StoryModalItem;
  } | null>(null);
  const [nextAuthorPreview, setNextAuthorPreview] = useState<{
    author: StoryAuthorType;
    story: StoryModalItem;
  } | null>(null);
  const [prefetchVersion, setPrefetchVersion] = useState(0);
  const pendingSelectAuthorRef = useRef<string | null>(null);

  // Cache prefetched stories by authorId with TTL so opening & user-to-user transitions are instantaneous (0ms)
  const prefetchedByAuthorRef = useRef<Record<string, StoryModalItem[]>>({});
  const prefetchedAtRef = useRef<Record<string, number>>({});
  const activeAuthorIdRef = useRef<string | null>(null);
  const STORY_PREFETCH_TTL_MS = 90_000;
  // Always-mounted <audio> element at provider root so user-click autoplay unlocks BEFORE async API fetches finish
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);

  const primeSharedAudioOnGesture = useCallback(() => {
    const audio = sharedAudioRef.current;
    if (!audio || isActiveCallMediaLocked() || audio.dataset.preloadSrc) return;
    try {
      audio.muted = false;
      if (!audio.getAttribute("data-story-src")) {
        audio.src = SILENT_WAV_DATA_URI;
        const p = audio.play();
        if (p) {
          p.then(() => {
            if (!audio.getAttribute("data-story-src")) {
              audio.pause();
            }
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore gesture priming errors
    }
  }, []);

  useEffect(() => {
    clearLegacyStoryLocalStorage();
  }, []);

  const isAuthorViewed = useCallback(
    (authorId: string, fallbackViewed?: boolean) => {
      if (authorId && authorId in viewedAuthorIds) {
        return Boolean(viewedAuthorIds[authorId]);
      }
      return Boolean(fallbackViewed);
    },
    [viewedAuthorIds]
  );

  const loadAuthorStories = useCallback(
    async (
      author: StoryAuthorType,
      options: { forceFresh?: boolean } = {}
    ): Promise<StoryModalItem[]> => {
      const cached = prefetchedByAuthorRef.current[author._id];
      const fetchedAt = prefetchedAtRef.current[author._id] || 0;
      const isFresh = Date.now() - fetchedAt <= STORY_PREFETCH_TTL_MS;
      if (!options.forceFresh && cached && cached.length > 0 && isFresh) {
        return cached;
      }
      return dedupeRequest(`req:storyAuthor:${author._id}`, async () => {
        const result = await dispatch(getStoryById(author._id));
        if (!getStoryById.fulfilled.match(result)) return cached || [];
        const transformed = transformRawStories(result.payload);
        if (transformed.length > 0) {
          prefetchedByAuthorRef.current[author._id] = transformed;
          prefetchedAtRef.current[author._id] = Date.now();
          if (showModalRef.current) {
            setPrefetchVersion((v) => v + 1);
          }
          prefetchStoryItems(transformed, 0, 8);
        }
        return transformed;
      }).catch(() => cached || []);
    },
    [dispatch]
  );

  // Warm upcoming authors' story metadata + media (images, ~5-10s video opening chunks, music audio)
  const warmSingleAuthor = useCallback(
    (author: StoryAuthorType, mediaCount = 4): Promise<StoryModalItem[]> => {
      const cached = prefetchedByAuthorRef.current[author._id];
      const fetchedAt = prefetchedAtRef.current[author._id] || 0;
      if (
        cached &&
        cached.length > 0 &&
        Date.now() - fetchedAt <= STORY_PREFETCH_TTL_MS
      ) {
        prefetchStoryItems(cached, 0, mediaCount);
        return Promise.resolve(cached);
      }

      return dedupeRequest(`req:storyAuthor:${author._id}`, async () => {
        const raw = await getStoriesByUser(author._id);
        const list = transformRawStories(raw);
        if (list.length > 0) {
          prefetchedByAuthorRef.current[author._id] = list;
          prefetchedAtRef.current[author._id] = Date.now();
          // Skip state bump while modal is closed so mobile touchstart prefetch
          // never re-renders the Story tray between touchstart and click.
          if (showModalRef.current) {
            setPrefetchVersion((v) => v + 1);
          }
          prefetchStoryItems(list, 0, mediaCount);
        }
        return list;
      }).catch(() => []);
    },
    []
  );

  const prefetchStoryAuthors = useCallback(
    (authors: StoryAuthorType[], maxCount = 5) => {
      if (!Array.isArray(authors) || authors.length === 0) return;
      authors.slice(0, maxCount).forEach((author, idx) => {
        if (!author?._id) return;
        void warmSingleAuthor(author, idx < 2 ? 4 : 2);
      });
    },
    [warmSingleAuthor]
  );

  const prefetchAdjacentAuthor = useCallback(
    (queue: StoryAuthorType[], currentAuthorId: string) => {
      activeAuthorIdRef.current = currentAuthorId;
      const idx = queue.findIndex((a) => a._id === currentAuthorId);
      if (idx === -1) {
        setPrevAuthorPreview(null);
        setNextAuthorPreview(null);
        return;
      }

      // Lookahead upcoming story authors: on mobile/iOS cap to +1..+2 so background fetches
      // never starve the active Story video's cellular/Wi-Fi startup bandwidth.
      const mobile = isMobileVideoEnvironment();
      const nextAuthor = queue[idx + 1] || null;
      if (!nextAuthor) {
        setNextAuthorPreview(null);
      } else {
        const cachedNext = prefetchedByAuthorRef.current[nextAuthor._id];
        const nextMediaCount = mobile ? 2 : 6;
        if (cachedNext && cachedNext.length > 0) {
          setNextAuthorPreview({ author: nextAuthor, story: cachedNext[0] });
          prefetchStoryItems(cachedNext, 0, nextMediaCount);
        } else {
          setNextAuthorPreview(null);
          void warmSingleAuthor(nextAuthor, nextMediaCount).then((list) => {
            if (list.length > 0 && activeAuthorIdRef.current === currentAuthorId) {
              setNextAuthorPreview({ author: nextAuthor, story: list[0] });
            }
          });
        }
      }

      // Prefetch authors ahead in background (desktop: +2..+6; mobile/iOS: only +2)
      const maxAheadOffset = mobile ? 2 : 6;
      for (let offset = 2; offset <= maxAheadOffset; offset++) {
        const upcoming = queue[idx + offset];
        if (!upcoming?._id) break;
        void warmSingleAuthor(upcoming, mobile ? 1 : offset <= 3 ? 4 : 2);
      }

      const prevAuthor = queue[idx - 1] || null;
      if (!prevAuthor) {
        setPrevAuthorPreview(null);
      } else {
        const cachedPrev = prefetchedByAuthorRef.current[prevAuthor._id];
        if (cachedPrev && cachedPrev.length > 0) {
          setPrevAuthorPreview({
            author: prevAuthor,
            story: cachedPrev[cachedPrev.length - 1],
          });
        } else {
          setPrevAuthorPreview(null);
          void warmSingleAuthor(prevAuthor, 2).then((list) => {
            if (list.length > 0 && activeAuthorIdRef.current === currentAuthorId) {
              setPrevAuthorPreview({
                author: prevAuthor,
                story: list[list.length - 1],
              });
            }
          });
        }
      }

      // On desktop, also warm author at -2 so both left side preview cards display their first story thumbnail
      if (!mobile) {
        const prevAuthor2 = queue[idx - 2];
        if (prevAuthor2?._id) {
          void warmSingleAuthor(prevAuthor2, 1);
        }
      }
    },
    [warmSingleAuthor]
  );

  const applyAuthorStories = useCallback(
    (
      author: StoryAuthorType,
      transformed: StoryModalItem[],
      startIndex: number,
      queue: StoryAuthorType[]
    ) => {
      setModalAuthor(author);
      setModalStories(transformed);
      setModalError(null);
      setModalDurations(
        transformed.map((s) =>
          s.mediaType === "video" && !s.audioUrl
            ? s.videoDuration || 0
            : s.audioDuration || 7
        )
      );
      setModalInitialIndex(
        Math.max(0, Math.min(startIndex, transformed.length - 1))
      );
      setShowModal(true);
      setIsSwitchingAuthor(false);
      setIsLoading(false);
      // Warm remaining slides of the current author (capped on mobile/iOS to protect active video bandwidth)
      prefetchStoryItems(
        transformed,
        Math.max(0, startIndex + 1),
        isMobileVideoEnvironment() ? 3 : 8
      );
      prefetchAdjacentAuthor(queue, author._id);
    },
    [prefetchAdjacentAuthor]
  );

  const openStory = useCallback(
    async (
      author: StoryAuthorType,
      initialIndex: number = 0,
      explicitQueue?: StoryAuthorType[]
    ) => {
      if (!author?._id) return;
      const reqToken = ++openRequestTokenRef.current;
      authorSwitchTokenRef.current += 1;
      pendingOpenArgsRef.current = { author, initialIndex, explicitQueue };
      primeSharedAudioOnGesture();

      // Synchronously start first video inside the user's tap gesture when already cached or present in Home stories
      const existingCached = prefetchedByAuthorRef.current[author._id];
      const homeGroup = homeStoryGroups.find((g) => g.author._id === author._id);
      const homeTransformed =
        !existingCached?.length && homeGroup?.stories?.length
          ? transformRawStories(homeGroup.stories)
          : null;
      const immediateList =
        existingCached && existingCached.length > 0
          ? existingCached
          : homeTransformed;
      const safeIdx = immediateList?.length
        ? Math.max(0, Math.min(initialIndex, immediateList.length - 1))
        : 0;
      const firstSlide = immediateList?.[safeIdx];
      if (firstSlide?.mediaType === "video" && firstSlide.mediaUrl && !isActiveCallMediaLocked()) {
        const shouldMuteFirst = firstSlide.audioUrl
          ? firstSlide.muteOriginalAudio !== false
          : false;
        const canonicalFirstUrl = getCompatibleVideoUrl(firstSlide.mediaUrl);
        prepareStoryVideoOnGesture(
          canonicalFirstUrl,
          shouldMuteFirst,
          getPlayableVideoUrl(canonicalFirstUrl)
        );
      } else {
        primeStoryVideoOnGesture();
      }

      // When an explicit multi-author queue is passed (e.g., Home story tray),
      // traverse that queue. When opened from a single-user entry point
      // (profile, post avatar, messenger), restrict playback to that author only.
      const resolvedQueue =
        explicitQueue && explicitQueue.length > 0 ? explicitQueue : [author];
      isHomeQueueRef.current = Boolean(explicitQueue && explicitQueue.length > 1);
      const finalQueue = resolvedQueue.some((a) => a._id === author._id)
        ? resolvedQueue
        : [author, ...resolvedQueue];

      setAuthorQueue(finalQueue);
      setModalAuthor(author);
      setModalInitialIndex(initialIndex);
      setModalError(null);
      activeAuthorIdRef.current = author._id;

      // Instant 0ms open if already prefetched or available from homeStoryGroups, with silent background revalidation when stale
      const fetchedAt = prefetchedAtRef.current[author._id] || 0;
      const isFresh =
        Boolean(existingCached?.length) &&
        Date.now() - fetchedAt <= STORY_PREFETCH_TTL_MS;
      if (immediateList && immediateList.length > 0) {
        applyAuthorStories(author, immediateList, initialIndex, finalQueue);
        if (!isFresh) {
          void loadAuthorStories(author, { forceFresh: true }).then((fresh) => {
            if (
              reqToken === openRequestTokenRef.current &&
              fresh.length > 0 &&
              activeAuthorIdRef.current === author._id
            ) {
              setModalStories((prev) => {
                // Keep reference stable if slide IDs/URLs are identical so active video never restarts
                const sameSlides =
                  prev.length === fresh.length &&
                  prev.every(
                    (p, i) =>
                      p._id === fresh[i]._id &&
                      p.mediaUrl === fresh[i].mediaUrl &&
                      p.audioUrl === fresh[i].audioUrl
                  );
                return sameSlides ? prev : fresh;
              });
            }
          });
        }
        return;
      }

      // Immediately open the full-screen modal portal with loading state in the SAME tap turn
      // so mobile never appears unresponsive while /api/story/getStoryId/:id is in flight.
      setModalStories([]);
      setModalDurations([]);
      setIsSwitchingAuthor(false);
      setShowModal(true);
      setIsLoading(true);
      try {
        const transformed = await loadAuthorStories(author, { forceFresh: true });
        if (reqToken !== openRequestTokenRef.current) return;
        if (transformed.length > 0) {
          applyAuthorStories(author, transformed, initialIndex, finalQueue);
        } else {
          setModalError("Không thể tải tin này. Vui lòng thử lại.");
        }
      } catch {
        if (reqToken !== openRequestTokenRef.current) return;
        setModalError("Kết nối chậm hoặc lỗi khi tải tin. Vui lòng thử lại.");
      } finally {
        if (reqToken === openRequestTokenRef.current) {
          setIsLoading(false);
        }
      }
    },
    [
      homeStoryGroups,
      loadAuthorStories,
      applyAuthorStories,
      primeSharedAudioOnGesture,
    ]
  );

  const silenceSharedAudio = useCallback(() => {
    const audio = sharedAudioRef.current;
    if (!audio) return;
    try {
      audio.pause();
      audio.muted = true;
      audio.removeAttribute("data-story-src");
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek before ready
      }
    } catch {
      // Ignore cleanup errors
    }
  }, []);

  const handleCloseModal = useCallback(() => {
    pauseAllStoryVideos();
    silenceSharedAudio();
    openRequestTokenRef.current += 1;
    authorSwitchTokenRef.current += 1;
    pendingOpenArgsRef.current = null;
    setIsSwitchingAuthor(false);
    activeAuthorIdRef.current = null;
    pendingSelectAuthorRef.current = null;
    isHomeQueueRef.current = false;
    setShowModal(false);
    setModalAuthor(null);
    setModalStories([]);
    setModalError(null);
    setModalDurations([]);
    setModalInitialIndex(0);
    setPrevAuthorPreview(null);
    setNextAuthorPreview(null);
    setIsLoading(false);
  }, [silenceSharedAudio]);

  const carouselAuthors = React.useMemo<StoryAuthorCarouselItem[]>(() => {
    void prefetchVersion;
    if (!authorQueue.length) return [];
    const groupByAuthor = new Map(
      homeStoryGroups.map((g) => [g.author._id, g])
    );
    return authorQueue.map((a) => {
      const firstPrefetched = prefetchedByAuthorRef.current[a._id]?.[0];
      const group = groupByAuthor.get(a._id);
      const firstRaw = group?.stories?.[0];
      const mediaType: "image" | "video" = firstPrefetched?.mediaType
        ? firstPrefetched.mediaType
        : firstRaw?.mediaType?.includes("video")
        ? "video"
        : "image";
      const rawMedia = firstPrefetched?.mediaUrl || firstRaw?.media || "";
      const rawPoster = firstPrefetched?.posterUrl || firstRaw?.posterUrl || null;
      const coverUrl =
        mediaType === "video"
          ? getVideoPosterUrl(rawMedia, rawPoster) || a.profilePicture || ""
          : rawMedia || a.profilePicture || "";
      return {
        author: a,
        coverUrl,
        mediaType,
        createdAt: firstPrefetched?.createdAt || firstRaw?.createdAt,
        expiresAt: firstPrefetched?.expiresAt || firstRaw?.expiresAt,
        allViewed: isAuthorViewed(a._id, group?.allViewed),
      };
    });
  }, [authorQueue, homeStoryGroups, isAuthorViewed, prefetchVersion]);

  const getImmediateAuthorStories = useCallback(
    (author: StoryAuthorType): StoryModalItem[] => {
      const cached = prefetchedByAuthorRef.current[author._id];
      const fetchedAt = prefetchedAtRef.current[author._id] || 0;
      if (cached?.length && Date.now() - fetchedAt <= STORY_PREFETCH_TTL_MS) {
        return cached;
      }
      const group = homeStoryGroups.find((item) => item.author._id === author._id);
      return group?.stories?.length ? transformRawStories(group.stories) : [];
    },
    [homeStoryGroups]
  );

  const applyImmediateAuthor = useCallback(
    (candidate: StoryAuthorType, start: 0 | "last", queue: StoryAuthorType[]) => {
      const immediate = getImmediateAuthorStories(candidate);
      if (!immediate.length) return false;
      const startIndex = start === "last" ? immediate.length - 1 : 0;
      // The mounted host claims the prepared video with the viewer's mute and call state.
      applyAuthorStories(candidate, immediate, startIndex, queue);
      if (immediate !== prefetchedByAuthorRef.current[candidate._id]) {
        void warmSingleAuthor(candidate, 1);
      }
      return true;
    },
    [applyAuthorStories, getImmediateAuthorStories, warmSingleAuthor]
  );

  const handleSelectAuthor = useCallback(
    async (targetAuthorId: string) => {
      if (!targetAuthorId || targetAuthorId === modalAuthor?._id) return;
      const token = ++authorSwitchTokenRef.current;
      primeSharedAudioOnGesture();
      pauseAllStoryVideos();
      primeStoryVideoOnGesture();
      silenceSharedAudio();
      const candidate = authorQueue.find((a) => a._id === targetAuthorId);
      if (!candidate) return;
      pendingSelectAuthorRef.current = targetAuthorId;
      if (applyImmediateAuthor(candidate, 0, authorQueue)) {
        pendingSelectAuthorRef.current = null;
        return;
      }
      setIsSwitchingAuthor(true);
      const transformed = await loadAuthorStories(candidate);
      if (token !== authorSwitchTokenRef.current) return;
      if (pendingSelectAuthorRef.current !== targetAuthorId) return;
      pendingSelectAuthorRef.current = null;
      if (transformed.length > 0) {
        applyAuthorStories(candidate, transformed, 0, authorQueue);
      } else {
        setIsSwitchingAuthor(false);
      }
    },
    [
      modalAuthor?._id,
      authorQueue,
      primeSharedAudioOnGesture,
      silenceSharedAudio,
      loadAuthorStories,
      applyAuthorStories,
      applyImmediateAuthor,
    ]
  );

  const currentAuthorIndex = modalAuthor
    ? authorQueue.findIndex((a) => a._id === modalAuthor._id)
    : -1;
  const hasPrevAuthor = currentAuthorIndex > 0;
  const hasNextAuthor =
    currentAuthorIndex !== -1 && currentAuthorIndex < authorQueue.length - 1;

  // When advancing near the end of the home Story queue inside the modal, fetch the next 10 authors.
  useEffect(() => {
    if (!showModal || !isHomeQueueRef.current || !homeStoryHasMore || homeStoryLoadingMore) {
      return;
    }
    if (currentAuthorIndex >= 0 && currentAuthorIndex >= authorQueue.length - 4) {
      void dispatch(
        fetchStoryHome({
          page: homeStoryPage + 1,
          limit: 10,
          seed: homeStorySeed ?? undefined,
          append: true,
        })
      );
    }
  }, [
    showModal,
    currentAuthorIndex,
    authorQueue.length,
    homeStoryHasMore,
    homeStoryLoadingMore,
    homeStoryPage,
    homeStorySeed,
    dispatch,
  ]);

  // Keep the open modal's author queue synchronized when new home story pages arrive.
  useEffect(() => {
    if (!showModal || !isHomeQueueRef.current || homeStoryGroups.length === 0) return;
    setAuthorQueue((prev) => {
      const seen = new Set(prev.map((a) => a._id));
      const additions: StoryAuthorType[] = [];
      for (const group of homeStoryGroups) {
        if (group?.author?._id && !seen.has(group.author._id)) {
          seen.add(group.author._id);
          additions.push(group.author);
        }
      }
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, [showModal, homeStoryGroups]);

  const handleNextAuthor = useCallback(async () => {
    silenceSharedAudio();
    if (!modalAuthor || authorQueue.length === 0) {
      pauseAllStoryVideos();
      handleCloseModal();
      return;
    }
    const token = ++authorSwitchTokenRef.current;
    const idx = authorQueue.findIndex((a) => a._id === modalAuthor._id);
    for (let nextIdx = idx + 1; nextIdx < authorQueue.length; nextIdx++) {
      const candidate = authorQueue[nextIdx];
      if (applyImmediateAuthor(candidate, 0, authorQueue)) {
        return;
      }
      setIsSwitchingAuthor(true);
      const transformed = await loadAuthorStories(candidate);
      if (token !== authorSwitchTokenRef.current) return;
      if (transformed.length > 0) {
        applyAuthorStories(candidate, transformed, 0, authorQueue);
        return;
      }
      setIsSwitchingAuthor(false);
    }
    if (token !== authorSwitchTokenRef.current) return;
    pauseAllStoryVideos();
    handleCloseModal();
  }, [modalAuthor, authorQueue, loadAuthorStories, applyAuthorStories, handleCloseModal, silenceSharedAudio, applyImmediateAuthor]);

  const handlePrevAuthor = useCallback(async () => {
    silenceSharedAudio();
    if (!modalAuthor || authorQueue.length === 0) return;
    const token = ++authorSwitchTokenRef.current;
    const idx = authorQueue.findIndex((a) => a._id === modalAuthor._id);
    for (let prevIdx = idx - 1; prevIdx >= 0; prevIdx--) {
      const candidate = authorQueue[prevIdx];
      if (applyImmediateAuthor(candidate, "last", authorQueue)) {
        return;
      }
      setIsSwitchingAuthor(true);
      const transformed = await loadAuthorStories(candidate);
      if (token !== authorSwitchTokenRef.current) return;
      if (transformed.length > 0) {
        applyAuthorStories(
          candidate,
          transformed,
          transformed.length - 1,
          authorQueue
        );
        return;
      }
      setIsSwitchingAuthor(false);
    }
  }, [modalAuthor, authorQueue, loadAuthorStories, applyAuthorStories, silenceSharedAudio, applyImmediateAuthor]);

  const viewedStatusVersion = Object.keys(viewedAuthorIds).length;
  const showPendingShell = Boolean(showModal && modalAuthor && modalStories.length === 0);
  useBodyScrollLock(showPendingShell);

  const handleRetryOpen = useCallback(() => {
    const args = pendingOpenArgsRef.current;
    if (!args) return;
    void openStory(args.author, args.initialIndex, args.explicitQueue);
  }, [openStory]);

  return (
    <StoryContext.Provider
      value={{
        openStory,
        prefetchStoryAuthors,
        isLoading,
        isAuthorViewed,
        viewedStatusVersion,
      }}
    >
      {children}
      <audio
        ref={sharedAudioRef}
        preload="auto"
        playsInline
        className="hidden"
      />
      {showPendingShell &&
        modalAuthor &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-story-modal-root="true"
            data-story-pending-shell="true"
            role="dialog"
            aria-modal="true"
            aria-label={`Tin của ${modalAuthor.username}`}
            className="fixed inset-0 z-[1300] flex flex-col bg-[#000] text-white"
            style={{ touchAction: "manipulation", isolation: "isolate" }}
          >
            <div className="flex items-center justify-between px-3 pt-[max(12px,env(safe-area-inset-top))] pb-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-[34px] h-[34px] rounded-full overflow-hidden bg-[#25292e] shrink-0 flex items-center justify-center">
                  {modalAuthor.profilePicture ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={modalAuthor.profilePicture}
                      alt={modalAuthor.username}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[13px] font-semibold text-white/85">
                      {(modalAuthor.username || "?").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <span className="text-[14px] font-semibold tracking-[-0.01em] truncate">
                  {modalAuthor.username}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Đóng tin"
                className="w-10 h-10 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-95 transition"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center px-6 text-center gap-4">
              {modalError ? (
                <>
                  <p className="text-[15px] text-white/85 max-w-[280px] leading-snug">
                    {modalError}
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleRetryOpen}
                      className="px-5 py-2.5 rounded-lg bg-[#4a5df9] text-white text-[14px] font-semibold active:scale-95 transition"
                    >
                      Thử lại
                    </button>
                    <button
                      type="button"
                      onClick={handleCloseModal}
                      className="px-5 py-2.5 rounded-lg bg-white/12 text-white text-[14px] font-semibold active:scale-95 transition"
                    >
                      Đóng
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div
                    aria-hidden="true"
                    className="w-9 h-9 rounded-full border-2 border-white/20 border-t-white animate-spin"
                  />
                  <span className="text-[13px] text-white/65">
                    Đang tải tin...
                  </span>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
      {showModal && modalStories.length > 0 && modalAuthor && (
        <StoryModal
          open={showModal}
          onClose={handleCloseModal}
          stories={modalStories}
          author={modalAuthor}
          initialIndex={modalInitialIndex}
          durations={modalDurations}
          hasPrevAuthor={hasPrevAuthor}
          hasNextAuthor={hasNextAuthor}
          prevAuthorPreview={prevAuthorPreview}
          nextAuthorPreview={nextAuthorPreview}
          carouselAuthors={carouselAuthors}
          onPrevAuthor={handlePrevAuthor}
          onNextAuthor={handleNextAuthor}
          onSelectAuthor={handleSelectAuthor}
          isSwitchingAuthor={isSwitchingAuthor}
          externalAudioRef={sharedAudioRef}
        />
      )}
    </StoryContext.Provider>
  );
};
