import type { StoryMusicTrack } from "@/types/Story";
import { apiFetch, getApiBaseUrl, getUploadApiBaseUrl } from "@/utils/authSession";
import { invalidateSWR } from "@/utils/fastCache";
import { withDeadline } from "@/utils/withDeadline";

const getBaseUrl = () => `${getApiBaseUrl()}/story`;

export const getStoryMusicList = async (): Promise<StoryMusicTrack[]> => {
  try {
    const response = await apiFetch(`${getBaseUrl()}/music`, {
      method: "GET",
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.music) ? data.music : [];
  } catch {
    return [];
  }
};

export const createStoryApi = async (formData: FormData) => {
  const response = await apiFetch(`${getUploadApiBaseUrl()}/story/createStory`, {
    method: "POST",
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "Không thể đăng tin, vui lòng thử lại");
  }
  invalidateSWR("stories:");
  invalidateSWR("profile:");
  return data;
};

// The viewer waits on this behind a loading screen, and callers share one in-flight
// promise per author, so a hung request would block every retry until reload.
const STORY_LOAD_DEADLINE_MS = 12_000;

export const getStoriesByUser = (userIdOrUsername: string) =>
  withDeadline(
    async (signal) => {
      const response = await apiFetch(
        `${getBaseUrl()}/getStoryId/${encodeURIComponent(userIdOrUsername)}`,
        {
          method: "GET",
          headers: { "Content-Type": "application/json" },
          signal,
        }
      );
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Không thể lấy stories của user");
      }
      const data = await response.json();
      return data.stories;
    },
    STORY_LOAD_DEADLINE_MS,
    "Tải tin quá lâu"
  );

export const getStoryByStoryId = async (storyId: string) => {
  const response = await apiFetch(
    `${getBaseUrl()}/item/${encodeURIComponent(storyId)}`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    }
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Không thể tải story");
  }
  return await response.json();
};

export const markStoryViewedApi = async (storyId: string) => {
  try {
    const response = await apiFetch(`${getBaseUrl()}/view/${storyId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
};
