import type { Post } from "@/types/Home";

export type FallbackAudioTrack = {
  url: string;
  title: string;
  author: string;
  image?: string;
};

export type ReelPost = Post & {
  isFollowing?: boolean;
  hasNativeAudio?: boolean;
  fallbackAudio?: FallbackAudioTrack | null;
};

export interface ReplyData {
  commentId: string;
  username: string;
  fullname?: string;
}

export type ReelsViewportSnapshot = {
  seed: number;
  reels: ReelPost[];
  activeIndex: number;
  activeReelId: string;
  page: number;
  hasMore: boolean;
  followingMap: Record<string, boolean>;
  pendingRestore: boolean;
};
