// @/store/story.ts

import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { getStoryHome } from "@/services/HomeService";
import { getStoriesByUser } from "@/services/StoryService";
import { socketService } from "@/libs/SocketClient";
import { initialState, Story, GroupedStory } from "@/types/Story";

// Thunk async để lấy stories từ API
export const fetchStoryHome = createAsyncThunk(
  "story/fetchStoryHome",
  async (_, { rejectWithValue }) => {
    try {
      const stories: Story[] = await getStoryHome();
      // Group stories by author._id
      const grouped: Record<string, Story[]> = {};
      stories.forEach((story) => {
        const authorId = story.author._id;
        if (!grouped[authorId]) {
          grouped[authorId] = [];
        }
        grouped[authorId].push(story);
      });
      // Convert to array: each item is { author, stories: [...], allViewed }
      const result: GroupedStory[] = Object.values(grouped).map((storyArr) => ({
        author: storyArr[0].author,
        stories: storyArr,
        allViewed:
          storyArr.length > 0 && storyArr.every((s) => Boolean(s.hasViewed)),
      }));
      return result;
    } catch (error: unknown) {
      let errorMessage = "Đã xảy ra lỗi";
      if (error instanceof Error) {
        errorMessage = error.message;
      }
      return rejectWithValue(errorMessage);
    }
  }
);

// Thunk async để lấy stories của 1 user (dùng cho xem story cá nhân)
export const getStoryById = createAsyncThunk(
  "story/getStoryById",
  async (userIdOrUsername: string, { rejectWithValue }) => {
    try {
      const stories: Story[] = await getStoriesByUser(userIdOrUsername);
      return stories;
    } catch (error: unknown) {
      let errorMessage = "Đã xảy ra lỗi";
      if (error instanceof Error) {
        errorMessage = error.message;
      }
      return rejectWithValue(errorMessage);
    }
  }
);

// Tạo slice
export const storySlice = createSlice({
  name: "story",
  initialState: {
    ...initialState,
    currentUserStories: [] as Story[], // stories của user đang xem
    isPlaying: true,
    isMuted: false,
    viewedStoryIds: {} as Record<string, boolean>,
    viewedAuthorIds: {} as Record<string, boolean>,
    storyViewers: {} as Record<string, Array<{ _id: string; username: string; fullName: string; profilePicture?: string; viewedAt: string }>>,
  },
  reducers: {
    // Action để reset lại state nếu cần
    clearStories: (state) => {
      state.stories = [];
      state.error = null;
      state.loading = false;
      state.currentUserStories = [];
      state.isPlaying = true;
      state.isMuted = false;
      state.viewedStoryIds = {};
      state.viewedAuthorIds = {};
    },
    markStorySlideViewed: (
      state,
      action: {
        payload: {
          storyId: string;
          authorId: string;
          totalAuthorStoryIds?: string[];
        };
      }
    ) => {
      const { storyId, authorId, totalAuthorStoryIds } = action.payload;
      if (storyId) {
        state.viewedStoryIds[storyId] = true;
      }
      if (!authorId) return;

      const group = state.stories.find((g) => g.author._id === authorId);
      if (group) {
        group.stories = group.stories.map((s) =>
          s._id === storyId ? { ...s, hasViewed: true } : s
        );
      }

      const idsToCheck =
        totalAuthorStoryIds && totalAuthorStoryIds.length > 0
          ? totalAuthorStoryIds
          : group?.stories.map((s) => s._id) || [];

      if (idsToCheck.length > 0) {
        const allSeen = idsToCheck.every((id) => Boolean(state.viewedStoryIds[id]));
        state.viewedAuthorIds[authorId] = allSeen;
        if (group) {
          group.allViewed = allSeen;
        }
      } else {
        state.viewedAuthorIds[authorId] = true;
      }
    },
    setIsPlaying: (state, action) => {
      state.isPlaying = action.payload;
    },
    setIsMuted: (state, action) => {
      state.isMuted = action.payload;
    },
    setCurrentUserStories: (state, action) => {
      state.currentUserStories = action.payload;
    },
    setStoryViewers: (state, action) => {
      // action.payload: { storyId, viewers }
      const { storyId, viewers } = action.payload;
      state.storyViewers[storyId] = viewers;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchStoryHome.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchStoryHome.fulfilled, (state, action) => {
        state.loading = false;
        state.stories = action.payload;
        action.payload.forEach((group) => {
          group.stories.forEach((s) => {
            if (s.hasViewed) {
              state.viewedStoryIds[s._id] = true;
            }
          });
          if (group.author?._id) {
            state.viewedAuthorIds[group.author._id] = Boolean(
              group.allViewed ||
                (group.stories.length > 0 &&
                  group.stories.every(
                    (s) => Boolean(s.hasViewed || state.viewedStoryIds[s._id])
                  ))
            );
          }
        });
      })
      .addCase(fetchStoryHome.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })
      .addCase(getStoryById.pending, (state) => {
        state.loading = true;
        state.error = null;
        state.currentUserStories = [];
      })
      .addCase(getStoryById.fulfilled, (state, action) => {
        state.loading = false;
        state.currentUserStories = action.payload;
        action.payload.forEach((s) => {
          if (s.hasViewed) {
            state.viewedStoryIds[s._id] = true;
          }
        });
        if (action.payload.length > 0 && action.payload[0]?.author?._id) {
          const aid = action.payload[0].author._id;
          state.viewedAuthorIds[aid] = action.payload.every((s) =>
            Boolean(s.hasViewed || state.viewedStoryIds[s._id])
          );
        }
      })
      .addCase(getStoryById.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
        state.currentUserStories = [];
      });
  },
});

// Export reducer và actions
export const { clearStories, markStorySlideViewed, setIsPlaying, setIsMuted, setCurrentUserStories, setStoryViewers } = storySlice.actions;

// Lắng nghe realtime story:viewed từ socket và dispatch vào store
import type { AppDispatch } from "./index"; // Add this import at the top if not present

export const listenStoryViewedSocket = () => (dispatch: AppDispatch) => {
  socketService.onStoryViewed(({ storyId, viewers }) => {
    dispatch(setStoryViewers({ storyId, viewers }));
  });
};

export default storySlice.reducer;
