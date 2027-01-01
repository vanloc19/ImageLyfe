// server/posts.tsx

import { invalidateSWR } from "@/utils/fastCache";
import { apiFetch, getApiBaseUrl, getUploadApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => `${getApiBaseUrl()}/posts`;

export const createPost = async (formData: FormData) => {
  const res = await apiFetch(`${getUploadApiBaseUrl()}/posts/create`, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    const error = await res.json();
    throw error; // Rethrow the error object from the server
  }

  const data = await res.json();
  invalidateSWR("home:");
  invalidateSWR("reels:");
  invalidateSWR("profilePosts:");
  invalidateSWR("profile:");
  return data;
};

export const getUserPosts = async ({
  userId,
  username,
  type,
}: {
  userId?: string;
  username?: string;
  type?: "image" | "video";
}) => {
  let url = "";

  if (userId) {
    url = type
      ? `${getBaseUrl()}/getPostUser/${userId}?type=${type}`
      : `${getBaseUrl()}/getPostUser/${userId}`;
  } else if (username) {
    url = type
      ? `${getBaseUrl()}/getPostUser?username=${username}&type=${type}`
      : `${getBaseUrl()}/getPostUser?username=${username}`;
  } else {
    throw new Error("Phải truyền vào userId hoặc username");
  }

  // Sửa: Thêm cache: "no-store" để luôn lấy dữ liệu mới nhất từ server
  const res = await apiFetch(url, {
    cache: "no-store",
  });

  if (!res.ok) {
    const error = await res.json();
    throw error; // Rethrow the error object from the server
  }

  const data = await res.json();
  return data.posts;
};

export const getPostById = async (postId: string) => {
  const res = await apiFetch(`${getBaseUrl()}/${postId}`);

  if (!res.ok) {
    const error = await res.json();
    throw error; // Rethrow the error object from the server
  }

  const data = await res.json();
  return data.post;
};

export const deletePostById = async (postId: string) => {
  const res = await apiFetch(`${getBaseUrl()}/delete/${postId}`, {
    method: "DELETE",
  });

  if (!res.ok) {
    const error = await res.json();
    throw error; // Rethrow the error object from the server
  }

  const data = await res.json();
  invalidateSWR("home:");
  invalidateSWR("reels:");
  invalidateSWR("profilePosts:");
  invalidateSWR("profile:");
  if (typeof window !== 'undefined' && data.success) {
    window.dispatchEvent(new CustomEvent('ig-post-deleted', { detail: postId }));
  }
  return data;
};

// === COMMENT SECTION: ONLY USE API FOR INITIAL LOAD ===
// After initial load, use socket for all comment actions (add, edit, delete, reply, like, etc.)
// Do NOT call getCommentsForItem or addCommentToPost except for SSR or first load.

/**
 * Adds a comment to a specific post.
 * Assumes the backend controller for the route /comments/:postId
 * will use req.params.postId as itemId and expects itemType in the body.
 * @param postId The ID of the post to comment on.
 * @param text The text content of the comment.
 * @param parentId Optional ID of the parent comment if this is a reply.
 * @returns The server's response, typically the created comment object.
 */
export const addCommentToPost = async (
  postId: string,
  text: string,
  itemType: string = "post",
  parentId?: string
) => {
  const body = {
    itemId: postId, // Map postId thành itemId
    itemType,
    text,
    parentId: parentId || undefined,
  };

  const res = await apiFetch(`${getBaseUrl()}/comments/${postId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errorData = await res.json();
    throw errorData;
  }
  const data = await res.json();
  invalidateSWR("home:");
  invalidateSWR("reels:");
  invalidateSWR("profilePosts:");
  invalidateSWR("profile:");
  return data;
};

/**
 * Type definition for commentable items.
 * 'image' will be mapped to 'post' by the backend's mapItemType function.
 */
export type CommentableItemType = "post" | "reel" | "video" | "image";

/**
 * Fetches comments for a specific item (post, reel, or video).
 * @param itemId The ID of the item.
 * @param itemType The type of the item ('post', 'reel', 'video', 'image').
 * @returns A promise that resolves to an array of top-level comments, with replies nested.
 */
export const getCommentsForItem = async (
  itemId: string,
  itemType: CommentableItemType,
  limit: number = 15,
  skip?: number,
  focusCommentId?: string
) => {
  const queryParams = new URLSearchParams({
    limit: limit.toString(),
    ...(skip !== undefined ? { skip: skip.toString() } : {}),
    ...(focusCommentId ? { focusCommentId } : {}),
  });

  const res = await apiFetch(
    `${getBaseUrl()}/comments/${itemType}/${itemId}?${queryParams}`,
    {
      method: "GET",
    }
  );

  if (!res.ok) {
    const errorData = await res.json();
    throw errorData;
  }

  const data = await res.json();
  return data;
};

export const likePost = async (postId: string) => {
  const res = await apiFetch(`${getBaseUrl()}/like/${postId}`, {
    method: "POST",
  });

  if (!res.ok) {
    const error = await res.json();
    throw error;
  }

  const data = await res.json();
  invalidateSWR("home:");
  invalidateSWR("reels:");
  invalidateSWR("profilePosts:");
  invalidateSWR("profile:");
  return data;
};

export const getReels = async (page = 1, limit = 14, seed?: number) => {
  const seedQuery = seed ? `&seed=${encodeURIComponent(String(seed))}` : "";
  const res = await apiFetch(
    `${getBaseUrl()}/reels?page=${page}&limit=${limit}${seedQuery}`,
    {
      method: "GET",
      cache: "no-store",
    }
  );

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: "Không thể tải Reels" }));
    throw error;
  }

  return res.json();
};

export const getExplorePosts = async (
  page = 1,
  limit = 24,
  seed?: number,
  options?: { keepCache?: boolean },
) => {
  const seedQuery = seed ? `&seed=${encodeURIComponent(String(seed))}` : "";
  const res = await apiFetch(
    `${getBaseUrl()}/explore?page=${page}&limit=${limit}${seedQuery}`,
    {
      method: "GET",
      cache: "no-store",
    }
  );

  if (!res.ok) {
    const error = await res
      .json()
      .catch(() => ({ message: "Không thể tải trang Khám phá" }));
    throw error;
  }

  const data = await res.json();
  // A background warm-up must not wipe the other tabs' warm caches.
  if (options?.keepCache) return data;
  invalidateSWR("home:");
  invalidateSWR("reels:");
  return data;
};

// === SAVED / BOOKMARKED POSTS STATE + API ===
let savedPostIdsCache: Set<string> | null = null;
const savedListeners = new Set<() => void>();

function notifySavedListeners() {
  savedListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function hydrateSavedPostIds(ids?: string[] | null) {
  if (!Array.isArray(ids)) return;
  savedPostIdsCache = new Set(ids.map((id) => String(id)).filter(Boolean));
  notifySavedListeners();
}

export function isPostSaved(postId: string): boolean {
  if (!postId || !savedPostIdsCache) return false;
  return savedPostIdsCache.has(String(postId));
}

export function subscribeSavedPosts(cb: () => void): () => void {
  savedListeners.add(cb);
  return () => {
    savedListeners.delete(cb);
  };
}

export const toggleSavePost = async (postId: string) => {
  const id = String(postId || "").trim();
  if (!id) throw new Error("Thiếu mã bài viết");

  const prev = new Set(savedPostIdsCache || []);
  const next = new Set(prev);
  const optimisticSaved = !next.has(id);
  if (optimisticSaved) next.add(id);
  else next.delete(id);
  savedPostIdsCache = next;
  notifySavedListeners();

  try {
    const res = await apiFetch(`${getBaseUrl()}/save/${encodeURIComponent(id)}`, {
      method: "POST",
    });
    if (!res.ok) {
      throw new Error("Không thể lưu bài viết");
    }
    const data = await res.json();
    if (Array.isArray(data?.savedPostIds)) {
      savedPostIdsCache = new Set(data.savedPostIds.map((x: string) => String(x)));
      notifySavedListeners();
    }
    return data as { success: boolean; saved: boolean; postId: string; savedPostIds: string[] };
  } catch (err) {
    savedPostIdsCache = prev;
    notifySavedListeners();
    throw err;
  }
};

export const getSavedPosts = async () => {
  const res = await apiFetch(`${getBaseUrl()}/saved`, {
    method: "GET",
    cache: "no-store",
  });

  if (!res.ok) {
    const error = await res
      .json()
      .catch(() => ({ message: "Không thể tải danh sách đã lưu" }));
    throw error;
  }

  const data = await res.json();
  if (Array.isArray(data?.savedPostIds)) {
    const next = new Set<string>(data.savedPostIds.map((x: string) => String(x)));
    const prev = savedPostIdsCache;
    savedPostIdsCache = next;
    // Subscribers refetch on notify, so only notify on a real change.
    if (!prev || prev.size !== next.size || [...next].some((x) => !prev.has(x))) {
      notifySavedListeners();
    }
  }
  return data;
};

export const getTaggedPosts = async (identifier: string) => {
  const res = await apiFetch(
    `${getBaseUrl()}/tagged/${encodeURIComponent(identifier)}`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || "Không thể tải danh sách bài viết được gắn thẻ");
  }
  return res.json();
};

export const updatePostTags = async (
  postId: string,
  payload: { taggedUsers?: string[]; removeSelf?: boolean }
) => {
  const res = await apiFetch(
    `${getBaseUrl()}/${encodeURIComponent(postId)}/tags`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || "Không thể cập nhật gắn thẻ bài viết");
  }
  invalidateSWR("homePosts");
  return data;
};

export const updatePostSettings = async (
  postId: string,
  changes: { caption?: string; hideLikes?: boolean; commentsDisabled?: boolean },
) => {
  const res = await apiFetch(`${getBaseUrl()}/${encodeURIComponent(postId)}/settings`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(changes),
  });
  if (!res.ok) throw await res.json();
  return res.json();
};

export type ShareAudience = "public" | "friends" | "only_me";

export const shareToStory = async (postId: string) => {
  const res = await apiFetch(`${getBaseUrl()}/${postId}/story`, { method: "POST" });
  if (!res.ok) throw await res.json();
};

export const sharePost = async (postId: string, caption: string, audience: ShareAudience) => {
  const res = await apiFetch(`${getBaseUrl()}/${postId}/share`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ caption, audience }),
  });
  if (!res.ok) throw await res.json();
  invalidateSWR("home:");
};

export const unsharePost = async (postId: string) => {
  const res = await apiFetch(`${getBaseUrl()}/${postId}/share`, { method: "DELETE" });
  if (!res.ok) throw await res.json();
  invalidateSWR("home:");
};
