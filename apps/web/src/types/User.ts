export interface GetUserResponse {
  success: boolean;
  user: User;
  message?: string;

}

export interface User {
  id: string;
  _id: string;
  username: string ;
  fullName: string;
  email: string;
  phoneNumber: number | string;
  profilePicture: string;
  bio: string;
  website?: string;
  gender?: "male" | "female" | "custom" | "prefer_not_to_say";
  showThreadsBadge?: boolean;
  showActivityStatus?: boolean;
  notificationPreferences?: {
    pauseAll?: boolean;
    likes?: boolean;
    comments?: boolean;
    follows?: boolean;
    messages?: boolean;
  };
  language?: "vi" | "en";
  followers: string[];
  following: string[];
  isPrivate: boolean;
  authType: string;
  createdAt: string;
  updatedAt: string;
  posts?: string[];
  checkMark: boolean;
  currentUserId?: string;
  isFollowing?: boolean;
  followersCount?: number;
  followingCount?: number;
  lastActive?: number | string | null;
  lastOnline?: number | string | null;
  lastActiveTime?: string;
  lastOnlineTime?: string;
  hasStories?: boolean;
  hasViewedStories?: boolean;
  isSelf?: boolean;
}

export type CallRecord = {
  id: string;
  type: 'audio' | 'video';
  status: 'completed' | 'missed' | 'declined' | 'cancelled';
  durationSeconds: number;
};

export type StoryReplyMeta = {
  storyId?: string;
  authorId?: string;
  authorUsername?: string;
  reaction?: boolean;
};

export interface Message {
  clientMessageId?: string;
  call?: CallRecord;
  storyReply?: StoryReplyMeta | null;
  id: string;
  _id: string;
  content: string;
  senderId: string;
  sender?: User;
  receiverId: string;
  receiver?: User;
  read: boolean;
  createdAt: string;
  updatedAt: string;
  message: string;
  replyTo?: string | null;
  mediaUrl?: string;
  posterUrl?: string | null;
  mediaType?: "image" | "video" | "audio" | "file";
  fileName?: string;
  isOwnMessage?: boolean;
  tempId?: string; // Add this line for optimistic update and deduplication
  clientKey?: string;
  pendingUpload?: boolean;
  mediaWidth?: number;
  mediaHeight?: number;
  type?: "user" | "system";
  isRecalled?: boolean;
  recalledAt?: string | null;
}

export interface UploadAvatarResponse {
  success: boolean;
  message: string;
  profilePicture: string;
  user?: User;
}

export interface DeleteAvatarResponse {
  success: boolean;
  message: string;
  profilePicture?: string;
  user?: User;
}

export interface UpdateProfilePayload {
  username?: string;
  fullName?: string;
  bio?: string;
  website?: string;
  gender?: "male" | "female" | "custom" | "prefer_not_to_say";
  email?: string;
  phoneNumber?: string;
  isPrivate?: boolean;
  showThreadsBadge?: boolean;
  showActivityStatus?: boolean;
  notificationPreferences?: {
    pauseAll?: boolean;
    likes?: boolean;
    comments?: boolean;
    follows?: boolean;
    messages?: boolean;
  };
  language?: "vi" | "en";
}

export interface UpdateProfileResponse {
  success: boolean;
  message: string;
  user: User;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface ChangePasswordResponse {
  success: boolean;
  message: string;
}

export interface UpdateBioResponse {
  success: boolean;
  message: string;
  user: {
    _id: string;
    username: string;
    bio: string;
    profilePicture?: string;
  };
}

export interface SuggestedUser {
  _id: string;
  username: string;
  profilePicture?: string;
  checkMark: boolean;
  // thêm các trường khác nếu cần
}

export interface SuggestUsersResponse {
  success: boolean;
  users: SuggestedUser[];
}