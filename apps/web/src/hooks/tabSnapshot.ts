// Static copies of visited mobile tabs, shown while swiping towards them.
import { TAB_PREVIEW_EVENT } from "@/components/common/TabLivePreview";
import { getReelVideoMedia } from "@/components/reels/ReelHelpers";
import type { ReelPost } from "@/components/reels/ReelTypes";
import { peekWarmExplore } from "@/utils/exploreWarm";
import { readSWR } from "@/utils/fastCache";
import { getOptimizedImageUrl, getVideoPosterUrl } from "@/utils/mediaUrl";

type Snapshot = {
  node: HTMLElement;
  scrollY: number;
  scrolls: Array<[number, number, number]>;
};

const snapshots = new Map<number, Snapshot>();

// Attributes that global CSS or the swipe hook treat as "this page is live".
const LIVE_ATTRS = [
  "id",
  "role",
  "data-reels-immersive",
  "data-reels-overlay",
  "data-messenger-chat-open",
];

function freezeVideo(video: HTMLVideoElement): HTMLElement {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  let drawn = false;
  if (canvas.width && canvas.height && video.readyState >= 2) {
    try {
      canvas.getContext("2d")?.drawImage(video, 0, 0);
      drawn = true;
    } catch {
      // Fall back to the poster
    }
  }
  const frozen: HTMLElement = drawn ? canvas : document.createElement("img");
  if (!drawn && video.poster) (frozen as HTMLImageElement).src = video.poster;
  frozen.className = video.className;
  frozen.style.cssText = video.style.cssText;
  frozen.style.width = `${video.clientWidth}px`;
  frozen.style.height = `${video.clientHeight}px`;
  frozen.style.objectFit = window.getComputedStyle(video).objectFit;
  return frozen;
}

export function captureTabSnapshot(tabIdx: number, source: HTMLElement): void {
  const node = source.cloneNode(true) as HTMLElement;
  const originals = source.querySelectorAll<HTMLElement>("*");
  const copies = node.querySelectorAll<HTMLElement>("*");
  const scrolls: Snapshot["scrolls"] = [];
  originals.forEach((el, i) => {
    if (el.scrollTop || el.scrollLeft) scrolls.push([i, el.scrollTop, el.scrollLeft]);
  });
  // Indexes stay aligned because nodes are only replaced one-for-one below.
  originals.forEach((el, i) => {
    if (el instanceof HTMLVideoElement) copies[i].replaceWith(freezeVideo(el));
    else if (el instanceof HTMLAudioElement || el instanceof HTMLIFrameElement) {
      copies[i].replaceWith(document.createElement("span"));
    }
  });
  [node, ...Array.from(node.querySelectorAll<HTMLElement>("*"))].forEach((el) => {
    LIVE_ATTRS.forEach((attr) => el.removeAttribute(attr));
  });
  node.style.transform = "";
  node.style.transition = "";
  node.style.willChange = "";
  snapshots.set(tabIdx, { node, scrollY: window.scrollY, scrolls });
}

/** Reels not visited yet: show the first boot-warmed reel instead of a spinner. */
function mountWarmReel(host: HTMLElement): boolean {
  const reel = readSWR<{ reels: ReelPost[] }>("reels:latest", 600_000)?.data.reels[0];
  if (!reel) return false;
  const video = getReelVideoMedia(reel);
  const poster = getVideoPosterUrl(video?.url || reel.fileUrl, video?.posterUrl || reel.posterUrl);
  if (!poster) return false;
  const frame = document.createElement("div");
  frame.style.cssText = "position:absolute;inset:0;background:#000;color:#f5f5f5";
  const img = document.createElement("img");
  img.src = poster;
  img.alt = "";
  img.style.cssText = "width:100%;height:100%;object-fit:cover";
  const meta = document.createElement("div");
  meta.style.cssText =
    "position:absolute;left:14px;right:76px;bottom:calc(84px + env(safe-area-inset-bottom,0px));font-size:14px;text-shadow:0 1px 3px rgba(0,0,0,.8)";
  const name = document.createElement("strong");
  name.textContent = reel.author?.username || "";
  const caption = document.createElement("div");
  caption.textContent = reel.caption || "";
  caption.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
  meta.append(name, caption);
  frame.append(img, meta);
  host.appendChild(frame);
  return true;
}

type GridPost = {
  fileUrl?: string;
  type?: string;
  media?: { url?: string; type?: string; posterUrl?: string }[];
};

function el(tag: string, css: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.style.cssText = css;
  if (text) node.textContent = text;
  return node;
}

function grid(posts: GridPost[], ratio: string): HTMLElement {
  const node = el("div", "display:grid;grid-template-columns:repeat(3,1fr);gap:1px");
  posts.slice(0, 15).forEach((post) => {
    const media = post.media?.[0];
    const url = media?.url || post.fileUrl;
    const img = el("img", `width:100%;aspect-ratio:${ratio};object-fit:cover;background:rgba(128,128,128,.2)`) as HTMLImageElement;
    if (url) {
      const isVideo = media ? media.type === "video" : post.type === "video";
      img.src = (isVideo ? getVideoPosterUrl(url, media?.posterUrl) : getOptimizedImageUrl(url, undefined, "thumb")) || "";
    }
    node.appendChild(img);
  });
  return node;
}

function mountWarmExplore(host: HTMLElement): boolean {
  const posts = peekWarmExplore()?.data.posts;
  if (!posts?.length) return false;
  const frame = el("div", "padding-top:env(safe-area-inset-top,0px)");
  frame.append(
    el("div", "margin:8px 12px;padding:9px 14px;border-radius:10px;background:rgba(128,128,128,.18);opacity:.7;font-size:14px", "Tìm kiếm"),
    grid(posts, "3/4"),
  );
  host.appendChild(frame);
  return true;
}

// Keyed by tab index; Messages and Profile are rendered by TabLivePreview.
const WARM_PREVIEWS: Record<number, (host: HTMLElement) => boolean> = {
  1: mountWarmReel,
  3: mountWarmExplore,
};

/** Puts the saved copy into `host`; returns false when there is nothing to show. */
export function mountTabSnapshot(tabIdx: number, host: HTMLElement): boolean {
  const snapshot = snapshots.get(tabIdx);
  host.replaceChildren();
  // null clears the live preview whenever a static copy is shown instead.
  window.dispatchEvent(new CustomEvent(TAB_PREVIEW_EVENT, { detail: snapshot ? null : tabIdx }));
  if (!snapshot) return WARM_PREVIEWS[tabIdx]?.(host) ?? false;
  snapshot.node.style.marginTop = `${-snapshot.scrollY}px`;
  host.appendChild(snapshot.node);
  const all = snapshot.node.querySelectorAll<HTMLElement>("*");
  snapshot.scrolls.forEach(([i, top, left]) => {
    if (!all[i]) return;
    all[i].scrollTop = top;
    all[i].scrollLeft = left;
  });
  return true;
}
