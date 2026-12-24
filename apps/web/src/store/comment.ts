import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { getCommentsForItem, CommentableItemType } from "@/services/PostService";
import { socketService } from "@/libs/SocketClient";
import { getSessionUserId } from "@/utils/authSession";

export interface Comment {
  _id: string;
  author: {
    _id: string;
    username: string;
    profilePicture?: string;
    fullname?: string;
    fullName?: string;
    isVerified?: boolean;
    checkMark?: boolean;
  };
  text: string;
  post?: string;
  reels?: string;
  parentId?: string | null;
  createdAt: string;
  updatedAt?: string;
  likes?: string[] | number;
  replies: Comment[];
  likeCount?: number;
  isLiked?: boolean;
  isReply?: boolean;
  isOwnComment?: boolean;
  reactions?: {
    [key: string]: {
      users: string[];
      count: number;
    };
  };
}

export interface CommentMetrics {
  totalComments: number;
  totalTopLevel?: number;
  totalReplies: number;
  totalLikes: number;
  hasMore: boolean;
  focusedCommentFound?: boolean;
}

export interface CommentState {
  commentsByItem: Record<string, Comment[]>;
  loading: Record<string, boolean>;
  loadingMore: Record<string, boolean>;
  error: Record<string, string | null>;
  metrics: Record<string, CommentMetrics>;
  typingUsers: Record<
    string,
    Array<{
      id: string;
      username: string;
      profilePicture?: string;
    }>
  >;
  activeItem: {
    id: string;
    type: CommentableItemType;
  } | null;
}

const initialState: CommentState = {
  commentsByItem: {},
  loading: {},
  loadingMore: {},
  error: {},
  metrics: {},
  typingUsers: {},
  activeItem: null,
};

export const fetchComments = createAsyncThunk(
  "comments/fetchComments",
  async ({
    itemId,
    itemType,
    limit = 15,
    focusCommentId,
  }: {
    itemId: string;
    itemType: CommentableItemType;
    limit?: number;
    focusCommentId?: string;
  }) => {
    const response = await getCommentsForItem(
      itemId,
      itemType,
      limit,
      0,
      focusCommentId
    );
    return { itemId, response };
  }
);

export const addComment = createAsyncThunk(
  "comments/addComment",
  async (
    {
      itemId,
      itemType,
      text,
      parentId,
    }: {
      itemId: string;
      itemType: CommentableItemType;
      text: string;
      parentId?: string;
    },
    { getState }
  ) => {
    const state = getState() as { auth?: { user?: { _id?: string } } };
    let userId = state.auth?.user?._id;
    if (!userId && typeof window !== "undefined") {
      userId = getSessionUserId() ?? undefined;
    }
    if (!userId) throw new Error("User not authenticated");
    const socketItemType: "post" | "reel" = itemType === "reel" ? "reel" : "post";
    const payload: {
      authorId: string;
      itemId: string;
      itemType: "post" | "reel";
      text: string;
      parentId?: string;
    } = {
      authorId: userId,
      itemId,
      itemType: socketItemType,
      text,
    };
    if (parentId) payload.parentId = parentId;
    socketService.emitCommentCreate(payload);
    return { itemId };
  }
);

export const startTyping = createAsyncThunk(
  "comments/startTyping",
  async ({
    itemId,
    itemType,
    user,
  }: {
    itemId: string;
    itemType: "post" | "reel";
    user: { id: string; username: string; profilePicture?: string };
  }) => {
    socketService.emitCommentTyping({ itemId, itemType, user });
    return { itemId, user };
  }
);

export const stopTyping = createAsyncThunk(
  "comments/stopTyping",
  async ({
    itemId,
    itemType,
    userId,
  }: {
    itemId: string;
    itemType: "post" | "reel";
    userId: string;
  }) => {
    socketService.emitCommentStopTyping({ itemId, itemType, userId });
    return { itemId, userId };
  }
);

export const reactToComment = createAsyncThunk(
  "comments/reactToComment",
  async ({
    commentId,
    reaction,
    user,
  }: {
    commentId: string;
    reaction: string;
    user: { id: string; username: string; profilePicture?: string };
  }) => {
    socketService.emitCommentReact({ commentId, reaction, user });
    return { commentId, reaction, user };
  }
);

export const loadMoreComments = createAsyncThunk(
  "comments/loadMoreComments",
  async (
    {
      itemId,
      itemType,
      limit = 15,
    }: {
      itemId: string;
      itemType: CommentableItemType;
      limit?: number;
    },
    { getState }
  ) => {
    const state = getState() as { comments: CommentState };
    const currentComments = state.comments.commentsByItem[itemId] || [];
    const skip = currentComments.length;
    const response = await getCommentsForItem(itemId, itemType, limit, skip);
    return { itemId, response };
  }
);

function getLikeNumeric(c: Comment): number {
  if (typeof c.likeCount === "number") return c.likeCount;
  if (typeof c.likes === "number") return c.likes;
  if (Array.isArray(c.likes)) return c.likes.length;
  return 0;
}

const commentSlice = createSlice({
  name: "comments",
  initialState,
  reducers: {
    setActiveItem: (
      state,
      action: PayloadAction<{ id: string; type: CommentableItemType }>
    ) => {
      const { id, type } = action.payload;
      if (state.activeItem) {
        if (state.activeItem.type === "reel") {
          socketService.leaveReelRoom(state.activeItem.id);
        } else {
          socketService.leavePostRoom(state.activeItem.id);
        }
      }
      if (type === "reel") {
        socketService.joinReelRoom(id);
      } else {
        socketService.joinPostRoom(id);
      }
      state.activeItem = { id, type };
    },
    clearActiveItem: (state) => {
      if (state.activeItem) {
        if (state.activeItem.type === "reel") {
          socketService.leaveReelRoom(state.activeItem.id);
        } else {
          socketService.leavePostRoom(state.activeItem.id);
        }
      }
      state.activeItem = null;
    },
    handleSocketCommentCreated: (
      state,
      action: PayloadAction<{
        itemId: string;
        itemType?: "post" | "reel";
        comment: Comment;
        currentUserId?: string;
        totalComments?: number;
      }>
    ) => {
      const { itemId, comment: newComment, currentUserId, totalComments } =
        action.payload;
      if (!state.commentsByItem[itemId]) {
        state.commentsByItem[itemId] = [];
      }

      const hydrated: Comment = {
        ...newComment,
        isOwnComment:
          Boolean(currentUserId) &&
          String(newComment.author?._id) === String(currentUserId),
        replies: Array.isArray(newComment.replies) ? newComment.replies : [],
      };

      if (hydrated.parentId) {
        const findAndAddReply = (comments: Comment[]): boolean => {
          for (const comment of comments) {
            if (String(comment._id) === String(hydrated.parentId)) {
              if (!comment.replies) comment.replies = [];
              if (
                !comment.replies.some(
                  (r) => String(r._id) === String(hydrated._id)
                )
              ) {
                comment.replies.push({
                  ...hydrated,
                  isReply: true,
                  replies: [],
                });
              }
              return true;
            }
            if (comment.replies?.length > 0 && findAndAddReply(comment.replies)) {
              return true;
            }
          }
          return false;
        };

        const attached = findAndAddReply(state.commentsByItem[itemId]);
        if (
          !attached &&
          !state.commentsByItem[itemId].some(
            (c) => String(c._id) === String(hydrated._id)
          )
        ) {
          state.commentsByItem[itemId].unshift({
            ...hydrated,
            isReply: false,
          });
        }
      } else {
        if (
          !state.commentsByItem[itemId].some(
            (c) => String(c._id) === String(hydrated._id)
          )
        ) {
          state.commentsByItem[itemId].unshift({
            ...hydrated,
            isReply: false,
          });
        }
      }

      if (state.metrics[itemId]) {
        if (typeof totalComments === "number") {
          state.metrics[itemId].totalComments = totalComments;
        } else {
          state.metrics[itemId].totalComments =
            (state.metrics[itemId].totalComments || 0) + 1;
        }
      }
    },
    toggleCommentLikeOptimistic: (
      state,
      action: PayloadAction<{ itemId: string; commentId: string }>
    ) => {
      const { itemId, commentId } = action.payload;
      const list = state.commentsByItem[itemId];
      if (!list) return;

      const updateLike = (comments: Comment[]): boolean => {
        for (const comment of comments) {
          if (String(comment._id) === String(commentId)) {
            const currentlyLiked = Boolean(comment.isLiked);
            const currentCount = getLikeNumeric(comment);
            comment.isLiked = !currentlyLiked;
            const nextCount = currentlyLiked
              ? Math.max(0, currentCount - 1)
              : currentCount + 1;
            comment.likeCount = nextCount;
            comment.likes = nextCount;
            return true;
          }
          if (comment.replies?.length > 0 && updateLike(comment.replies)) {
            return true;
          }
        }
        return false;
      };
      updateLike(list);
    },
    handleSocketCommentLiked: (
      state,
      action: PayloadAction<{
        itemId: string;
        commentId: string;
        userId: string;
        currentUserId?: string;
        isLiked: boolean;
        likeCount: number;
      }>
    ) => {
      const { itemId, commentId, userId, currentUserId, isLiked, likeCount } =
        action.payload;
      const list = state.commentsByItem[itemId];
      if (!list) return;

      const applyLike = (comments: Comment[]): boolean => {
        for (const comment of comments) {
          if (String(comment._id) === String(commentId)) {
            comment.likeCount = likeCount;
            comment.likes = likeCount;
            if (currentUserId && String(userId) === String(currentUserId)) {
              comment.isLiked = isLiked;
            }
            return true;
          }
          if (comment.replies?.length > 0 && applyLike(comment.replies)) {
            return true;
          }
        }
        return false;
      };
      applyLike(list);
    },
    handleSocketCommentEdited: (
      state,
      action: PayloadAction<{
        commentId: string;
        newText: string;
        itemId: string;
      }>
    ) => {
      const { commentId, newText, itemId } = action.payload;
      if (state.commentsByItem[itemId]) {
        const updateComment = (comments: Comment[]) => {
          for (const comment of comments) {
            if (comment._id === commentId) {
              comment.text = newText;
              comment.updatedAt = new Date().toISOString();
              return true;
            }
            if (comment.replies.length > 0 && updateComment(comment.replies)) {
              return true;
            }
          }
          return false;
        };
        updateComment(state.commentsByItem[itemId]);
      }
    },
    handleSocketCommentDeleted: (
      state,
      action: PayloadAction<{
        commentId: string;
        itemId: string;
      }>
    ) => {
      const { commentId, itemId } = action.payload;
      if (state.commentsByItem[itemId]) {
        const removeComment = (comments: Comment[]): boolean => {
          for (let i = 0; i < comments.length; i++) {
            if (comments[i]._id === commentId) {
              comments.splice(i, 1);
              return true;
            }
            if (
              comments[i].replies.length > 0 &&
              removeComment(comments[i].replies)
            ) {
              return true;
            }
          }
          return false;
        };
        removeComment(state.commentsByItem[itemId]);
      }
    },
    handleSocketTyping: (
      state,
      action: PayloadAction<{
        itemId: string;
        user: { id: string; username: string; profilePicture?: string };
      }>
    ) => {
      const { itemId, user } = action.payload;
      if (!state.typingUsers[itemId]) {
        state.typingUsers[itemId] = [];
      }
      if (!state.typingUsers[itemId].find((u) => u.id === user.id)) {
        state.typingUsers[itemId].push(user);
      }
    },
    handleSocketStopTyping: (
      state,
      action: PayloadAction<{
        itemId: string;
        userId: string;
      }>
    ) => {
      const { itemId, userId } = action.payload;
      if (state.typingUsers[itemId]) {
        state.typingUsers[itemId] = state.typingUsers[itemId].filter(
          (user) => user.id !== userId
        );
      }
    },
    handleSocketCommentReacted: (
      state,
      action: PayloadAction<{
        commentId: string;
        reaction: string;
        user: { id: string; username: string; profilePicture?: string };
      }>
    ) => {
      const { commentId, reaction, user } = action.payload;
      Object.values(state.commentsByItem).forEach((comments) => {
        const updateReaction = (currentComments: Comment[]): boolean => {
          for (const comment of currentComments) {
            if (comment._id === commentId) {
              if (!comment.reactions) {
                comment.reactions = {};
              }
              if (!comment.reactions[reaction]) {
                comment.reactions[reaction] = { users: [], count: 0 };
              }
              const userIndex = comment.reactions[reaction].users.indexOf(
                user.id
              );
              if (userIndex === -1) {
                comment.reactions[reaction].users.push(user.id);
                comment.reactions[reaction].count++;
              } else {
                comment.reactions[reaction].users.splice(userIndex, 1);
                comment.reactions[reaction].count--;
              }
              return true;
            }
            if (
              comment.replies.length > 0 &&
              updateReaction(comment.replies)
            ) {
              return true;
            }
          }
          return false;
        };
        updateReaction(comments);
      });
    },
    handleSocketCommentsUpdated: (
      state,
      action: PayloadAction<{
        comments: Comment[];
        metrics: CommentMetrics;
        itemId: string;
        itemType: string;
      }>
    ) => {
      const { itemId, comments, metrics } = action.payload;
      state.commentsByItem[itemId] = comments;
      state.metrics[itemId] = {
        ...metrics,
        totalComments: metrics.totalComments || 0,
      };
    },
    clearCommentsForItem: (state, action: PayloadAction<string>) => {
      const itemId = action.payload;
      delete state.commentsByItem[itemId];
      delete state.loading[itemId];
      delete state.loadingMore[itemId];
      delete state.error[itemId];
      delete state.metrics[itemId];
      delete state.typingUsers[itemId];
    },
    clearAllComments: (state) => {
      state.commentsByItem = {};
      state.loading = {};
      state.loadingMore = {};
      state.error = {};
      state.metrics = {};
      state.typingUsers = {};
      state.activeItem = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchComments.pending, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loading[itemId] = true;
        state.error[itemId] = null;
      })
      .addCase(fetchComments.fulfilled, (state, action) => {
        const { itemId, response } = action.payload;
        state.loading[itemId] = false;
        state.commentsByItem[itemId] = response.comments || [];
        state.metrics[itemId] = response.metrics;
      })
      .addCase(fetchComments.rejected, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loading[itemId] = false;
        state.error[itemId] =
          action.error.message || "Failed to fetch comments";
      })
      .addCase(addComment.pending, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loading[`add_${itemId}`] = true;
        state.error[`add_${itemId}`] = null;
      })
      .addCase(addComment.fulfilled, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loading[`add_${itemId}`] = false;
        state.error[`add_${itemId}`] = null;
      })
      .addCase(addComment.rejected, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loading[`add_${itemId}`] = false;
        state.error[`add_${itemId}`] =
          action.error.message || "Failed to add comment";
      })
      .addCase(loadMoreComments.pending, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loadingMore[itemId] = true;
        state.error[itemId] = null;
      })
      .addCase(loadMoreComments.fulfilled, (state, action) => {
        const { itemId, response } = action.payload;
        state.loadingMore[itemId] = false;
        const existing = state.commentsByItem[itemId] || [];
        const newComments = (response.comments || []).filter(
          (c: Comment) => !existing.some((e) => e._id === c._id)
        );
        state.commentsByItem[itemId] = [...existing, ...newComments];
        state.metrics[itemId] = response.metrics;
      })
      .addCase(loadMoreComments.rejected, (state, action) => {
        const itemId = action.meta.arg.itemId;
        state.loadingMore[itemId] = false;
        state.error[itemId] =
          action.error.message || "Failed to load more comments";
      });
  },
});

export const {
  setActiveItem,
  clearActiveItem,
  clearCommentsForItem,
  clearAllComments,
  handleSocketCommentCreated,
  toggleCommentLikeOptimistic,
  handleSocketCommentLiked,
  handleSocketCommentEdited,
  handleSocketCommentDeleted,
  handleSocketTyping,
  handleSocketStopTyping,
  handleSocketCommentReacted,
  handleSocketCommentsUpdated,
} = commentSlice.actions;

export default commentSlice.reducer;
