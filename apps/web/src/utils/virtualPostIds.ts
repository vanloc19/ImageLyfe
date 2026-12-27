// Mirror of packages/common/helper/virtualPostIds.js (edge-safe, no Node APIs).
export const VIRTUAL_POST_ID_PREFIX = "f1d0";

function fnv1a(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function toVirtualPostPublicId(legacyId: string): string {
  const key = `${VIRTUAL_POST_ID_PREFIX}:${String(legacyId || "")}`;
  const a = fnv1a(key, 2166136261);
  const b = fnv1a(key, 0x9e3779b9);
  const c = fnv1a(key, 0x85ebca6b);
  return `${VIRTUAL_POST_ID_PREFIX}${a.toString(16).padStart(8, "0")}${b
    .toString(16)
    .padStart(8, "0")}${c.toString(16).padStart(4, "0")}`.slice(0, 24);
}

export function isLegacyVirtualPostId(id: string): boolean {
  return typeof id === "string" && id.startsWith("vpost_");
}

// Mirror of virtual story public ID helpers in packages/common/helper/virtualStories.js
export const VIRTUAL_STORY_ID_PREFIX = "f1d1";

export function toVirtualStoryPublicId(legacyId: string): string {
  const key = `${VIRTUAL_STORY_ID_PREFIX}:${String(legacyId || "")}`;
  const a = fnv1a(key, 2166136261);
  const b = fnv1a(key, 0x9e3779b9);
  const c = fnv1a(key, 0x85ebca6b);
  return `${VIRTUAL_STORY_ID_PREFIX}${a.toString(16).padStart(8, "0")}${b
    .toString(16)
    .padStart(8, "0")}${c.toString(16).padStart(4, "0")}`.slice(0, 24);
}

export function isLegacyVirtualStoryId(id: string): boolean {
  return typeof id === "string" && id.startsWith("vstory_");
}
