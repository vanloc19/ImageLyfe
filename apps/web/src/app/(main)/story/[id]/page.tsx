"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStoryHome, getStoryById } from "@/store/story";
import { getStoryByStoryId } from "@/services/StoryService";
import type { GroupedStory, Story } from "@/types/Story";
import StoryModal, {
  type StoryAuthorCarouselItem,
} from "@/components/story/StoryModal";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import { getVideoPosterUrl } from "@/utils/mediaUrl";
import { pauseAllStoryVideos } from "@/utils/iosVideoPool";

export default function StoryPageDetail() {
  const params = useParams();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { stories, currentUserStories } = useAppSelector(
    (state) => state.story
  );
  const urlId = params?.id as string | undefined;
  const isSingleScope = searchParams?.get("scope") === "single";

  // Manage active story ID in local state so switching authors updates StoryModal in-place
  // without Next.js route remounts (matching the smooth Home StoryContext modal experience).
  const [activeStoryId, setActiveStoryId] = useState<string | undefined>(urlId);
  const [directGroup, setDirectGroup] = useState<GroupedStory | null>(null);
  const [directStoryIndex, setDirectStoryIndex] = useState(0);
  const [directNotFound, setDirectNotFound] = useState(false);
  const directLookupAttemptedRef = useRef<string | null>(null);
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (urlId) {
      setActiveStoryId(urlId);
      setDirectNotFound(false);
    }
  }, [urlId]);

  // Fetch all grouped stories once on mount when store is empty
  const hasFetchedStoriesRef = useRef(false);
  useEffect(() => {
    if ((!stories || stories.length === 0) && !hasFetchedStoriesRef.current) {
      hasFetchedStoriesRef.current = true;
      dispatch(fetchStoryHome());
    }
  }, [dispatch, stories]);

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

  // Find the group and story index by activeStoryId
  const { group: storeGroup, storyIndex: storeStoryIndex } = useMemo(() => {
    let foundGroup;
    let foundIndex = 0;
    if (activeStoryId && stories && stories.length > 0) {
      for (const g of stories) {
        const idx = g.stories.findIndex((s) => s._id === activeStoryId);
        if (idx !== -1) {
          foundGroup = g;
          foundIndex = idx;
          break;
        }
      }
    }
    return { group: foundGroup, storyIndex: foundIndex };
  }, [activeStoryId, stories]);

  // Fallback direct lookup when /story/:id is not in the first page of home stories
  // (e.g. deep link on mobile, page reload with rotated seed, or author beyond page 1).
  useEffect(() => {
    if (!activeStoryId) return;
    if (storeGroup) {
      setDirectNotFound(false);
      return;
    }
    if (
      directGroup &&
      directGroup.stories.some((s) => s._id === activeStoryId)
    ) {
      return;
    }
    if (directLookupAttemptedRef.current === activeStoryId) return;
    directLookupAttemptedRef.current = activeStoryId;
    let cancelled = false;
    setDirectNotFound(false);

    void getStoryByStoryId(activeStoryId)
      .then((res) => {
        if (cancelled) return;
        const resolvedStories = Array.isArray(res?.stories)
          ? (res.stories as Story[])
          : [];
        if (res?.author?._id && resolvedStories.length > 0) {
          setDirectGroup({
            author: res.author,
            stories: resolvedStories,
            allViewed: resolvedStories.every((s) => Boolean(s.hasViewed)),
          });
          setDirectStoryIndex(
            typeof res.initialIndex === "number" ? res.initialIndex : 0
          );
          setDirectNotFound(false);
        } else {
          setDirectNotFound(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDirectNotFound(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeStoryId, storeGroup, directGroup]);

  const group = storeGroup || directGroup || undefined;
  const storyIndex = storeGroup ? storeStoryIndex : directStoryIndex;

  // Refresh full author stories in background without blocking or remounting StoryModal
  const targetAuthorUsername = group?.author?.username;
  useEffect(() => {
    if (targetAuthorUsername) {
      dispatch(getStoryById(targetAuthorUsername));
    }
  }, [targetAuthorUsername, dispatch]);

  // Immediately render from already-loaded group.stories while getStoryById refreshes in background,
  // keeping a stable array reference when markStorySlideViewed only toggles hasViewed flags.
  const cachedModalStoriesRef = useRef<{
    key: string;
    items: Array<{
      _id: string;
      mediaUrl: string;
      mediaType: "image" | "video";
      audioUrl?: string;
      audioStart?: number;
      createdAt: string;
      audioDuration?: number;
      videoDuration?: number;
      muteOriginalAudio?: boolean;
      musicInfo?: {
        _id?: string;
        nameMusic?: string | null;
        author?: string | null;
        image?: string | null;
      } | null;
      showMusicCard?: boolean;
      captionPos?: { x: number; y: number } | null;
      caption?: string;
    }>;
  }>({ key: "", items: [] });

  const activeRawStories = useMemo(() => {
    if (
      group &&
      Array.isArray(currentUserStories) &&
      currentUserStories.length > 0
    ) {
      const first = currentUserStories[0];
      const matchesGroup =
        !("author" in first) ||
        first.author?._id === group.author._id ||
        first.author?.username === group.author.username;
      if (matchesGroup) {
        return currentUserStories;
      }
    }
    return group?.stories || [];
  }, [currentUserStories, group]);

  // Prepare stories for StoryModal with reference stability across hasViewed updates
  const modalStories = useMemo(() => {
    const cacheKey = `${group?.author?._id || ""}|${activeRawStories
      .map(
        (s) =>
          `${s._id}:${"media" in s ? s.media || "" : ""}:${
            "audio" in s ? s.audio || "" : ""
          }`
      )
      .join(",")}`;
    if (
      cachedModalStoriesRef.current.key === cacheKey &&
      cachedModalStoriesRef.current.items.length === activeRawStories.length
    ) {
      return cachedModalStoriesRef.current.items;
    }

    const mapped = activeRawStories.map((story) => {
      if ("author" in story) {
        const type: "image" | "video" = story.mediaType?.includes("video")
          ? "video"
          : "image";
        return {
          _id: story._id,
          mediaUrl: story.media || "",
          mediaType: type,
          audioUrl: story.audio || undefined,
          audioStart: Number(story.audioStart) || 0,
          createdAt: story.createdAt || new Date().toISOString(),
          audioDuration: story.audioDuration || undefined,
          videoDuration: story.videoDuration || undefined,
          muteOriginalAudio:
            story.muteOriginalAudio === undefined
              ? Boolean(story.audio)
              : Boolean(story.muteOriginalAudio),
          musicInfo: story.musicInfo || null,
          showMusicCard: story.showMusicCard !== false,
          captionPos: story.captionPos || null,
          caption: story.caption || undefined,
        };
      }
      return story as unknown as {
        _id: string;
        mediaUrl: string;
        mediaType: "image" | "video";
        audioUrl?: string;
        audioStart?: number;
        createdAt: string;
        audioDuration?: number;
        videoDuration?: number;
        muteOriginalAudio?: boolean;
        musicInfo?: {
          _id?: string;
          nameMusic?: string | null;
          author?: string | null;
          image?: string | null;
        } | null;
        showMusicCard?: boolean;
        captionPos?: { x: number; y: number } | null;
        caption?: string;
      };
    });

    cachedModalStoriesRef.current = { key: cacheKey, items: mapped };
    return mapped;
  }, [activeRawStories, group?.author?._id]);

  const currentGroupIdx = useMemo(() => {
    if (!group || !stories.length) return -1;
    return stories.findIndex((g) => g.author._id === group.author._id);
  }, [group, stories]);

  const carouselAuthors = useMemo<StoryAuthorCarouselItem[]>(() => {
    const sourceGroups = isSingleScope ? (group ? [group] : []) : stories || [];
    return sourceGroups.map((g) => {
      const first = g.stories?.[0];
      const mediaType: "image" | "video" = first?.mediaType?.includes("video")
        ? "video"
        : "image";
      const rawMedia = first?.media || "";
      const coverUrl =
        mediaType === "video"
          ? getVideoPosterUrl(rawMedia, first?.posterUrl) || g.author.profilePicture || ""
          : rawMedia || g.author.profilePicture || "";
      return {
        author: g.author,
        coverUrl,
        mediaType,
        createdAt: first?.createdAt,
        expiresAt: first?.expiresAt,
        allViewed: Boolean(g.allViewed),
      };
    });
  }, [stories, group, isSingleScope]);

  const { prevAuthorPreview, nextAuthorPreview } = useMemo(() => {
    if (isSingleScope || currentGroupIdx === -1) {
      return { prevAuthorPreview: null, nextAuthorPreview: null };
    }
    const prevG = currentGroupIdx > 0 ? stories[currentGroupIdx - 1] : null;
    const prevRaw = prevG?.stories?.[prevG.stories.length - 1];
    const nextG =
      currentGroupIdx < stories.length - 1 ? stories[currentGroupIdx + 1] : null;
    const nextRaw = nextG?.stories?.[0];

    const toPreview = (g: typeof prevG, raw: typeof prevRaw) => {
      if (!g || !raw?.media) return null;
      return {
        author: g.author,
        story: {
          _id: raw._id,
          mediaUrl: raw.media,
          posterUrl: raw.posterUrl,
          audioUrl: raw.audio,
          audioStart: raw.audioStart,
          muteOriginalAudio: raw.muteOriginalAudio,
          mediaType: (raw.mediaType?.includes("video") ? "video" : "image") as
            | "image"
            | "video",
          createdAt: raw.createdAt || new Date().toISOString(),
        },
      };
    };

    return {
      prevAuthorPreview: toPreview(prevG, prevRaw),
      nextAuthorPreview: toPreview(nextG, nextRaw),
    };
  }, [currentGroupIdx, stories, isSingleScope]);

  const switchToStoryInPlace = useCallback(
    (nextStoryId: string) => {
      pauseAllStoryVideos();
      silenceSharedAudio();
      setActiveStoryId(nextStoryId);
      if (typeof window !== "undefined") {
        window.history.replaceState(
          {},
          "",
          `/story/${encodeURIComponent(nextStoryId)}`
        );
      }
    },
    [silenceSharedAudio]
  );

  const handleSelectAuthor = useCallback(
    (targetAuthorId: string) => {
      const targetGroup = stories.find((g) => g.author._id === targetAuthorId);
      const first = targetGroup?.stories?.[0];
      if (first?._id) {
        switchToStoryInPlace(first._id);
      }
    },
    [stories, switchToStoryInPlace]
  );

  const handleNextAuthor = useCallback(() => {
    if (
      !isSingleScope &&
      currentGroupIdx !== -1 &&
      currentGroupIdx < stories.length - 1
    ) {
      const nextFirst = stories[currentGroupIdx + 1]?.stories?.[0];
      if (nextFirst?._id) {
        switchToStoryInPlace(nextFirst._id);
        return;
      }
    }
    pauseAllStoryVideos();
    silenceSharedAudio();
    router.push("/");
  }, [isSingleScope, currentGroupIdx, stories, switchToStoryInPlace, silenceSharedAudio, router]);

  const handlePrevAuthor = useCallback(() => {
    if (!isSingleScope && currentGroupIdx > 0) {
      const prevGroup = stories[currentGroupIdx - 1];
      const prevLast = prevGroup?.stories?.[prevGroup.stories.length - 1];
      if (prevLast?._id) {
        switchToStoryInPlace(prevLast._id);
      }
    }
  }, [isSingleScope, currentGroupIdx, stories, switchToStoryInPlace]);

  const handleClose = useCallback(() => {
    pauseAllStoryVideos();
    silenceSharedAudio();
    router.push("/");
  }, [silenceSharedAudio, router]);

  return (
    <>
      <audio
        ref={sharedAudioRef}
        preload="auto"
        playsInline
        className="hidden"
      />
      {!group || !modalStories.length ? (
        directNotFound ? (
          <div
            data-story-not-found="true"
            className="fixed inset-0 z-[1300] flex flex-col items-center justify-center gap-4 bg-[#0c1014] px-6 text-center text-[#f5f5f5]"
          >
            <p className="text-ig-title font-semibold">
              Story không tồn tại hoặc đã hết hạn
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg bg-white/15 px-5 py-2.5 text-ig-body font-semibold text-white hover:bg-white/25 transition-colors"
            >
              Quay về trang chủ
            </button>
          </div>
        ) : (
          <div data-story-stage-loading="true">
            <LoadingSpinner />
          </div>
        )
      ) : (
        <StoryModal
          open={true}
          onClose={handleClose}
          stories={modalStories}
          author={group.author}
          initialIndex={storyIndex}
          deltail={false}
          hasPrevAuthor={!isSingleScope && currentGroupIdx > 0}
          hasNextAuthor={
            !isSingleScope &&
            currentGroupIdx !== -1 &&
            currentGroupIdx < stories.length - 1
          }
          prevAuthorPreview={prevAuthorPreview}
          nextAuthorPreview={nextAuthorPreview}
          carouselAuthors={carouselAuthors}
          onPrevAuthor={handlePrevAuthor}
          onNextAuthor={handleNextAuthor}
          onSelectAuthor={handleSelectAuthor}
          externalAudioRef={sharedAudioRef}
        />
      )}
    </>
  );
}
