// Trạng thái đã xem story được đồng bộ từ MongoDB; chỉ giữ helper dọn key localStorage cũ nếu còn sót
const LEGACY_VIEWED_STORY_AUTHORS_KEY = "viewedStoryAuthors";

export const clearLegacyStoryLocalStorage = (): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_VIEWED_STORY_AUTHORS_KEY);
  } catch {
    // Ignore storage access error
  }
};

export const getViewedAuthors = (): string[] => [];

export const addViewedAuthor = (): void => {};
