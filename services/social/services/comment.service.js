import { Comment, Post, VirtualInteraction } from '@imagelyfe/db';
import { buildPostMatchQuery, getSeedCommentsSliceForPost, getSeedCommentSummaryForPost, getVirtualPostById, isVirtualCommentId, isVirtualPostId, ENGAGEMENT_POINTS } from '@imagelyfe/common';
import { getSocialIO } from "../sockets/socialIO.js";
import { createNotification } from "@imagelyfe/notification";
import { awardEngagementPoints } from "@imagelyfe/user";

const normalizeAuthor = (author) => {
  if (!author) return { _id: "", username: "nguoidung", checkMark: false };
  return {
    _id: author._id,
    username: author.username,
    fullname: author.fullName || author.fullname || author.username,
    fullName: author.fullName || author.fullname || author.username,
    profilePicture: author.profilePicture,
    isVerified: !!author.isVerified || !!author.checkMark,
    checkMark: !!author.checkMark,
  };
};

// Helper function để populate comment data
const populateCommentData = async (comment) => {
  const populated = await Comment.findById(comment._id)
    .populate("author", "username fullName profilePicture isVerified checkMark")
    .lean();

  if (!populated) return null;
  return {
    ...populated,
    author: normalizeAuthor(populated.author),
    likeCount: Array.isArray(populated.likes) ? populated.likes.length : 0,
    isLiked: false,
    replies: [],
  };
};

// Helper function để emit socket event
const emitSocketEvent = async (savedComment, itemId, itemType) => {
  try {
    const io = getSocialIO();
    if (!io) return;

    const populatedComment = await populateCommentData(savedComment);
    if (!populatedComment) return;

    const roomName = `${itemType}_${itemId}`;
    const { metrics } = await getCommentsListForItem(itemId, itemType, 1, null, 0);

    io.to(roomName).emit("comment:created", {
      itemId: String(itemId),
      itemType,
      comment: populatedComment,
      parentId: populatedComment.parentId ? String(populatedComment.parentId) : null,
      totalComments: metrics.totalComments,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Error emitting socket event:", error);
  }
};

async function assertCommentsEnabled(postId) {
  if (isVirtualPostId(postId)) return;
  if (await Post.exists({ _id: postId, commentsDisabled: true })) {
    throw new Error("Bài viết này đã tắt tính năng bình luận");
  }
}

// Hàm tạo comment mới cho Post (cả bài thật và bài ảo vpost_*)
export const createCommentForPost = async (authorId, postId, text) => {
  try {
    await assertCommentsEnabled(postId);
    const postValue = postId;
    const savedComment = await Comment.create({
      text: text.trim(),
      author: authorId,
      post: postValue,
      parentId: null,
    });

    if (savedComment) {
      await emitSocketEvent(savedComment, postId, "post");
      const scoreUpdates = [
        { userId: authorId, delta: ENGAGEMENT_POINTS.COMMENT_GIVEN },
      ];

      if (!isVirtualPostId(postId)) {
        const post = await Post.findById(postId).lean();
        if (post && post.author && post.author.toString() !== authorId.toString()) {
          scoreUpdates.push({
            userId: post.author,
            delta: ENGAGEMENT_POINTS.COMMENT_RECEIVED,
          });
          await createNotification({
            user: post.author,
            type: "comment",
            fromUser: authorId,
            post: postId,
            comment: savedComment._id,
            parentComment: null,
          });
        }
      }
      void awardEngagementPoints(scoreUpdates);
    }

    return savedComment;
  } catch (error) {
    console.error("Error creating comment for post:", error);
    throw error;
  }
};

// Hàm tạo comment mới cho Reel
export const createCommentForReel = async (authorId, reelId, text) => {
  try {
    const savedComment = await Comment.create({
      text: text.trim(),
      author: authorId,
      reels: reelId,
      parentId: null,
    });

    if (savedComment) {
      await emitSocketEvent(savedComment, reelId, "reel");
      void awardEngagementPoints([
        { userId: authorId, delta: ENGAGEMENT_POINTS.COMMENT_GIVEN },
      ]);
    }

    return savedComment;
  } catch (error) {
    console.error("Error creating comment for reel:", error);
    throw error;
  }
};

// Hàm tạo reply cho comment (hỗ trợ cả reply comment thật lẫn comment seed vcmt_*)
export const createReplyForComment = async (
  authorId,
  parentId,
  text,
  associatedItemId,
  itemType
) => {
  try {
    if (!["post", "reel"].includes(itemType)) {
      throw new Error('Invalid itemType. Must be "post" or "reel"');
    }

    if (itemType === "post") await assertCommentsEnabled(associatedItemId);

    const replyData = {
      text: text.trim(),
      author: authorId,
      parentId: parentId,
    };

    if (itemType === "post") {
      replyData.post = associatedItemId;
    } else if (itemType === "reel") {
      replyData.reels = associatedItemId;
    }

    const savedReply = await Comment.create(replyData);

    if (savedReply) {
      await emitSocketEvent(savedReply, associatedItemId, itemType);
      const scoreUpdates = [
        { userId: authorId, delta: ENGAGEMENT_POINTS.COMMENT_GIVEN },
      ];

      if (!isVirtualCommentId(String(parentId))) {
        const parentComment = await Comment.findById(parentId).lean();
        if (
          parentComment &&
          parentComment.author &&
          parentComment.author.toString() !== authorId.toString()
        ) {
          scoreUpdates.push({
            userId: parentComment.author,
            delta: ENGAGEMENT_POINTS.COMMENT_RECEIVED,
          });
          await createNotification({
            user: parentComment.author,
            type: "reply",
            fromUser: authorId,
            post:
              itemType === "post" && !isVirtualPostId(associatedItemId)
                ? associatedItemId
                : undefined,
            comment: savedReply._id,
            parentComment: parentId,
          });
        }
      }
      void awardEngagementPoints(scoreUpdates);
    }

    return savedReply;
  } catch (error) {
    console.error("Error creating reply for comment:", error);
    throw error;
  }
};

// Helper lấy danh sách comment cho một item (post/reel) với số lượng & phân trang chuẩn xác
export const getCommentsListForItem = async (
  itemId,
  itemType,
  limit = 15,
  loggedInUserId = null,
  skip = 0,
  focusCommentId = null
) => {
  const mappedField = itemType === "reel" ? "reels" : "post";
  const matchId = mappedField === "post" ? buildPostMatchQuery(itemId) : itemId;

  // Lấy context bài viết để sinh seed comments phù hợp ngữ cảnh
  let postContext = {};
  if (mappedField === "post") {
    if (isVirtualPostId(itemId)) {
      postContext = getVirtualPostById(itemId) || {};
    } else {
      postContext =
        (await Post.findById(itemId)
          .populate("author", "username fullName profilePicture checkMark")
          .lean()) || {};
    }
  }

  // 1. Lấy toàn bộ comments thật trong MongoDB
  const realComments = await Comment.find({ [mappedField]: matchId })
    .populate("author", "username fullName profilePicture isVerified checkMark")
    .lean();

  // 2. Lấy summary seed comments O(1) cho post
  const { seedTopCount, seedReplyCount } =
    mappedField === "post"
      ? getSeedCommentSummaryForPost(itemId, postContext)
      : { seedTopCount: 0, seedReplyCount: 0 };

  // Build map cho comment thật & gom replies cho comment thật hoặc comment ảo vcmt_*
  const commentMap = new Map();
  const realRepliesBySeedParentId = new Map();
  const topLevelReal = [];
  let totalLikes = 0;

  // Khởi tạo map cho tất cả comment thật
  const processedReal = realComments.map((c) => {
    const likesArr = Array.isArray(c.likes) ? c.likes : [];
    const likeCount = likesArr.length;
    const isLiked = loggedInUserId
      ? likesArr.some((uid) => uid.toString() === loggedInUserId.toString())
      : false;
    totalLikes += likeCount;

    const obj = {
      ...c,
      _id: c._id.toString(),
      parentId: c.parentId ? c.parentId.toString() : null,
      author: normalizeAuthor(c.author),
      likeCount,
      likes: likeCount,
      isLiked,
      isReal: true,
      isOwnComment:
        !!loggedInUserId &&
        c.author?._id?.toString() === loggedInUserId.toString(),
      replies: [],
    };
    commentMap.set(obj._id, obj);
    return obj;
  });

  // Gắn replies thật vào parent (parent có thể là comment thật hoặc seed comment vcmt_*)
  let realReplyCount = 0;
  for (const c of processedReal) {
    if (c.parentId) {
      realReplyCount++;
      if (isVirtualCommentId(c.parentId)) {
        if (!realRepliesBySeedParentId.has(c.parentId)) {
          realRepliesBySeedParentId.set(c.parentId, []);
        }
        realRepliesBySeedParentId.get(c.parentId).push(c);
      } else {
        const parent = commentMap.get(c.parentId);
        if (parent) {
          parent.replies.push(c);
        } else {
          topLevelReal.push(c);
        }
      }
    } else {
      topLevelReal.push(c);
    }
  }

  // Sắp xếp replies tăng dần theo thời gian (như ImageLyfe)
  const sortRepliesAsc = (replies) => {
    replies.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    replies.forEach((r) => {
      if (Array.isArray(r.replies) && r.replies.length > 0) {
        sortRepliesAsc(r.replies);
      }
    });
  };
  topLevelReal.forEach((c) => sortRepliesAsc(c.replies));

  const sortByCreatedAtDesc = (a, b) =>
    new Date(b.createdAt) - new Date(a.createdAt);

  const ownComments = topLevelReal
    .filter((c) => c.isOwnComment)
    .sort(sortByCreatedAtDesc);
  const otherRealComments = topLevelReal
    .filter((c) => !c.isOwnComment)
    .sort(sortByCreatedAtDesc);

  const orderedRealTop = [...ownComments, ...otherRealComments];

  // If deep-linking via notification (?focusCommentId=...), locate the root thread
  // (walking up nested parentId chains) and pin it to index 0 so it appears immediately on page 1
  const focusIdStr = focusCommentId ? String(focusCommentId).trim() : null;
  let focusedCommentFound = false;
  let pinnedSeedTopId = null;

  if (focusIdStr) {
    // Case 1: focusCommentId is a real DB comment or reply (any depth)
    if (commentMap.has(focusIdStr)) {
      let curr = commentMap.get(focusIdStr);
      const visited = new Set([focusIdStr]);
      while (curr && curr.parentId && commentMap.has(curr.parentId) && !visited.has(curr.parentId)) {
        visited.add(curr.parentId);
        curr = commentMap.get(curr.parentId);
      }
      if (curr && curr.parentId && isVirtualCommentId(curr.parentId)) {
        pinnedSeedTopId = curr.parentId;
        focusedCommentFound = true;
      } else if (curr) {
        const rootIdx = orderedRealTop.findIndex((c) => c._id === curr._id);
        if (rootIdx >= 0) {
          focusedCommentFound = true;
          if (skip === 0 && rootIdx > 0) {
            const [pinned] = orderedRealTop.splice(rootIdx, 1);
            orderedRealTop.unshift(pinned);
          }
        }
      }
    } else if (isVirtualCommentId(focusIdStr)) {
      // Case 2: focusCommentId is a seed comment or seed reply (vcmt_<postId>_<idx>[_r<k>])
      pinnedSeedTopId = focusIdStr.replace(/_r\d+$/, "");
      focusedCommentFound = true;
    }
  }

  const realSlice = orderedRealTop.slice(skip, skip + limit);
  const neededFromSeeds = Math.max(0, limit - realSlice.length);
  const seedStart = Math.max(0, skip - orderedRealTop.length);

  // 3. Sinh CHỈ `neededFromSeeds` seed comments ở vị trí `seedStart` trong O(limit)
  let rawSeedSlice =
    mappedField === "post" && neededFromSeeds > 0
      ? getSeedCommentsSliceForPost(
        itemId,
        postContext,
        seedStart,
        neededFromSeeds
      )
      : [];

  // If focusing a seed thread on page 0, ensure that exact seed thread is pinned at index 0
  let pinnedSeedObj = null;
  if (skip === 0 && pinnedSeedTopId && mappedField === "post") {
    const existingSeedIdx = rawSeedSlice.findIndex((s) => s._id === pinnedSeedTopId);
    if (existingSeedIdx >= 0) {
      [pinnedSeedObj] = rawSeedSlice.splice(existingSeedIdx, 1);
    } else {
      const m = pinnedSeedTopId.match(/_(\d+)$/);
      const seedIdx = m ? parseInt(m[1], 10) : -1;
      if (seedIdx >= 0 && seedIdx < seedTopCount) {
        const one = getSeedCommentsSliceForPost(itemId, postContext, seedIdx, 1);
        if (one[0] && one[0]._id === pinnedSeedTopId) {
          pinnedSeedObj = one[0];
        }
      }
    }
    if (!pinnedSeedObj) {
      focusedCommentFound = false;
    }
  }

  // 4. Batch-query VirtualInteraction CHỈ cho các IDs trong slice hiện tại
  const seedIdsInSlice = [];
  const allSeedsToHydrate = pinnedSeedObj ? [pinnedSeedObj, ...rawSeedSlice] : rawSeedSlice;
  for (const sc of allSeedsToHydrate) {
    seedIdsInSlice.push(sc._id);
    if (Array.isArray(sc.replies)) {
      for (const r of sc.replies) {
        seedIdsInSlice.push(r._id);
      }
    }
  }

  const virtualLikesDocs =
    seedIdsInSlice.length > 0
      ? await VirtualInteraction.find({
        targetType: "comment",
        targetId: { $in: seedIdsInSlice },
      }).lean()
      : [];
  const virtualLikesMap = new Map(
    virtualLikesDocs.map((d) => [d.targetId, d.likes || []])
  );

  const hydrateSeed = (c) => {
    const extraLikes = virtualLikesMap.get(c._id) || [];
    const likeCount = (c.baseLikes || 0) + extraLikes.length;
    const isLiked = loggedInUserId
      ? extraLikes.some((uid) => uid.toString() === loggedInUserId.toString())
      : false;
    totalLikes += likeCount;
    const hydratedSeedReplies = Array.isArray(c.replies)
      ? c.replies.map(hydrateSeed)
      : [];
    const extraRealReplies = realRepliesBySeedParentId.get(c._id) || [];
    const combinedReplies = [...hydratedSeedReplies, ...extraRealReplies];
    sortRepliesAsc(combinedReplies);

    return {
      ...c,
      likeCount,
      likes: likeCount,
      isLiked,
      isOwnComment: false,
      replies: combinedReplies,
    };
  };

  const hydratedPinnedSeed = pinnedSeedObj ? hydrateSeed(pinnedSeedObj) : null;
  const hydratedSeedSlice = rawSeedSlice.map(hydrateSeed);
  const paginatedComments = hydratedPinnedSeed
    ? [hydratedPinnedSeed, ...realSlice, ...hydratedSeedSlice]
    : [...realSlice, ...hydratedSeedSlice];

  const totalReplies = realReplyCount + seedReplyCount;
  const totalTopLevel = orderedRealTop.length + seedTopCount;

  const metrics = {
    totalComments: totalTopLevel + totalReplies,
    totalTopLevel,
    totalReplies,
    totalLikes,
    hasMore: totalTopLevel > skip + limit,
    ...(focusIdStr ? { focusedCommentFound } : {}),
  };

  return {
    comments: paginatedComments,
    metrics,
  };
};

// Emit danh sách comment mới nhất về room
export const emitCommentsListForItem = async (
  itemId,
  itemType,
  limit = 15,
  loggedInUserId = null,
  skip = 0
) => {
  try {
    const io = getSocialIO();
    if (!io) return;
    const { comments, metrics } = await getCommentsListForItem(
      itemId,
      itemType,
      limit,
      loggedInUserId,
      skip
    );
    const roomName = `${itemType}_${itemId}`;
    io.to(roomName).emit("comments:updated", {
      comments,
      metrics,
      itemId: String(itemId),
      itemType,
      skip,
      limit,
    });
  } catch (error) {
    console.error("Error emitting comments list:", error);
  }
};
