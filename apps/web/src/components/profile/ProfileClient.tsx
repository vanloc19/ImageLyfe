"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { GetUserResponse, User } from "@/types/User";
import Profile from "./ProfileView";
import { ProfileSkeleton } from "@/components/skeleton/FeedSkeleton";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { USER_UPDATED_EVENT } from "@/contexts/UserContext";
import { useUser } from "@/hooks/useUser";
import {
  fetchAndCacheHighlights,
  fetchAndCacheProfile,
  fetchAndCacheProfilePosts,
  getProfileHighlightsCacheKey,
  getProfilePostsCacheKey,
  PROFILE_HIGHLIGHTS_TTL_MS,
  PROFILE_POSTS_TTL_MS,
  readProfileFromCache,
  writeProfileToCache,
} from "@/utils/profilePrefetch";
import { readSWR } from "@/utils/fastCache";

function matchCurrentUser(
  currentUser: GetUserResponse["user"] | null,
  rawId: string
): GetUserResponse["user"] | null {
  if (!currentUser || !rawId) return null;
  const norm = rawId.trim().toLowerCase();
  const candidates = [currentUser.username, currentUser._id, currentUser.id]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());
  return candidates.includes(norm) ? currentUser : null;
}

export default function ProfileClient() {
  const params = useParams();
  const router = useRouter();
  const { user: currentUser } = useUser();
  const rawId = params?.id ? decodeURIComponent(String(params.id)) : "";
  const initialCached = rawId
    ? readProfileFromCache(rawId)?.data || matchCurrentUser(currentUser, rawId)
    : null;

  const [user, setUser] = useState<GetUserResponse["user"] | null>(
    initialCached
  );
  const [loading, setLoading] = useState<boolean>(!initialCached);
  const [error, setError] = useState<string | null>(null);
  const showSkeleton = useDelayedLoading(loading && !user, 160);

  // Keep SWR profile cache fresh whenever current user updates avatar/profile without reload
  useEffect(() => {
    const onUserUpdated = (evt: Event) => {
      const updated = (evt as CustomEvent<User>).detail;
      if (!updated) return;
      const existing =
        (updated.username && readProfileFromCache(updated.username)?.data) ||
        (updated._id && readProfileFromCache(updated._id)?.data) ||
        null;
      const merged = existing ? { ...existing, ...updated } : updated;
      writeProfileToCache(merged, rawId);

      const keys = [updated.username, updated._id, updated.id].filter(Boolean);
      if (keys.includes(rawId)) {
        setUser((prev) => (prev ? { ...prev, ...updated } : merged));
      }
    };
    window.addEventListener(USER_UPDATED_EVENT, onUserUpdated);
    return () => window.removeEventListener(USER_UPDATED_EVENT, onUserUpdated);
  }, [rawId]);

  useEffect(() => {
    if (!rawId) return;
    let cancelled = false;

    const cacheHit = readProfileFromCache(rawId);
    const instantUser = cacheHit?.data || matchCurrentUser(currentUser, rawId);
    if (instantUser) {
      setUser(instantUser);
      setLoading(false);
    } else {
      setUser(null);
      setLoading(true);
    }

    // Cache-First (Facebook-style): skip redundant API fetches when RAM cache is still fresh
    const postsHit = readSWR(getProfilePostsCacheKey(rawId), PROFILE_POSTS_TTL_MS);
    if (!postsHit?.isFresh) {
      const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
      void fetchAndCacheProfilePosts(
        isObjectId ? { userId: rawId } : { username: rawId }
      ).catch(() => {});
    }

    const highlightsHit = readSWR(
      getProfileHighlightsCacheKey(rawId),
      PROFILE_HIGHLIGHTS_TTL_MS
    );
    if (!highlightsHit?.isFresh) {
      void fetchAndCacheHighlights(rawId).catch(() => {});
    }

    if (cacheHit?.isFresh) {
      return;
    }

    const fetchUser = async () => {
      try {
        const fetched = await fetchAndCacheProfile(rawId);
        if (cancelled) return;
        if (fetched) {
          setUser(fetched);
          setError(null);
        }
      } catch {
        if (cancelled) return;
        if (!readProfileFromCache(rawId)?.data) {
          setError("Không thể tải thông tin người dùng");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchUser();
    return () => {
      cancelled = true;
    };
  }, [rawId, currentUser]);

  return (
    <div className="min-h-[100dvh] w-full bg-[var(--ig-primary-background)]">
      {loading && !user ? (
        showSkeleton ? (
          <ProfileSkeleton />
        ) : null
      ) : error && !user ? (
        <div className="flex flex-col justify-center items-center min-h-[100dvh]">
          <h1 className="text-ig-display font-bold text-[#ed4956]">Lỗi</h1>
          <p className="text-[var(--ig-secondary-text)]">{error}</p>
          <button
            type="button"
            onClick={() => router.push("/explore")}
            className="mt-4 px-4 py-2 bg-[#4a5df9] text-white rounded-lg hover:bg-[#4150f7]"
          >
            Khám phá bài viết
          </button>
        </div>
      ) : !user ? (
        <div className="flex flex-col justify-center items-center min-h-[100dvh]">
          <h1 className="text-ig-display font-bold text-[var(--ig-primary-text)]">Không tìm thấy người dùng</h1>
          <button
            type="button"
            onClick={() => router.push("/explore")}
            className="mt-4 px-4 py-2 bg-[#4a5df9] text-white rounded-lg hover:bg-[#4150f7]"
          >
            Khám phá bài viết
          </button>
        </div>
      ) : (
        <Profile user={user} />
      )}
    </div>
  );
}
