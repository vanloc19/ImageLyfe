import { apiFetch, getApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => `${getApiBaseUrl()}/notification`;

export const fetchNotifications = async () => {
  const res = await apiFetch(getBaseUrl(), {
    method: "GET",
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw error;
  }
  const data = await res.json();
  return data.notifications;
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
