// Sitemap / watch-page quality gate shared by backend SEO endpoints.
// Keeps the sitemap to index-worthy URLs only; thin/duplicate items stay visible in the app.

const GENERIC_CAPTION_PATTERNS = [
  /^(bài viết|ảnh|video|reels?)\s*(mới|đẹp|hay)?$/i,
  /^test\s*\d*$/i,
  /^\.+$/,
];

export const MIN_POST_CAPTION_LENGTH = 24;
export const MIN_POST_CAPTION_WORDS = 5;
export const MIN_BIO_LENGTH = 20;
export const MIN_BIO_WORDS = 5;

export function normalizeQualityCaptionKey(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isGenericCaption(caption) {
  const text = String(caption || "").trim();
  if (!text) return true;
  return GENERIC_CAPTION_PATTERNS.some((re) => re.test(text));
}

export function hasValidHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\/[^\s]+$/i.test(url.trim());
}

export function isPostIndexWorthy(post, { duplicateCaption = false } = {}) {
  if (!post) return false;
  const type = post.type === "video" ? "video" : "image";
  const caption = String(post.caption || post.desc || "").trim();
  const key = normalizeQualityCaptionKey(caption);
  const words = key ? key.split(" ").length : 0;
  if (key.length < MIN_POST_CAPTION_LENGTH || words < MIN_POST_CAPTION_WORDS) return false;
  if (isGenericCaption(caption)) return false;
  if (duplicateCaption) return false;

  const media = Array.isArray(post.media) ? post.media : [];
  const hasMedia =
    media.some((m) => m && hasValidHttpUrl(m.url)) ||
    hasValidHttpUrl(post.fileUrl);
  if (!hasMedia) return false;

  if (type === "video") {
    const videoUrl = post.fileUrl || media.find((m) => m?.type === "video")?.url || "";
    if (!hasValidHttpUrl(videoUrl)) return false;
    // A watch page needs a poster; reel items carry one in media or top-level posterUrl.
    const hasPoster =
      hasValidHttpUrl(post.posterUrl) ||
      hasValidHttpUrl(post.thumbnailUrl) ||
      media.some((m) => hasValidHttpUrl(m?.posterUrl));
    if (!hasPoster) return false;
  }

  const activity =
    Number(post.likesCount ?? post.baseLikes ?? 0) +
    Number(post.commentsCount ?? post.commentCount ?? 0);
  if (activity < 3) return false;

  return true;
}

export function isProfileIndexWorthy(profile) {
  if (!profile) return false;
  const bio = String(profile.bio || "").trim();
  const bioKey = normalizeQualityCaptionKey(bio);
  const bioWords = bioKey ? bioKey.split(" ").length : 0;
  const hasUsableBio =
    bioKey.length >= MIN_BIO_LENGTH &&
    bioWords >= MIN_BIO_WORDS &&
    !isGenericCaption(bio);
  const hasAvatar = hasValidHttpUrl(profile.profilePicture);
  const hasContent =
    Number(profile.postsCount || 0) > 0 ||
    (Array.isArray(profile.recentPosts) && profile.recentPosts.length > 0);
  if (!hasUsableBio || !hasAvatar || !hasContent) return false;
  return true;
}

export function pickUniqueByCaption(posts, limit = Infinity) {
  const seenCaptions = new Set();
  const result = [];
  for (const post of posts) {
    if (result.length >= limit) break;
    const caption = String(post?.caption || post?.desc || "").trim();
    const key = normalizeQualityCaptionKey(caption);
    if (!key || seenCaptions.has(key)) continue;
    seenCaptions.add(key);
    result.push(post);
  }
  return result;
}
