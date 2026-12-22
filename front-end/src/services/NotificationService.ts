import { apiFetch, getApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => `${getApiBaseUrl()}/notification`;

export type NotificationPage<T = unknown> = {
  notifications: T[];
  hasMore: boolean;
  nextCursor: string | null;
  limit: number;
};

export const fetchNotificationsPage = async <T = unknown>(options?: {
  limit?: number;
  before?: string | null;
  type?: "all" | "like" | "comment" | "follow";
  signal?: AbortSignal;
}): Promise<NotificationPage<T>> => {
  const limit = options?.limit ?? 20;
  const params = new URLSearchParams({ limit: String(limit) });
  if (options?.before) params.set("before", options.before);
  if (options?.type && options.type !== "all") params.set("type", options.type);

  const res = await apiFetch(`${getBaseUrl()}?${params.toString()}`, {
    method: "GET",
    signal: options?.signal,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw error;
  }
  const data = await res.json();
  return {
    notifications: Array.isArray(data?.notifications) ? (data.notifications as T[]) : [],
    hasMore: Boolean(data?.hasMore),
    nextCursor: typeof data?.nextCursor === "string" ? data.nextCursor : null,
    limit: Number(data?.limit) || limit,
  };
};

export const fetchNotifications = async () => {
  const page = await fetchNotificationsPage({ limit: 20 });
  return page.notifications;
};

export const markNotificationsAsRead = async () => {
  const res = await apiFetch(`${getBaseUrl()}/mark-as-read`, {
    method: "POST",
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw error;
  }
  return res.json();
};
