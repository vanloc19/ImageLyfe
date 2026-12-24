// Deterministic mapping between legacy `vpost_*` virtual post IDs and their public 24-hex IDs.
// Pure JS (no Node APIs) so the same function is duplicated in apps/web middleware for 301 redirects.

export const VIRTUAL_POST_ID_PREFIX = "f1d0";
export const LEGACY_VIRTUAL_POST_PREFIX = "vpost_";

function fnv1a(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function toVirtualPostPublicId(legacyId) {
  const raw = String(legacyId || "");
  const key = `${VIRTUAL_POST_ID_PREFIX}:${raw}`;
  const a = fnv1a(key, 2166136261);
  const b = fnv1a(key, 0x9e3779b9);
  const c = fnv1a(key, 0x85ebca6b);
  return `${VIRTUAL_POST_ID_PREFIX}${a.toString(16).padStart(8, "0")}${b
    .toString(16)
    .padStart(8, "0")}${c.toString(16).padStart(4, "0")}`.slice(0, 24);
}

export function isLegacyVirtualPostId(id) {
  return typeof id === "string" && id.startsWith(LEGACY_VIRTUAL_POST_PREFIX);
}

export function isPublicVirtualPostIdShape(id) {
  return (
    typeof id === "string" &&
    id.length === 24 &&
    id.startsWith(VIRTUAL_POST_ID_PREFIX) &&
    /^[0-9a-f]+$/.test(id)
  );
}
