// server/home.ts
import { SuggestUsersResponse } from "@/types/User";
import { dedupeRequest, invalidateSWR, readSWR, writeSWR } from "@/utils/fastCache";
import { apiFetch, getApiBaseUrl, getUploadApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => `${getApiBaseUrl()}/home`;

export const getHomePosts = async (page = 1, limit = 10, seed?: number) => {
  try {
    const seedQuery = seed ? `&seed=${encodeURIComponent(String(seed))}` : "";
    const response = await apiFetch(
      `${getBaseUrl()}/getPostHome?page=${page}&limit=${limit}${seedQuery}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "Không thể tải bài viết");
    }

    const data = await response.json();
    return data; // Trả về { posts, total, hasMore, page, limit }
  } catch (error) {
    throw error;
  }
};

export const suggestUsers = async (
  page = 1,
  limit = 5,
  options?: { forceFresh?: boolean }
): Promise<SuggestUsersResponse> => {
  const cacheKey = `suggest:${page}:${limit}`;
  if (!options?.forceFresh) {
    const cached = readSWR<SuggestUsersResponse>(cacheKey, 120_000);
    if (cached?.isFresh) {
      return cached.data;
    }
  }
  return dedupeRequest(`req:${cacheKey}`, async () => {
    const response = await apiFetch(
      `${getBaseUrl()}/suggestUsers?page=${page}&limit=${limit}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      }
    );

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "Không thể lấy danh sách gợi ý");
    }

    const data = (await response.json()) as SuggestUsersResponse;
    writeSWR(cacheKey, data);
    return data;
  });
};

export interface StoryHomePageResponse {
  stories: unknown[];
  page: number;
  limit: number;
  totalAuthors: number;
  hasMore: boolean;
  seed: number;
}

// Lấy stories cho trang chủ (mặc định limit=10 tác giả/lần, seed mới khi reload trang)
export const getStoryHome = async (options?: {
  page?: number;
  limit?: number;
  seed?: number;
  forceFresh?: boolean;
}): Promise<StoryHomePageResponse> => {
  const page = options?.page && options.page > 0 ? Math.floor(options.page) : 1;
  const limit =
    options?.limit && options.limit > 0 ? Math.min(Math.floor(options.limit), 50) : 10;
  const seed = options?.seed && options.seed > 0 ? options.seed : undefined;

  const canUseCache = Boolean(seed) && !options?.forceFresh;
  const cacheKey = `stories:home:${page}:${limit}:${seed || "fresh"}`;
  if (canUseCache) {
    const cached = readSWR<StoryHomePageResponse>(cacheKey, 60_000);
    if (cached?.isFresh) {
      return cached.data;
    }
  }

  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (seed) {
    params.set("seed", String(seed));
  }

  const fetcher = async (): Promise<StoryHomePageResponse> => {
    const response = await apiFetch(
      `${getBaseUrl()}/getStoryHome?${params.toString()}`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
        ...(options?.forceFresh || !seed ? { cache: "no-store" as const } : {}),
      }
    );

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "Không thể tải stories");
    }

    const data = await response.json();
    const result: StoryHomePageResponse = {
      stories: Array.isArray(data?.stories) ? data.stories : [],
      page: Number(data?.page) || page,
      limit: Number(data?.limit) || limit,
      totalAuthors: Number(data?.totalAuthors) || 0,
      hasMore: Boolean(data?.hasMore),
      seed: Number(data?.seed) || seed || 0,
    };
    if (result.seed > 0) {
      writeSWR(`stories:home:${result.page}:${result.limit}:${result.seed}`, result);
    }
    return result;
  };

  return canUseCache ? dedupeRequest(`req:${cacheKey}`, fetcher) : fetcher();
};

// Tạo story mới
export const createStory = async (formData: FormData) => {
  try {
    // Không set Content-Type cho FormData, browser sẽ tự động set với boundary
    const response = await apiFetch(`${getUploadApiBaseUrl()}/home/createStory`, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "Không thể tạo story");
    }

    const data = await response.json();
    invalidateSWR("stories:");
    invalidateSWR("profile:");
    return data; // trả về { success, message, story }
  } catch (error) {
    throw error;
  }
};
