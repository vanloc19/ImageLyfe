// Định nghĩa lại kiểu dữ liệu cho state.stories
export interface StoryMusicTrack {
  _id: string;
  author: string;
  nameMusic: string;
  image: string;
  media: string;
  duration?: number | null;
  start?: number;
  end?: number | null;
}

export interface StoryMusicInfo {
  _id?: string;
  nameMusic?: string | null;
  author?: string | null;
  image?: string | null;
}

export interface Story {
  _id: string;
  author: {
    _id: string;
    username: string;
    profilePicture?: string;
    checkMark?: boolean;
  };
  media?: string;
  posterUrl?: string | null;
  mediaType?: string;
  audio?: string;
  audioStart?: number;
  audioDuration?: number;
  videoDuration?: number; // Thêm dòng này để hỗ trợ video thường
  muteOriginalAudio?: boolean;
  musicInfo?: StoryMusicInfo | null;
  showMusicCard?: boolean;
  captionPos?: { x: number; y: number } | null;
  caption?: string;
  createdAt?: string;
  expiresAt?: string;
  hasViewed?: boolean;
}

export interface GroupedStory {
  author: {
    _id: string;
    username: string;
    profilePicture?: string;
    checkMark?: boolean;
  };
  stories: Story[];
  allViewed?: boolean;
}

export interface StoryState {
  stories: GroupedStory[];
  loading: boolean;
  error: string | null;
  currentUserStories: Story[];
  isPlaying: boolean;
  isMuted: boolean;
}

export const initialState: StoryState = {
  stories: [],
  loading: false,
  error: null,
  currentUserStories: [],
  isPlaying: true,
  isMuted: false,
};