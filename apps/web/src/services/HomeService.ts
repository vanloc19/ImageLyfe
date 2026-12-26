// server/home.ts
import { SuggestUsersResponse } from "@/types/User";
import { invalidateSWR } from "@/utils/fastCache";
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
  limit = 5
): Promise<SuggestUsersResponse> => {
  try {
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

    const data = await response.json();
    return data as SuggestUsersResponse;
  } catch (error) {
    throw error;
  }
};

// Lấy stories cho trang chủ
export const getStoryHome = async () => {
  try {
    const response = await apiFetch(`${getBaseUrl()}/getStoryHome`, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || "Không thể tải stories");
    }

    const data = await response.json();
    return data.stories; // vì trong controller trả về { success, stories }
  } catch (error) {
    throw error;
  }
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
