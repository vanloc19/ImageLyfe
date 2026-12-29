import React, { useEffect, useCallback, useState, useRef } from "react";
import { Swiper, SwiperSlide } from "swiper/react";
import { FreeMode } from "swiper/modules";
import type SwiperCore from "swiper";
import IgSlideArrow from "@/components/common/IgSlideArrow";
import styles from "./StoryBar.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStoryHome } from "@/store/story";
import { useStory } from "@/contexts/StoryContext";
import "swiper/css";
import "swiper/css/free-mode";
import StoryAvatar from "./StoryAvatar";
import AddStoryItem from "./AddStoryItem";
import SeketonStory from "./StoryBarSkeleton";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { isMobileVideoEnvironment } from "@/utils/iosVideoPool";
import { getAccessToken, subscribeAuthSession } from "@/utils/authSession";
import { getSessionFeedSeed, resetSessionFeedSeed } from "@/utils/fastCache";
import CreateStoryModal from "./CreateStoryModal";

interface StoryAuthor {
  _id: string;
  username: string;
  profilePicture?: string;
  checkMark?: boolean;
}

export default function StoryUserHome() {
  const dispatch = useAppDispatch();
  const { openStory, prefetchStoryAuthors } = useStory();
  const { stories, loading, loadingMore, hasMore, page, seed, error } =
    useAppSelector((state) => state.story);
  const [showCreateStory, setShowCreateStory] = useState(false);
  const [canSlidePrev, setCanSlidePrev] = useState(false);
  const [canSlideNext, setCanSlideNext] = useState(false);
  const swiperRef = useRef<SwiperCore | null>(null);
  const loadingMoreRef = useRef(false);
  loadingMoreRef.current = loadingMore;

  const showSkeleton = useDelayedLoading(
    loading && stories.length === 0,
    180
  );

  const hasRequestedInitialRef = useRef(false);
  useEffect(() => {
    if (stories.length > 0) return;
    const trigger = () => {
      if (hasRequestedInitialRef.current || !getAccessToken()) return;
      hasRequestedInitialRef.current = true;
      dispatch(
        fetchStoryHome({
          page: 1,
          limit: 10,
          seed: getSessionFeedSeed("story"),
        })
      );
    };
    trigger();
    const unsubscribe = subscribeAuthSession(trigger);
    return () => {
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadNextStoryPage = useCallback(() => {
    if (!hasMore || loading || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    dispatch(
      fetchStoryHome({
        page: page + 1,
        limit: 10,
        seed: seed ?? undefined,
        append: true,
      })
    );
  }, [dispatch, hasMore, loading, page, seed]);

  const syncNavArrows = useCallback(
    (swiper?: SwiperCore | null) => {
      const inst = swiper || swiperRef.current;
      if (!inst) return;
      setCanSlidePrev(!inst.isBeginning);
      setCanSlideNext(!inst.isEnd || hasMore);
      if (hasMore && !loading && !loadingMoreRef.current) {
        const nearEnd = inst.isEnd || inst.activeIndex >= Math.max(0, stories.length - 5);
        if (nearEnd && stories.length > 0) {
          loadNextStoryPage();
        }
      }
    },
    [hasMore, loading, stories.length, loadNextStoryPage]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (swiperRef.current) {
        swiperRef.current.update();
        syncNavArrows(swiperRef.current);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [stories.length, hasMore, syncNavArrows]);

  // Proactively warm upcoming story authors (capped on mobile/iOS to preserve Home active video bandwidth)
  useEffect(() => {
    if (stories.length === 0) return;
    const mobile = isMobileVideoEnvironment();
    const timer = window.setTimeout(() => {
      prefetchStoryAuthors(
        stories.map((g) => g.author),
        mobile ? 2 : 5
      );
    }, mobile ? 750 : 350);
    return () => window.clearTimeout(timer);
  }, [stories, prefetchStoryAuthors]);

  const handleSlideBy = (delta: number) => {
    const inst = swiperRef.current;
    if (!inst) return;
    if (delta > 0 && hasMore && inst.activeIndex >= Math.max(0, stories.length - 6)) {
      loadNextStoryPage();
    }
    const nextIdx = Math.max(
      0,
      Math.min(inst.slides.length - 1, inst.activeIndex + delta)
    );
    inst.slideTo(nextIdx, 360);
  };

  const handleStoryClick = useCallback(
    async (author: StoryAuthor, initialIndex: number = 0) => {
      const authorQueue = stories.map((g) => g.author);
      await openStory(author, initialIndex, authorQueue);
    },
    [openStory, stories]
  );

  if (
    showSkeleton ||
    (stories.length === 0 &&
      !error &&
      (loading || !hasRequestedInitialRef.current || !getAccessToken()))
  ) {
    return <SeketonStory />;
  }

  if (error && stories.length === 0) {
    return (
      <div className={`w-full ${styles.container}`}>
        <div className="px-4 py-3 text-center text-red-500">{error}</div>
      </div>
    );
  }

  return (
    <div
      className={`w-full ${styles.container}`}
      data-story-bar="true"
      data-no-tab-swipe="true"
    >
      <div className={styles.railWrap}>
        {canSlidePrev && (
          <IgSlideArrow
            direction="prev"
            onClick={() => handleSlideBy(-4)}
            ariaLabel="Xem tin phía trước"
            className={`${styles.railNavBtn} ${styles.railPrev}`}
          />
        )}

        {canSlideNext && (
          <IgSlideArrow
            direction="next"
            onClick={() => handleSlideBy(4)}
            ariaLabel="Xem thêm tin"
            className={`${styles.railNavBtn} ${styles.railNext}`}
          />
        )}

        <Swiper
          modules={[FreeMode]}
          slidesPerView="auto"
          spaceBetween={12}
          breakpoints={{ 769: { spaceBetween: 16 } }}
          freeMode={true}
          threshold={8}
          touchStartPreventDefault={false}
          preventClicks={true}
          preventClicksPropagation={true}
          onSwiper={(sw) => {
            swiperRef.current = sw;
            syncNavArrows(sw);
          }}
          onSlideChange={(sw) => syncNavArrows(sw)}
          onProgress={(sw) => syncNavArrows(sw)}
          onResize={(sw) => syncNavArrows(sw)}
          className="!overflow-hidden"
        >
          <SwiperSlide key="add-story" className="!w-auto">
            <AddStoryItem onClick={() => setShowCreateStory(true)} />
          </SwiperSlide>

          {stories.map((grouped, idx) => (
            <SwiperSlide key={grouped.author._id} className="!w-auto">
              <StoryAvatar
                author={grouped.author}
                hasStories={grouped.stories.length > 0}
                hasViewed={Boolean(grouped.allViewed)}
                size="medium"
                showUsername={true}
                priority={idx < 8}
                onPrefetch={() => prefetchStoryAuthors([grouped.author], 1)}
                onClick={() => handleStoryClick(grouped.author, 0)}
              />
            </SwiperSlide>
          ))}
        </Swiper>
      </div>

      <CreateStoryModal
        open={showCreateStory}
        onClose={() => setShowCreateStory(false)}
        onCreated={() => {
          dispatch(
            fetchStoryHome({
              page: 1,
              limit: 10,
              seed: resetSessionFeedSeed("story"),
              forceFresh: true,
            })
          );
        }}
      />
    </div>
  );
}
