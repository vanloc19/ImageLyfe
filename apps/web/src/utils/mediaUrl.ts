// Media URL helpers for ImageKit (images) + Cloudflare R2 (video/audio).
// Legacy res.cloudinary.com rows are still tolerated until the backfill finishes.

const CLOUDINARY_VIDEO_REGEX =
  /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(.*)$/i;
const IMAGEKIT_REGEX = /^https?:\/\/ik\.imagekit\.io\//i;
const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|avif)(\?.*)?$/i;

export const IMAGEKIT_HOSTS = ["ik.imagekit.io"];

function isCompactMobileViewport(): boolean {
  if (typeof window !== "undefined" && window.innerWidth <= 768) return true;
  return false;
}

// ImageKit delivery transform: resized WebP/AVIF via `tr=`.
export function getImageKitUrl(url: string, width = 1080): string {
  if (!IMAGEKIT_REGEX.test(url)) return url;
  const [base, query] = url.split("?");
  const params = new URLSearchParams(query || "");
  if (params.has("tr") || base.includes("/tr:")) return url;
  params.set("tr", `w-${width},q-auto,f-auto`);
  return `${base}?${params.toString()}`;
}

// ImageKit images get an on-the-fly transform (w-..., q-auto, f-auto).
// Non-ImageKit / data / blob / local URLs pass through unchanged.
export function getOptimizedImageUrl(
  url?: string | null,
  width?: number,
  preset: "feed" | "thumb" | "avatar" | "full" = "feed",
): string {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (!IMAGEKIT_REGEX.test(trimmed)) return trimmed;
  const target =
    width ||
    (preset === "avatar" ? 160 : preset === "thumb" ? 480 : isCompactMobileViewport() ? 720 : preset === "full" ? 1440 : 1080);
  return getImageKitUrl(trimmed, target);
}

// Video URLs are stored already optimized (client 720p H.264/AAC faststart, or R2/backfill output).
// No on-the-fly codec transform is applied; only legacy un-migrated Cloudinary rows still need it.
export function getCompatibleVideoUrl(url?: string | null): string {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";

  const match = trimmed.match(CLOUDINARY_VIDEO_REGEX);
  if (!match) return trimmed;

  const prefix = match[1];
  let rest = match[2];
  if (!/(^|[\/,])vc_h264([\/,]|$)/.test(rest)) {
    const isMuted = /(^|[\/,])ac_none([\/,]|$)/.test(rest);
    rest = `${isMuted ? "f_mp4,vc_h264,q_auto" : "f_mp4,vc_h264,ac_aac,q_auto"}/${rest}`;
  }
  rest = rest.replace(/\.(mov|mp4|webm|avi|mkv|m4v)(\?.*)?$/i, ".mp4$2");
  return `${prefix}${rest}`;
}

// Poster: prefer the stored posterUrl (client-captured / backfill-extracted image on ImageKit).
// Legacy Cloudinary rows without a stored poster still derive the default frame.
export function getVideoPosterUrl(url?: string | null, posterUrl?: string | null): string | undefined {
  if (typeof posterUrl === "string" && posterUrl.trim()) {
    return getOptimizedImageUrl(posterUrl, undefined, "thumb");
  }
  if (!url || typeof url !== "string") return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  const match = trimmed.match(CLOUDINARY_VIDEO_REGEX);
  if (!match) return undefined;

  const prefix = match[1];
  let rest = match[2];
  const versionIdx = rest.search(/(?:^|\/)v\d+\//);
  if (versionIdx > 0) {
    rest = rest.slice(versionIdx + 1);
  } else if (versionIdx === -1 && /^[^/]*[,_]/.test(rest) && rest.includes("/")) {
    rest = rest.slice(rest.indexOf("/") + 1);
  }
  rest = rest.replace(/\.(mov|mp4|webm|avi|mkv|m4v)(\?.*)?$/i, ".jpg$2");
  const posterParts = [
    ...(isCompactMobileViewport() ? ["w_720", "c_limit"] : []),
    "so_0",
    "f_jpg",
    "q_auto:eco",
  ];
  return `${prefix}${posterParts.join(",")}/${rest}`;
}

export { IMAGE_EXT_REGEX };
