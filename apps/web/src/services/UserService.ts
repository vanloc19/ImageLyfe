// server/user.tsx
import {
  GetUserResponse,
  UploadAvatarResponse,
  DeleteAvatarResponse,
  UpdateBioResponse,
  UpdateProfilePayload,
  UpdateProfileResponse,
  ChangePasswordPayload,
  ChangePasswordResponse,
} from "@/types/User";
import { invalidateSWR } from "@/utils/fastCache";
import {
  apiFetch,
  clearAuthSession,
  getApiBaseUrl,
  getSessionUserId,
  getUploadApiBaseUrl,
} from "@/utils/authSession";

export interface DeleteUserResponse {
  success: boolean;
  message: string;
}

export interface ToggleFollowResponse {
  success: boolean;
  message: string;
  action: "followed" | "unfollowed";
}

interface FollowUserInfo {
  _id: string;
  username: string;
  fullName: string;
  profilePicture: string;
  checkMark: boolean;
  isPrivate: boolean;
}

export interface GetFollowingResponse {
  success: boolean;
  message: string;
  username?: string;
  fullName?: string;
  following: FollowUserInfo[];
}

export interface GetFollowersResponse {
  success: boolean;
  message: string;
  username?: string;
  fullName?: string;
  followers: FollowUserInfo[];
}

const getBaseUrl = () => `${getApiBaseUrl()}/user`;

export const getUser = async (identifier: string): Promise<GetUserResponse> => {
  const response = await apiFetch(
    `${getBaseUrl()}/getUser/${encodeURIComponent(identifier)}`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    }
  );

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Không thể lấy thông tin người dùng");
  }

  return response.json();
};

export const deleteUser = async (
  userId: string
): Promise<DeleteUserResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/deleteUser/${userId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Xóa người dùng thất bại");
  }

  if (getSessionUserId() === userId) {
    clearAuthSession();
  }

  return (await response.json()) as DeleteUserResponse;
};

export const uploadAvatar = async (
  file: File
): Promise<UploadAvatarResponse> => {
  const {enqueue,legacy} = await import('@/upload/engine');
  if (!legacy) return await enqueue({id:crypto.randomUUID(),purpose:'avatar',files:[file],data:{}}) as UploadAvatarResponse;
  const formData = new FormData();
  formData.append("file", file);

  const response = await apiFetch(`${getUploadApiBaseUrl()}/user/uploadAvatar`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Tải ảnh đại diện thất bại");
  }

  const data = await response.json();
  invalidateSWR("profile:");
  invalidateSWR("home:");
  const resolvedPicture =
    data.profilePicture || data.user?.profilePicture || "";
  return {
    success: data.success,
    message: data.message,
    profilePicture: resolvedPicture,
    user: data.user,
  };
};

export const deleteAvatar = async (): Promise<DeleteAvatarResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/deleteAvatar`, {
    method: "DELETE",
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Xóa ảnh đại diện thất bại");
  }

  invalidateSWR("profile:");
  invalidateSWR("home:");
  return (await response.json()) as DeleteAvatarResponse;
};

export const updateBio = async (bio: string): Promise<UpdateBioResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/updateBio`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bio }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || "Cập nhật bio thất bại");
  }

  const data = await response.json();
  invalidateSWR("profile:");
  return data as UpdateBioResponse;
};

export const updateProfile = async (
  payload: UpdateProfilePayload
): Promise<UpdateProfileResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/updateProfile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || "Cập nhật hồ sơ thất bại");
  }

  invalidateSWR("profile:");
  invalidateSWR("home:");
  return data as UpdateProfileResponse;
};

export const changePassword = async (
  payload: ChangePasswordPayload
): Promise<ChangePasswordResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/changePassword`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || "Đổi mật khẩu thất bại");
  }

  return data as ChangePasswordResponse;
};

export const followUserApi = async (
  targetUserId: string
): Promise<ToggleFollowResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/follow/${targetUserId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.message || "Yêu cầu theo dõi/hủy theo dõi thất bại."
    );
  }

  invalidateSWR("profile:");
  return data as ToggleFollowResponse;
};

export const getFollowingApi = async (
  userId: string
): Promise<GetFollowingResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/following/${userId}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({
      message: "Phản hồi từ server không phải JSON hoặc có lỗi mạng.",
    }));
    throw new Error(
      errorData.message || "Không thể lấy danh sách đang theo dõi"
    );
  }

  return (await response.json()) as GetFollowingResponse;
};

export const getFollowersApi = async (
  userId: string
): Promise<GetFollowersResponse> => {
  const response = await apiFetch(`${getBaseUrl()}/followers/${userId}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({
      message: "Phản hồi từ server không phải JSON hoặc có lỗi mạng.",
    }));
    throw new Error(
      errorData.message || "Không thể lấy danh sách người theo dõi"
    );
  }

  return (await response.json()) as GetFollowersResponse;
};

export interface ActivityLikedPostItem {
  _id: string;
  type: "image" | "video";
  caption: string;
  thumbnailUrl: string;
  authorUsername: string;
  createdAt: string | null;
}

export interface ActivityCommentItem {
  _id: string;
  text: string;
  postId: string;
  postType: "image" | "video";
  postThumbnail: string;
  postAuthorUsername: string;
  createdAt: string | null;
}

export interface UserDeviceInfo {
  deviceType: "mobile" | "tablet" | "desktop" | "unknown";
  deviceLabel: string;
  deviceModel: string;
  os: string;
  osVersion: string;
  browser: string;
  browserVersion: string;
  locationLabel: string;
  lastSeenAt: string | null;
}

export interface UserActivityData {
  likedPosts: ActivityLikedPostItem[];
  comments: ActivityCommentItem[];
  savedCount: number;
  postsCount: number;
  accountCreatedAt: string | null;
  currentLocationLabel?: string;
  lastDevice?: UserDeviceInfo | null;
  deviceHistory?: UserDeviceInfo[];
}

export interface TagCandidateUser {
  _id: string;
  username: string;
  fullName: string;
  profilePicture: string;
  checkMark: boolean;
}

export const getUserActivityApi = async (): Promise<UserActivityData> => {
  const response = await apiFetch(`${getBaseUrl()}/activity`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success || !data?.activity) {
    throw new Error(data?.message || "Không thể tải hoạt động của bạn");
  }
  return data.activity as UserActivityData;
};

export const reportProblemApi = async (payload: {
  category: "ui" | "feature" | "account" | "performance" | "other";
  description: string;
  pageUrl?: string;
}): Promise<{ success: boolean; reportId: string; message: string }> => {
  const response = await apiFetch(`${getBaseUrl()}/report-problem`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Không thể gửi báo cáo sự cố");
  }
  return data;
};

let hasSyncedClientContext = false;

export const syncClientContextApi = async (force = false): Promise<void> => {
  if (typeof window === "undefined") return;
  if (hasSyncedClientContext && !force) return;
  hasSyncedClientContext = true;

  try {
    const hints: {
      model?: string;
      platform?: string;
      platformVersion?: string;
      browser?: string;
      maxTouchPoints?: number;
      force?: boolean;
    } = {
      maxTouchPoints:
        typeof navigator.maxTouchPoints === "number"
          ? navigator.maxTouchPoints
          : 0,
      force,
    };

    const navWithUaData = navigator as Navigator & {
      userAgentData?: {
        brands?: Array<{ brand?: string; version?: string }>;
        getHighEntropyValues?: (
          hints: string[]
        ) => Promise<{
          model?: string;
          platform?: string;
          platformVersion?: string;
        }>;
      };
    };

    if (navWithUaData.userAgentData?.getHighEntropyValues) {
      try {
        const high = await navWithUaData.userAgentData.getHighEntropyValues([
          "model",
          "platform",
          "platformVersion",
        ]);
        if (high?.model) hints.model = high.model;
        if (high?.platform) hints.platform = high.platform;
        if (high?.platformVersion) hints.platformVersion = high.platformVersion;
      } catch {
        // Ignore browsers that decline high-entropy hints
      }
    }

    const navBrave = navigator as Navigator & {
      brave?: { isBrave?: () => Promise<boolean> };
    };
    if (navBrave.brave?.isBrave) {
      try {
        if (await navBrave.brave.isBrave()) {
          hints.browser = "Brave";
        }
      } catch {
        // ignore
      }
    }

    await apiFetch(`${getBaseUrl()}/client-context`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(hints),
    });
  } catch {
    // Non-blocking telemetry/context sync
  }
};

export const searchTagCandidatesApi = async (
  query: string
): Promise<TagCandidateUser[]> => {
  const response = await apiFetch(
    `${getBaseUrl()}/tag-candidates?q=${encodeURIComponent(query.trim())}&limit=12`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    }
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    return [];
  }
  return Array.isArray(data.users) ? (data.users as TagCandidateUser[]) : [];
};

export interface SearchUserItem {
  _id: string;
  username: string;
  fullName: string;
  profilePicture: string;
  bio?: string;
  checkMark: boolean;
  isReal?: boolean;
  recommendationScore?: number;
  followersCount?: number;
  isSelf?: boolean;
}

export interface SearchUsersPage {
  users: SearchUserItem[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export const searchUsersApi = async (
  query = "",
  page = 1,
  limit = 20,
  signal?: AbortSignal
): Promise<SearchUsersPage> => {
  const params = new URLSearchParams({
    q: query.trim(),
    page: String(page),
    limit: String(limit),
  });
  const response = await apiFetch(`${getBaseUrl()}/search?${params.toString()}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || "Không thể tìm kiếm người dùng");
  }
  return {
    users: Array.isArray(data.users) ? (data.users as SearchUserItem[]) : [],
    page: Number(data.page) || page,
    limit: Number(data.limit) || limit,
    total: Number(data.total) || 0,
    hasMore: Boolean(data.hasMore),
  };
};
