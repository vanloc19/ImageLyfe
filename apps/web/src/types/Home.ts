export interface Author {
  _id: string;
  username: string;
  fullName: string;
  profilePicture: string;
  checkMark: boolean;
}

export interface TaggedUser {
  _id: string;
  username: string;
  fullName?: string;
  profilePicture?: string;
  checkMark?: boolean;
}

export interface PostMediaItem {
  url: string;
  posterUrl?: string;
  publicId?: string;
  provider?: string | null;
  storageKey?: string | null;
  type: "image" | "video";
}

export interface SharedBy {
  _id: string;
  username: string;
  fullName?: string;
  profilePicture?: string;
  caption: string;
  createdAt: string;
}

export interface Post {
  sharedBy?: SharedBy;
  likes: number;
  _id: string;
  caption: string;
  fileUrl: string;
  posterUrl?: string;
  provider?: string | null;
  filePublicId: string;
  type: "image" | "video";
  media?: PostMediaItem[];
  music?: { nameMusic: string; author: string; image: string; url: string; duration?: number } | null;
  author: Author;
  taggedUsers?: TaggedUser[];
  createdAt: string; // ISO date string
  updatedAt: string;
  __v: number;
  comments: Comment[];
  // likes: string[];
  hideLikes?: boolean;
  commentsDisabled?: boolean;
  isLiked: boolean;
  isBookmarked: boolean;
  totalLikes: number;
  totalComments: number;
  isLike?: boolean;
  hasStories?: boolean;
  hasViewedStories?: boolean;
}
