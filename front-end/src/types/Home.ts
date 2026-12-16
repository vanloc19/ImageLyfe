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
  type: "image" | "video";
}

export interface Post {
  likes: number;
  _id: string;
  caption: string;
  fileUrl: string;
  posterUrl?: string;
  filePublicId: string;
  type: "image" | "video";
  media?: PostMediaItem[];
  author: Author;
  taggedUsers?: TaggedUser[];
  createdAt: string; // ISO date string
  updatedAt: string;
  __v: number;
  comments: Comment[];
  // likes: string[];
  isLiked: boolean;
  isBookmarked: boolean;
  totalLikes: number;
  totalComments: number;
  isLike?: boolean;
  hasStories?: boolean;
  hasViewedStories?: boolean;
}
