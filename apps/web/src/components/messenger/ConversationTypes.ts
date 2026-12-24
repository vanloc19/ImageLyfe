import type { User } from "@/types/User";
import type { GroupConversation } from "@/services/GroupService";
import type { NoteItem } from "@/services/NoteService";

export type UserWithStory = User & {
  hasStory?: boolean;
  hasViewedStories?: boolean;
  isSelf?: boolean;
};

export type ConversationListProps = {
  availableUsers: UserWithStory[];
  selectedUser: User | null;
  setSelectedUser: (user: User) => void;
  setShowMainChat: (show: boolean) => void;
  userId: string;
  hasStory?: boolean;
  preview?: boolean;
  onClose?: () => void;
  groups?: GroupConversation[];
  selectedGroupId?: string | null;
  onSelectGroup?: (id: string) => void;
  onCreateGroup?: () => void;
  onNewMessage?: () => void;
  groupError?: string;
  ownNote?: NoteItem | null;
  peerNotes?: NoteItem[];
  onClickOwnNote?: () => void;
  onClickPeerNote?: (note: NoteItem) => void;
};

export interface ExtendedUser extends User {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: number;
  bio: string;
  followers: string[];
  following: string[];
  isPrivate: boolean;
  authType: string;
  createdAt: string;
  updatedAt: string;
  isOnline?: boolean;
  hasStory?: boolean;
  hasViewedStories?: boolean;
  className?: string;
}
