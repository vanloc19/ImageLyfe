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

export function getStoryMediaFit(
  width: number,
  height: number,
  isMobileViewport: boolean,
): "object-contain" | "object-cover" {
  if (!width || !height) return "object-cover";
  const ratio = width / height;
  if (isMobileViewport) {
    return ratio < 1 ? "object-cover" : "object-contain";
  }
  return ratio > 0.85 ? "object-contain" : "object-cover";
}
