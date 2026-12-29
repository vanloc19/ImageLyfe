import type { StoryMusicInfo } from "@/types/Story";

export interface Author {
  _id: string;
  username: string;
  profilePicture?: string;
  checkMark?: boolean;
}

export interface Story {
  _id: string;
  mediaUrl: string;
  posterUrl?: string | null;
  mediaType: "image" | "video";
  audioUrl?: string;
  audioStart?: number;
  createdAt: string;
  expiresAt?: string;
  audioDuration?: number;
  videoDuration?: number;
  muteOriginalAudio?: boolean;
  musicInfo?: StoryMusicInfo | null;
  showMusicCard?: boolean;
  captionPos?: { x: number; y: number } | null;
  caption?: string;
  hasAudio?: boolean;
}

export interface Viewer {
  _id: string;
  username: string;
  fullName: string;
  profilePicture?: string;
  viewedAt: string;
}

export interface AuthorPreview {
  author: Author;
  story: Story;
}

export interface StoryAuthorCarouselItem {
  author: Author;
  coverUrl?: string;
  mediaType?: "image" | "video";
  createdAt?: string;
  expiresAt?: string;
  allViewed?: boolean;
}

export function shouldMuteStoryVideo(
  story: Pick<Story, "audioUrl" | "muteOriginalAudio">,
  muted: boolean,
): boolean {
  return muted || (Boolean(story.audioUrl) && story.muteOriginalAudio !== false);
}

export function selectStoryAudio(
  active: HTMLAudioElement | null,
  standby: HTMLAudioElement | null,
  url: string | undefined,
  canPromote: boolean,
) {
  return canPromote && url && standby?.dataset.preloadSrc === url && !standby.error
    ? standby
    : active;
}

export function getStoryMediaFit(
  width: number,
  height: number,
  isMobileViewport: boolean,
): "object-contain" | "object-cover" {
  if (!width || !height) return "object-cover";
  const ratio = width / height;
  // Mobile portrait Story media fills the whole screen like Facebook;
  // landscape/square media stays contained so nothing important is cropped.
  if (isMobileViewport) return ratio < 1 ? "object-cover" : "object-contain";
  return ratio > 0.85 ? "object-contain" : "object-cover";
}
