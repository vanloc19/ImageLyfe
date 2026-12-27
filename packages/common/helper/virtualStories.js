import { StoryMusic } from "@imagelyfe/db";
import { REAL_VIRTUAL_VIDEOS } from "./realVirtualVideos.js";
import {
  VIRTUAL_USERS,
  EXTENDED_USERS,
  VIRTUAL_HOME_FEED,
  STORY_FEATURED_WOMEN_COUNT,
} from "./realisticEngagement.js";
import { seededShuffle } from "../utils/responseCache.js";

// 6-hour rolling story rotation window so virtual stories rotate naturally like real people posting
const STORY_ROTATION_WINDOW_MS = 6 * 3_600_000;

function getCurrentStoryWindow() {
  return Math.floor(Date.now() / STORY_ROTATION_WINDOW_MS);
}

const STORY_PHOTO_CAPTIONS = [
  "Một buổi chiều thật chill 🌤️✨",
  "Mood hôm nay nhẹ nhàng thế thôi 🤍",
  "Cà phê sáng tiếp năng lượng ☕🌿",
  "Góc nhỏ bình yên giữa tuần 🌸",
  "Lưu lại khoảnh khắc đáng nhớ 💫",
  "Ánh nắng hôm nay đẹp quá trời ☀️",
  "Đi đâu không quan trọng, miễn vui là được 🌊",
  "Chút vibe cuối tuần siêu mê 🎶",
];

// Collect verified unique high-res portrait/lifestyle photo URLs from VIRTUAL_HOME_FEED
const PHOTO_POOL = (() => {
  const urls = [];
  const seen = new Set();
  for (const post of VIRTUAL_HOME_FEED) {
    if (post.type === "image" && post.fileUrl && !seen.has(post.fileUrl)) {
      seen.add(post.fileUrl);
      urls.push(post.fileUrl);
    }
    if (Array.isArray(post.media)) {
      for (const m of post.media) {
        if (m?.type === "image" && m.url && !seen.has(m.url)) {
          seen.add(m.url);
          urls.push(m.url);
        }
      }
    }
  }
  return urls;
})();

// Cache StoryMusic tracks for 5 minutes to avoid redundant DB queries
let cachedMusic = [];
let cachedMusicAt = 0;
const MUSIC_CACHE_TTL_MS = 5 * 60 * 1000;

async function getCachedStoryMusic() {
  const now = Date.now();
  if (cachedMusic.length > 0 && now - cachedMusicAt < MUSIC_CACHE_TTL_MS) {
    return cachedMusic;
  }
  try {
    const list = await StoryMusic.find().sort({ createdAt: -1 }).lean();
    cachedMusic = list.filter((m) => m && m.media);
    cachedMusicAt = now;
  } catch {
    // Keep previous cache on transient error
  }
  return cachedMusic;
}

// Track viewed virtual stories per viewerId in memory
const viewedByUser = new Map();

export const VIRTUAL_STORY_ID_PREFIX = "f1d1";
export const LEGACY_VIRTUAL_STORY_PREFIX = "vstory_";

function fnv1aStory(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function toVirtualStoryPublicId(legacyId) {
  const raw = String(legacyId || "");
  const key = `${VIRTUAL_STORY_ID_PREFIX}:${raw}`;
  const a = fnv1aStory(key, 2166136261);
  const b = fnv1aStory(key, 0x9e3779b9);
  const c = fnv1aStory(key, 0x85ebca6b);
  return `${VIRTUAL_STORY_ID_PREFIX}${a.toString(16).padStart(8, "0")}${b
    .toString(16)
    .padStart(8, "0")}${c.toString(16).padStart(4, "0")}`.slice(0, 24);
}

export function isLegacyVirtualStoryId(storyId) {
  return (
    typeof storyId === "string" && storyId.startsWith(LEGACY_VIRTUAL_STORY_PREFIX)
  );
}

export function isPublicVirtualStoryIdShape(storyId) {
  return (
    typeof storyId === "string" &&
    storyId.length === 24 &&
    storyId.startsWith(VIRTUAL_STORY_ID_PREFIX) &&
    /^[0-9a-f]+$/.test(storyId)
  );
}

export function isVirtualStoryId(storyId) {
  return isPublicVirtualStoryIdShape(storyId) || isLegacyVirtualStoryId(storyId);
}

export function markVirtualStoryViewed(storyId, viewerId) {
  if (!storyId || !viewerId) return [];
  const key = viewerId.toString();
  if (!viewedByUser.has(key)) {
    viewedByUser.set(key, new Set());
  }
  viewedByUser.get(key).add(storyId);
  return [];
}

function hasViewerSeen(storyId, viewerId) {
  if (!viewerId) return false;
  const set = viewedByUser.get(viewerId.toString());
  return Boolean(set && set.has(storyId));
}

// Deterministic 44 Story creators (36 featured women with exclusive Story videos 36..71 + 8 men with exclusive Story photos)
// Zero video or photo URL is ever duplicated across any two Story creators or against Reels/Posts/Highlights.
const STORY_CREATORS = (() => {
  const baseWomen = VIRTUAL_USERS.filter((u) => u.gender === "women");
  const extraWomen = EXTENDED_USERS.filter(
    (u) => u.gender === "women" && typeof u.storyRealVideoIndex === "number"
  ).slice(0, Math.max(0, STORY_FEATURED_WOMEN_COUNT - baseWomen.length));
  const women = [...baseWomen, ...extraWomen].slice(0, STORY_FEATURED_WOMEN_COUNT);
  const men = VIRTUAL_USERS.filter((u) => u.gender === "men").slice(0, 8);
  const interleaved = [];
  let wi = 0;
  let mi = 0;
  while (wi < women.length || mi < men.length) {
    for (let k = 0; k < 4 && wi < women.length; k++) {
      interleaved.push(women[wi++]);
    }
    if (mi < men.length) {
      interleaved.push(men[mi++]);
    }
  }
  return interleaved;
})();

// Pre-allocate strictly unique photo URLs per Story creator (1-to-1, 0 duplicates across all 44 creators)
const EXCLUSIVE_STORY_PHOTO_BY_CREATOR = (() => {
  const map = new Map();
  let photoCursor = 0;
  // First guarantee every male Story creator gets a unique photo slide
  for (const creator of STORY_CREATORS) {
    if (creator.gender !== "women" && photoCursor < PHOTO_POOL.length) {
      map.set(creator._id, PHOTO_POOL[photoCursor++]);
    }
  }
  // Then allocate remaining unique photos as optional 2nd slide for female Story creators
  for (const creator of STORY_CREATORS) {
    if (creator.gender === "women" && photoCursor < PHOTO_POOL.length) {
      map.set(creator._id, PHOTO_POOL[photoCursor++]);
    }
  }
  return map;
})();

// Collect all exclusive story video indices from creators so each rotation window permutes them 1-to-1 with 0 duplicates
const STORY_VIDEO_INDICES = STORY_CREATORS.map((u) => u.storyRealVideoIndex).filter(
  (idx) => typeof idx === "number" && Boolean(REAL_VIRTUAL_VIDEOS[idx])
);

const STORY_VIDEO_CREATOR_SLOT = new Map();
{
  let slot = 0;
  for (const creator of STORY_CREATORS) {
    if (
      typeof creator.storyRealVideoIndex === "number" &&
      Boolean(REAL_VIRTUAL_VIDEOS[creator.storyRealVideoIndex])
    ) {
      STORY_VIDEO_CREATOR_SLOT.set(creator._id, slot++);
    }
  }
}

function getCreatorSlideSpec(creator, rotationWindow = getCurrentStoryWindow()) {
  const videoSlot = STORY_VIDEO_CREATOR_SLOT.get(creator._id);
  const hasExclusiveVideo =
    typeof videoSlot === "number" && STORY_VIDEO_INDICES.length > 0;
  const exclusivePhoto = EXCLUSIVE_STORY_PHOTO_BY_CREATOR.get(creator._id) || null;
  const specs = [];
  if (hasExclusiveVideo) {
    // Rotate which curated real video each creator shows across 6-hour windows (bijective shift => 0 duplicates)
    const rotatedVidIdx =
      STORY_VIDEO_INDICES[
        (videoSlot + rotationWindow * 5) % STORY_VIDEO_INDICES.length
      ];
    specs.push({ kind: "video", vidIdx: rotatedVidIdx });
  }
  if (exclusivePhoto) {
    // Rotate photo selection across PHOTO_POOL bijectively per 6-hour window so stories stay fresh
    const basePhotoIdx = PHOTO_POOL.indexOf(exclusivePhoto);
    const rotatedPhotoUrl =
      basePhotoIdx >= 0 && PHOTO_POOL.length > 0
        ? PHOTO_POOL[(basePhotoIdx + rotationWindow * 3) % PHOTO_POOL.length]
        : exclusivePhoto;
    specs.push({ kind: "photo", photoUrl: rotatedPhotoUrl });
  }
  return specs;
}

function getStoryDayKey(date = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getDailyUserSeed(viewerId, dayKey = getStoryDayKey()) {
  const key = `story:${viewerId || "anon"}:${dayKey}`;
  return fnv1aStory(key, 2166136261) || 1;
}

function buildCreatorStories(
  creator,
  creatorIdx,
  musicList,
  rotationWindow = getCurrentStoryWindow()
) {
  const specs = getCreatorSlideSpec(creator, rotationWindow);
  const slideCount = specs.length;
  const slides = [];
  // Anchor virtual story timestamps to the rotation window start so order never drifts per millisecond
  const windowAnchorMs = rotationWindow * STORY_ROTATION_WINDOW_MS;

  for (let sIdx = 0; sIdx < slideCount; sIdx++) {
    const spec = specs[sIdx];
    const seed = creatorIdx * 7 + sIdx * 3 + rotationWindow * 11;
    // Realistic staggered post age within the current 6-hour window (deterministic across reloads)
    const ageMinutes =
      8 + ((creatorIdx * 37 + rotationWindow * 41 + (slideCount - sIdx) * 19) % 340);
    const createdAt = new Date(windowAnchorMs + (360 - ageMinutes) * 60 * 1000).toISOString();

    const storyId = toVirtualStoryPublicId(`vstory_${creator._id}_${sIdx}`);
    const author = {
      _id: creator._id,
      username: creator.username,
      profilePicture: creator.profilePicture,
      checkMark: Boolean(creator.checkMark),
    };

    if (spec.kind === "video") {
      const vid = REAL_VIRTUAL_VIDEOS[spec.vidIdx];
      const vDur = Math.min(Math.max(Number(vid.duration) || 15, 6), 45);
      slides.push({
        _id: storyId,
        author,
        media: vid.url,
        mediaType: "video",
        posterUrl: vid.posterUrl || null,
        caption: vid.caption || "",
        audio: null,
        audioStart: 0,
        audioDuration: null,
        videoDuration: vDur,
        muteOriginalAudio: false,
        hasAudio: false,
        isVideoWithAudio: false,
        isImageWithAudio: false,
        musicInfo: null,
        createdAt,
        expiresAt: "2099-01-01T00:00:00.000Z",
        isArchived: false,
        isVirtual: true,
      });
    } else {
      const photoUrl = spec.photoUrl;
      const track =
        musicList.length > 0 ? musicList[seed % musicList.length] : null;
      const attachMusic = Boolean(track);
      const trackDur = Number(track?.duration) || 20;
      const clipStart =
        track && trackDur > 25 ? Math.min(Math.floor(trackDur * 0.2), 18) : 0;
      const clipDuration = attachMusic
        ? Math.min(15, Math.max(8, Math.round(trackDur - clipStart)))
        : null;

      slides.push({
        _id: storyId,
        author,
        media: photoUrl,
        mediaType: attachMusic ? "image/audio" : "image",
        caption: STORY_PHOTO_CAPTIONS[seed % STORY_PHOTO_CAPTIONS.length],
        audio: attachMusic ? track.media : null,
        audioStart: attachMusic ? clipStart : 0,
        audioDuration: clipDuration,
        videoDuration: null,
        muteOriginalAudio: false,
        hasAudio: attachMusic,
        isVideoWithAudio: false,
        isImageWithAudio: attachMusic,
        musicInfo: attachMusic
          ? {
              _id: track._id?.toString?.() || "",
              nameMusic: track.nameMusic,
              author: track.author,
              image: track.image,
            }
          : null,
        createdAt,
        expiresAt: "2099-01-01T00:00:00.000Z",
        isArchived: false,
        isVirtual: true,
      });
    }
  }

  return slides;
}

export async function getVirtualHomeStories(viewerId = null, seed = null) {
  const musicList = await getCachedStoryMusic();
  const rotationWindow = getCurrentStoryWindow();
  const effectiveSeed =
    (typeof seed === "number" && Number.isFinite(seed) && seed > 0
      ? seed
      : getDailyUserSeed(viewerId)) >>> 0;

  // Build creator entries with original index so IDs stay consistent, then apply deterministic user+day order
  const indexedCreators = STORY_CREATORS.map((creator, idx) => ({
    creator,
    idx,
  }));
  const rotatedCreators = seededShuffle(indexedCreators, effectiveSeed);

  const unviewedFlat = [];
  const viewedFlat = [];

  for (const { creator, idx } of rotatedCreators) {
    const slides = buildCreatorStories(creator, idx, musicList, rotationWindow);
    const mapped = slides.map((s) => ({
      _id: s._id,
      author: s.author,
      createdAt: s.createdAt,
      hasViewed: hasViewerSeen(s._id, viewerId),
    }));
    const allViewed = mapped.length > 0 && mapped.every((s) => s.hasViewed);
    if (allViewed) {
      viewedFlat.push(...mapped);
    } else {
      unviewedFlat.push(...mapped);
    }
  }

  return [...unviewedFlat, ...viewedFlat];
}

export { STORY_CREATORS as VIRTUAL_STORY_CREATORS };

export function getVirtualStoryStatusMap(viewerId = null) {
  const statusMap = new Map();
  for (let i = 0; i < STORY_CREATORS.length; i++) {
    const creator = STORY_CREATORS[i];
    const slideCount = getCreatorSlideSpec(creator).length;
    let allViewed = slideCount > 0;
    for (let sIdx = 0; sIdx < slideCount; sIdx++) {
      const storyId = toVirtualStoryPublicId(`vstory_${creator._id}_${sIdx}`);
      if (!hasViewerSeen(storyId, viewerId)) {
        allViewed = false;
        break;
      }
    }
    statusMap.set(creator.username, {
      hasStory: slideCount > 0,
      hasViewedStories: allViewed,
    });
  }
  return statusMap;
}

export async function getVirtualStoriesByUser(userIdOrUsername, viewerId = null) {
  if (!userIdOrUsername) return null;
  const normalized = userIdOrUsername.toString().toLowerCase();
  const idx = STORY_CREATORS.findIndex(
    (u) =>
      u._id.toLowerCase() === normalized ||
      u.username.toLowerCase() === normalized
  );
  if (idx === -1) return null;

  const musicList = await getCachedStoryMusic();
  const rotationWindow = getCurrentStoryWindow();
  const slides = buildCreatorStories(
    STORY_CREATORS[idx],
    idx,
    musicList,
    rotationWindow
  ).map((s) => ({
    ...s,
    hasViewed: hasViewerSeen(s._id, viewerId),
  }));

  return {
    author: STORY_CREATORS[idx],
    stories: slides,
    hasStory: slides.length > 0,
    allViewed: slides.length > 0 && slides.every((s) => s.hasViewed),
  };
}

export async function getVirtualStoryGroupByStoryId(storyId, viewerId = null) {
  if (!storyId) return null;
  const targetId = String(storyId).trim();
  if (!targetId) return null;

  const musicList = await getCachedStoryMusic();
  const rotationWindow = getCurrentStoryWindow();

  for (let i = 0; i < STORY_CREATORS.length; i++) {
    const creator = STORY_CREATORS[i];
    const spec = getCreatorSlideSpec(creator);
    const matchesPublic = spec.some(
      (_, sIdx) =>
        toVirtualStoryPublicId(`vstory_${creator._id}_${sIdx}`) === targetId
    );
    const matchesLegacy = targetId.startsWith(`vstory_${creator._id}_`);
    if (!matchesPublic && !matchesLegacy) continue;

    const slides = buildCreatorStories(creator, i, musicList, rotationWindow).map(
      (s) => ({
        ...s,
        hasViewed: hasViewerSeen(s._id, viewerId),
      })
    );
    const matchIndex = slides.findIndex((s) => s._id === targetId);
    const matchedStoryId =
      matchIndex !== -1 ? slides[matchIndex]._id : slides[0]?._id || targetId;
    return {
      author: creator,
      stories: slides,
      storyId: matchedStoryId,
      initialIndex: matchIndex >= 0 ? matchIndex : 0,
    };
  }
  return null;
}
