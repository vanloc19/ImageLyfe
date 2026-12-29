"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import styles from "./AddStorySection.module.scss";
import IsProfile from "@/components/profile/ProfileOwnerOnly";
import { useUser } from "@/hooks/useUser";
import {
  deleteHighlight,
  type Highlight,
} from "@/services/HighlightService";
import { readSWR } from "@/utils/fastCache";
import { getSessionUserId, getSessionUsername } from "@/utils/authSession";
import {
  fetchAndCacheHighlights,
  getProfileHighlightsCacheKey,
  PROFILE_HIGHLIGHTS_TTL_MS,
} from "@/utils/profilePrefetch";
import HighlightViewerModal from "./HighlightViewerModal";
import HighlightEditorModal from "./HighlightEditorModal";
import ActionOverlay, { SUCCESS_HOLD_MS } from '@/components/common/ActionOverlay';
import { getOptimizedImageUrl } from '@/utils/mediaUrl';

interface AddStoryProps {
  profileId: string;
  username?: string;
}

export default function AddStory({ profileId, username }: AddStoryProps) {
  const { user } = useUser();
  const initialKey = username || profileId;
  const initialHighlights = initialKey
    ? readSWR<Highlight[]>(
        getProfileHighlightsCacheKey(initialKey),
        PROFILE_HIGHLIGHTS_TTL_MS
      )?.data
    : undefined;
  const [highlights, setHighlights] = useState<Highlight[]>(
    initialHighlights || []
  );
  const [loading, setLoading] = useState(!initialHighlights);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [deletion, setDeletion] = useState<'uploading' | 'success' | 'error'>();
  useEffect(() => {
    if (deletion !== 'success') return;
    const timer = window.setTimeout(() => setDeletion(undefined), SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [deletion]);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const stripRef = useRef<HTMLElement | null>(null);

  const updateScrollArrows = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    setCanScrollPrev(el.scrollLeft > 4);
    setCanScrollNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollArrows();
    window.addEventListener("resize", updateScrollArrows);
    return () => window.removeEventListener("resize", updateScrollArrows);
  }, [highlights.length, updateScrollArrows]);

  const storedId = getSessionUserId();
  const storedUsername = getSessionUsername();
  const isMyProfile = Boolean(
    (profileId && profileId === (user?.id || user?._id || storedId)) ||
      (username && username === (user?.username || storedUsername)) ||
      profileId === (user?.username || storedUsername)
  );

  useEffect(() => {
    let cancelled = false;
    const key = username || profileId;
    if (!key) {
      setHighlights([]);
      setLoading(false);
      return;
    }
    const cached = readSWR<Highlight[]>(
      getProfileHighlightsCacheKey(key),
      PROFILE_HIGHLIGHTS_TTL_MS
    );
    if (cached && Array.isArray(cached.data)) {
      setHighlights(cached.data);
      setLoading(false);
      if (cached.isFresh) return;
    } else {
      setLoading(true);
    }
    void fetchAndCacheHighlights(key)
      .then((list) => {
        if (!cancelled) setHighlights(list);
      })
      .catch(() => {
        if (!cancelled && !cached) setHighlights([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, username]);

  if (!isMyProfile && !loading && highlights.length === 0) {
    return null;
  }

  return (
    <>
      {deletion && createPortal(<ActionOverlay status={deletion}
        label={deletion === 'error' ? 'Không thể xóa tin nổi bật' : deletion === 'success' ? 'Đã xóa tin nổi bật' : 'Đang xóa tin nổi bật'}
        uploadingText="Đang xóa tin nổi bật..." successText="Tin nổi bật đã được xóa."
        errorMessage="Không thể xóa tin nổi bật. Vui lòng thử lại." onClose={() => setDeletion(undefined)} />, document.body)}
      <div className={styles.stripWrapper}>
        {canScrollPrev && (
          <button
            type="button"
            className={`${styles.scrollArrow} ${styles.scrollPrev}`}
            aria-label="Cuộn tin nổi bật sang trái"
            onClick={() => {
              stripRef.current?.scrollBy({ left: -340, behavior: "smooth" });
            }}
          >
            <ChevronLeft size={18} strokeWidth={2.4} />
          </button>
        )}

        <section
          ref={stripRef}
          className={styles.container}
          aria-label="Tin nổi bật"
          onScroll={updateScrollArrows}
        >
          <IsProfile profileId={profileId}>
            <button
              type="button"
              className={styles.addBtn}
              onClick={() => setShowEditor(true)}
              aria-label="Thêm tin nổi bật mới"
            >
              <div className={styles.storyRing}>
                <div className={styles.storyInner}>
                  <Plus className={styles.plusIcon} />
                </div>
              </div>
              <span className={styles.label}>Mới</span>
            </button>
          </IsProfile>

          {highlights.map((hl, idx) => (
            <button
              key={hl._id}
              type="button"
              className={styles.addBtn}
              onClick={() => setViewerIndex(idx)}
              aria-label={`Xem tin nổi bật ${hl.title}`}
            >
              <div className={`${styles.storyRing} ${styles.highlightRingActive}`}>
                <div className={styles.storyInner}>
                  {hl.coverUrl ? (
                    <Image
                      src={getOptimizedImageUrl(hl.coverUrl, 176, 'thumb')}
                      alt={hl.title}
                      width={88}
                      height={88}
                      unoptimized={
                        hl.coverUrl.startsWith("data:") ||
                        hl.coverUrl.startsWith("blob:")
                      }
                      className={styles.highlightThumb}
                    />
                  ) : (
                    <span className="text-ig-body font-semibold text-[var(--ig-primary-text)]">
                      {hl.title.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
              <span className={styles.label}>{hl.title}</span>
            </button>
          ))}
        </section>

        {canScrollNext && (
          <button
            type="button"
            className={`${styles.scrollArrow} ${styles.scrollNext}`}
            aria-label="Cuộn tin nổi bật sang phải"
            onClick={() => {
              stripRef.current?.scrollBy({ left: 340, behavior: "smooth" });
            }}
          >
            <ChevronRight size={18} strokeWidth={2.4} />
          </button>
        )}
      </div>

      {typeof window !== "undefined" &&
        viewerIndex !== null &&
        highlights[viewerIndex] &&
        createPortal(
          <HighlightViewerModal
            highlights={highlights}
            initialAlbumIndex={viewerIndex}
            isOwner={isMyProfile}
            ownerUsername={username || profileId}
            ownerId={profileId}
            onClose={() => setViewerIndex(null)}
            onDeleteHighlight={async (id) => {
              setDeletion('uploading');
              try {
                await deleteHighlight(id);
                setHighlights(prev => prev.filter(item => item._id !== id));
                setDeletion('success');
              } catch (error) {
                setDeletion('error');
                throw error;
              }
            }}
          />,
          document.body
        )}

      {typeof window !== "undefined" &&
        showEditor &&
        createPortal(
          <HighlightEditorModal
            profileId={profileId}
            username={username || profileId}
            onClose={() => setShowEditor(false)}
            onCreated={(created) => {
              setHighlights((prev) => [created, ...prev]);
            }}
          />,
          document.body
        )}
    </>
  );
}
