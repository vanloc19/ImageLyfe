import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { Post, User, Comment, StoryMusic, VirtualInteraction, Share, Story, ArchivedStorie } from '@imagelyfe/db';
import { VIRTUAL_HOME_FEED, VIRTUAL_REELS_FEED, buildPostMatchQuery, findSeedCommentBaseLikes, getPostBaseLikes, getSeedCommentSummaryForPost, getSeedCommentsSliceForPost, getVirtualPostById, getVirtualPostsByUsername, getVirtualUserByIdentifier, isVanlocPost, isVirtualCommentId, isVirtualPostId, getCache, setCache, getOrSetCache, invalidateFeedCaches, invalidateUserCaches, parseFeedSeed, seededShuffle, ENGAGEMENT_POINTS, isPostIndexWorthy, normalizeQualityCaptionKey, pingPublicPaths } from '@imagelyfe/common';
import { resolveAssets, attachAssets, deleteUploaded, uploadImage, uploadVideo, deleteMedia } from '@imagelyfe/media';
import {
  createCommentForPost,
  createCommentForReel,
  createReplyForComment,
  getCommentsListForItem,
} from "../services/comment.service.js";
import { getBlockedAuthorIds } from "../services/blocked.js";
import {
  createNotification,
  removeLikeNotification,
} from "@imagelyfe/notification";
import { getSocialIO } from "../sockets/socialIO.js";
import { awardEngagementPoints, attachPostToUser, detachPostFromUser, toggleUserSavedPost } from "@imagelyfe/user";

// Đăng bài viết (1 hoặc nhiều ảnh/video - tối đa 10 mục)
export const createPost = async (req, res) => {
  try {
    const { caption, desc, type } = req.body;
    const authorId = req.user.id;

    const currentUser = await User.findById(authorId);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    const clientRequestId = req.body.assets ? req.body.clientRequestId : undefined;
    const verified = req.body.assets && await resolveAssets(authorId,'post',req.body);
    if (verified) {
      const saved = await Post.findOne({author:authorId,clientRequestId}).populate('author','username profilePicture fullName checkMark').lean();
      if (saved) {
        await attachPostToUser(authorId, saved._id);
        invalidateFeedCaches();
        invalidateUserCaches(authorId);
        return res.json({success:true,post:saved});
      }
    }
    const incomingFiles = [
      ...(Array.isArray(req.files?.files) ? req.files.files : []),
      ...(Array.isArray(req.files?.file) ? req.files.file : []),
      ...(req.file ? [req.file] : []),
    ].slice(0, 10);

    if (!verified && incomingFiles.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Không có file nào được tải lên" });
    }

    const preparedFiles = [];
    for (const file of incomingFiles) {
      const itemType = file.mimetype?.startsWith("video/")
        ? "video"
        : file.mimetype?.startsWith("image/")
          ? "image"
          : ["image", "video"].includes(type)
            ? type
            : null;

      if (!itemType) {
        return res.status(400).json({
          success: false,
          message: "Loại file không hợp lệ (image hoặc video)",
        });
      }
      preparedFiles.push({ file, itemType });
    }

    let parsedVideoOptions = [];
    if (req.body?.videoOptions) {
      try {
        const rawOpts =
          typeof req.body.videoOptions === "string"
            ? JSON.parse(req.body.videoOptions)
            : req.body.videoOptions;
        if (Array.isArray(rawOpts)) parsedVideoOptions = rawOpts;
      } catch {
        parsedVideoOptions = [];
      }
    }

    // Upload all media items in parallel for dramatically faster multi-photo publishing
    const mediaItems = verified ? verified.map(({secure_url, ...item}) => ({...item, url:secure_url})) : await Promise.all(
      preparedFiles.map(async ({ file, itemType }, idx) => {
        const uploaded =
          itemType === "video"
            ? await uploadVideo(file.path, "reels", parsedVideoOptions[idx] || {})
            : await uploadImage(file.path, "posts");
        // R2 stores the raw (already client-optimized) file; no server-side URL transforms.
        const finalUrl = uploaded.secure_url;
        let posterUrl = "";
        let posterPublicId = null;
        let posterStorageKey = null;
        if (itemType === "video") {
          const vOpt = parsedVideoOptions[idx];
          if (vOpt && typeof vOpt === "object") {
            // Persist chosen Cover image: client-captured poster (preferred) or custom cover image.
            const coverDataUrl =
              typeof vOpt.posterDataUrl === "string" && vOpt.posterDataUrl.startsWith("data:image/")
                ? vOpt.posterDataUrl
                : typeof vOpt.customCoverDataUrl === "string" &&
                    vOpt.customCoverDataUrl.startsWith("data:image/")
                  ? vOpt.customCoverDataUrl
                  : null;
            if (coverDataUrl) {
              try {
                const uploadedCover = await uploadImage(coverDataUrl, "posts/covers");
                posterUrl = uploadedCover.secure_url;
                posterPublicId = uploadedCover.publicId;
                posterStorageKey = uploadedCover.storageKey;
              } catch (coverError) {
                console.error("Lỗi khi lưu ảnh bìa video:", coverError);
              }
            }
          }
        }
        return {
          url: finalUrl,
          posterUrl,
          posterPublicId,
          posterStorageKey,
          publicId: uploaded.publicId,
          provider: uploaded.provider,
          storageKey: uploaded.storageKey,
          type: itemType,
        };
      })
    );

    const primary = mediaItems[0];

    // Parse optional taggedUsers list (JSON array or comma-separated user IDs)
    let rawTagIds = [];
    if (Array.isArray(req.body?.taggedUsers)) {
      rawTagIds = req.body.taggedUsers;
    } else if (typeof req.body?.taggedUsers === "string" && req.body.taggedUsers.trim()) {
      const trimmed = req.body.taggedUsers.trim();
      try {
        const parsed = JSON.parse(trimmed);
        rawTagIds = Array.isArray(parsed) ? parsed : [];
      } catch {
        rawTagIds = trimmed.split(",").map((s) => s.trim());
      }
    }
    const validTagIds = Array.from(
      new Set(
        rawTagIds
          .map((id) => String(id || "").trim())
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
      )
    ).slice(0, 20);
    const taggedUserDocs =
      validTagIds.length > 0
        ? await User.find({ _id: { $in: validTagIds } })
            .select("_id username fullName profilePicture checkMark")
            .lean()
        : [];
    const verifiedTagIds = taggedUserDocs.map((u) => u._id);

    const musicId = String(req.body.musicId || '');
    const track = mongoose.isValidObjectId(musicId) ? await StoryMusic.findById(musicId).lean() : null;

    const newPost = new Post({
      clientRequestId,
      music: track
        ? { nameMusic: track.nameMusic, author: track.author, image: track.image, url: track.media, duration: track.duration }
        : null,
      caption,
      desc,
      fileUrl: primary.url,
      posterUrl: primary.posterUrl || "",
      posterPublicId: primary.posterPublicId || null,
      posterStorageKey: primary.posterStorageKey || null,
      filePublicId: primary.publicId,
      provider: primary.provider || null,
      storageKey: primary.storageKey || null,
      type: primary.type,
      media: mediaItems,
      author: authorId,
      taggedUsers: verifiedTagIds,
    });

    await newPost.save();
    if (verified) await attachAssets(authorId,clientRequestId,req.body.assets.flatMap(a=>[a.assetId,a.posterAssetId].filter(Boolean)));

    // Notify tagged users (non-blocking, excluding self)
    if (taggedUserDocs.length > 0) {
      await Promise.allSettled(
        taggedUserDocs
          .filter((u) => String(u._id) !== String(authorId))
          .map((u) =>
            createNotification({
              userId: u._id,
              type: "tag",
              fromUserId: authorId,
              postId: newPost._id,
            })
          )
      );
    }

    // Lưu cả ảnh và video vào danh sách posts của user
    await attachPostToUser(authorId, newPost._id);
    void awardEngagementPoints([
      { userId: authorId, delta: ENGAGEMENT_POINTS.POST_CREATED },
    ]);

    invalidateFeedCaches();
    invalidateUserCaches(authorId);
    if (currentUser.username) invalidateUserCaches(currentUser.username);

    const realtimePost = {
      ...newPost.toObject(),
      author: {
        _id: currentUser._id,
        id: String(currentUser._id),
        username: currentUser.username,
        fullName: currentUser.fullName,
        profilePicture: currentUser.profilePicture,
        checkMark: Boolean(currentUser.checkMark),
        isPrivate: Boolean(currentUser.isPrivate),
      },
      taggedUsers: taggedUserDocs.map((u) => ({
        _id: String(u._id),
        username: u.username,
        fullName: u.fullName || "",
        profilePicture: u.profilePicture || "",
        checkMark: Boolean(u.checkMark),
      })),
      totalLikes: 0,
      totalComments: 0,
      isLike: false,
      hasStories: false,
      hasViewedStories: false,
    };

    // Broadcast new post in real time so active viewers see it immediately without refreshing
    try {
      const io = getSocialIO();
      if (io) {
        if (currentUser.isPrivate) {
          const recipients = new Set([
            String(currentUser._id),
            ...(currentUser.followers || []).map((fid) => String(fid)),
          ]);
          recipients.forEach((uid) => {
            io.to(uid).emit("post:created", { post: realtimePost });
          });
        } else {
          io.emit("post:created", { post: realtimePost });
        }
      }
    } catch (socketError) {
      console.error("Không thể phát sự kiện post:created:", socketError);
    }

    // Fire-and-forget IndexNow ping for public posts only (Bing/Yandex). Never blocks the response.
    try {
      const isPublicAuthor = !currentUser.isPrivate;
      const postId = String(realtimePost?._id || newPost?._id || "");
      if (isPublicAuthor && postId) {
        const slugPath = realtimePost?.type === "video" ? `/reels/${postId}` : `/post/${postId}`;
        void pingPublicPaths([slugPath, `/${encodeURIComponent(currentUser.username || "")}`]).catch(() => {});
      }
    } catch {
      // ignore ping failures
    }

    res.status(201).json({
      success: true,
      message: "Đăng bài viết thành công",
      post: realtimePost,
    });
  } catch (error) {
    if (error.uploadStatus) return res.status(error.uploadStatus).json({success:false,message:error.message});
    console.error('Lỗi khi tạo bài viết:', error.name);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// Owner-only edits from the post menu: caption, hidden like count, comments off.
export const updatePostSettings = async (req, res) => {
  try {
    const { postId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy bài viết" });
    }
    const { caption, hideLikes, commentsDisabled } = req.body || {};
    const changes = {};
    if (typeof caption === "string") {
      if (caption.length > 2200) {
        return res.status(400).json({ success: false, message: "Chú thích tối đa 2200 ký tự" });
      }
      changes.caption = caption.trim();
    }
    if (typeof hideLikes === "boolean") changes.hideLikes = hideLikes;
    if (typeof commentsDisabled === "boolean") changes.commentsDisabled = commentsDisabled;
    if (!Object.keys(changes).length) {
      return res.status(400).json({ success: false, message: "Không có thay đổi" });
    }
    const updated = await Post.findOneAndUpdate(
      { _id: postId, author: req.user.id },
      { $set: changes },
      { new: true }
    ).lean();
    if (!updated) {
      return res.status(403).json({ success: false, message: "Bạn không thể sửa bài viết này" });
    }
    invalidateFeedCaches();
    invalidateUserCaches(req.user.id);
    return res.status(200).json({ success: true, changes });
  } catch (error) {
    console.error("Lỗi khi cập nhật bài viết:", error.name);
    return res.status(500).json({ success: false, message: "Không thể cập nhật bài viết" });
  }
};

// Xóa bài viết theo ID
export const deletePostById = async (req, res) => {
  try {
    const { postId } = req.params;
    const currentUserId = req.user.id;

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy bài viết" });
    }

    const currentUser = await User.findById(currentUserId);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng hiện tại",
      });
    }

    const post = await Post.findById(postId).populate("author", "_id username");
    if (!post) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy bài viết" });
    }

    if (post.author._id.toString() !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: "Bạn chỉ có thể xóa bài viết của chính mình",
      });
    }

    const destroyTargets = new Map();
    const collect = (storageKey, publicId, provider, url, resourceType) => {
      const key = storageKey || publicId;
      if (key && !destroyTargets.has(key)) {
        destroyTargets.set(key, {storageKey, publicId, provider, url, resourceType});
      }
    };
    for (const item of [...(post.media || []), post]) {
      if (!item) continue;
      collect(item.storageKey, item.publicId || item.filePublicId, item.provider, item.url || item.fileUrl, item.type === 'video' ? 'video' : 'image');
      collect(item.posterStorageKey, item.posterPublicId, 'imagekit', item.posterUrl, 'image');
    }
    await post.deleteOne();
    // Shares and shared stories point at this post's media, which is destroyed below.
    await Promise.all([Share, Story, ArchivedStorie].map((model) =>
      model.deleteMany(model === Share ? { postId } : { sharedPostId: postId })));
    for (const target of destroyTargets.values()) {
      try {
        if (target.storageKey && await deleteUploaded(target.storageKey)) continue;
        await deleteMedia(target);
      } catch (deleteError) {
        console.warn('Chưa dọn được tệp bài viết:', deleteError.name);
      }
    }

    await detachPostFromUser(currentUserId, postId);
    void awardEngagementPoints([
      { userId: currentUserId, delta: -ENGAGEMENT_POINTS.POST_CREATED },
    ]);
    invalidateFeedCaches();
    invalidateUserCaches(currentUserId);
    if (currentUser.username) invalidateUserCaches(currentUser.username);
    if (!currentUser.isPrivate) {
      const slugPath =
        post.type === "video"
          ? `/reels/${encodeURIComponent(postId)}`
          : `/post/${encodeURIComponent(postId)}`;
      void pingPublicPaths([
        slugPath,
        ...(currentUser.username ? [`/${encodeURIComponent(currentUser.username)}`] : []),
      ]).catch(() => {});
    }

    res.status(200).json({ success: true, message: "Xóa bài viết thành công" });
  } catch (error) {
    console.error("Lỗi khi xóa bài viết:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// Cập nhật bài viết
export const updatePost = async (req, res) => {
  try {
    const { postId } = req.params;
    const currentUserId = req.user.id;
    const { caption, desc } = req.body;

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy bài viết",
      });
    }

    const post = await Post.findById(postId).populate("author", "_id username");
    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy bài viết",
      });
    }

    if (post.author._id.toString() !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: "Bạn chỉ có thể cập nhật bài viết của chính mình",
      });
    }

    const updatedPost = await Post.findByIdAndUpdate(
      postId,
      {
        caption: caption !== undefined ? caption : post.caption,
        desc: desc !== undefined ? desc : post.desc,
        updatedAt: new Date(),
      },
      { new: true }
    ).populate("author", "username profilePicture fullName checkMark");

    invalidateFeedCaches();
    invalidateUserCaches(currentUserId);
    if (updatedPost?.author && !updatedPost.author.isPrivate) {
      const slugPath =
        updatedPost.type === "video"
          ? `/reels/${encodeURIComponent(postId)}`
          : `/post/${encodeURIComponent(postId)}`;
      void pingPublicPaths([
        slugPath,
        ...(updatedPost.author.username
          ? [`/${encodeURIComponent(updatedPost.author.username)}`]
          : []),
      ]).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: "Cập nhật bài viết thành công",
      post: updatedPost,
    });
  } catch (error) {
    console.error("Lỗi khi cập nhật bài viết:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

export const authenticateUser = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.replace("Bearer ", "");
    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Token không tồn tại" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res
        .status(401)
        .json({ success: false, message: "User không tồn tại" });
    }

    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
    };

    next();
  } catch {
    res.status(401).json({ success: false, message: "Token không hợp lệ" });
  }
};

// Helper tính thống kê comment + like đồng nhất cho 1 post
async function enrichPost(post, loggedInUserId) {
  const pid = post._id.toString();
  const isVirtual = isVirtualPostId(pid);
  const matchId = buildPostMatchQuery(pid);

  const [realTopCount, realReplyCount, virtualInteraction] = await Promise.all([
    Comment.countDocuments({ post: matchId, parentId: null }),
    Comment.countDocuments({ post: matchId, parentId: { $ne: null } }),
    isVirtual
      ? VirtualInteraction.findOne({
        targetType: "post",
        targetId: pid,
      }).lean()
      : null,
  ]);

  const { seedTopCount, seedReplyCount } = getSeedCommentSummaryForPost(
    pid,
    post
  );
  const commentCount = realTopCount + seedTopCount;
  const replyCount = realReplyCount + seedReplyCount;
  const totalComments = commentCount + replyCount;

  let totalLikes = 0;
  let isLike = false;

  if (isVirtual) {
    const extraLikes = virtualInteraction?.likes || [];
    totalLikes = getPostBaseLikes(pid, post) + extraLikes.length;
    isLike = loggedInUserId
      ? extraLikes.some((id) => id.toString() === loggedInUserId.toString())
      : false;
  } else {
    const likesArr = (post.likes || []).map((id) => id.toString());
    totalLikes = getPostBaseLikes(pid, post) + likesArr.length;
    isLike = loggedInUserId ? likesArr.includes(loggedInUserId.toString()) : false;
  }

  return {
    ...post,
    likes: totalLikes,
    totalLikes,
    commentCount,
    replyCount,
    totalComments,
    isBuffed: false,
    engagement: {
      likes: totalLikes,
      comments: totalComments,
      total: totalLikes + totalComments,
    },
    isLike,
  };
}

// Batch-enrich multiple posts in 2 parallel DB queries (eliminates N+1 on Reels, Profile, Explore)
async function enrichPostsBatch(posts, loggedInUserId) {
  if (!Array.isArray(posts) || posts.length === 0) return [];
  const loggedStr = loggedInUserId ? loggedInUserId.toString() : null;

  const matchIds = [];
  const virtualIds = [];
  for (const post of posts) {
    const pid = post._id.toString();
    matchIds.push(pid);
    if (mongoose.Types.ObjectId.isValid(pid)) {
      matchIds.push(new mongoose.Types.ObjectId(pid));
    }
    if (isVirtualPostId(pid)) {
      virtualIds.push(pid);
    }
  }

  const [commentAgg, virtualDocs] = await Promise.all([
    matchIds.length > 0
      ? Comment.aggregate([
        { $match: { post: { $in: matchIds } } },
        {
          $group: {
            _id: {
              postId: { $toString: "$post" },
              isReply: { $ne: ["$parentId", null] },
            },
            count: { $sum: 1 },
          },
        },
      ])
      : Promise.resolve([]),
    virtualIds.length > 0
      ? VirtualInteraction.find({
        targetType: "post",
        targetId: { $in: virtualIds },
      }).lean()
      : Promise.resolve([]),
  ]);

  const commentMap = new Map();
  for (const row of commentAgg) {
    const pid = row._id.postId;
    const entry = commentMap.get(pid) || { top: 0, reply: 0 };
    if (row._id.isReply) entry.reply += row.count;
    else entry.top += row.count;
    commentMap.set(pid, entry);
  }

  const virtualLikesMap = new Map(
    virtualDocs.map((d) => [d.targetId, d.likes || []])
  );

  return posts.map((post) => {
    const pid = post._id.toString();
    const isVirtual = isVirtualPostId(pid);
    const dbCounts = commentMap.get(pid) || { top: 0, reply: 0 };
    const { seedTopCount, seedReplyCount } = getSeedCommentSummaryForPost(
      pid,
      post
    );
    const commentCount = dbCounts.top + seedTopCount;
    const replyCount = dbCounts.reply + seedReplyCount;
    const totalComments = commentCount + replyCount;

    let totalLikes = 0;
    let isLike = false;
    if (isVirtual) {
      const extraLikes = virtualLikesMap.get(pid) || [];
      totalLikes = getPostBaseLikes(pid, post) + extraLikes.length;
      isLike = loggedStr
        ? extraLikes.some((id) => id.toString() === loggedStr)
        : false;
    } else {
      const likesArr = (post.likes || []).map((id) => id.toString());
      totalLikes = getPostBaseLikes(pid, post) + likesArr.length;
      isLike = loggedStr ? likesArr.includes(loggedStr) : false;
    }

    return {
      ...post,
      likes: totalLikes,
      totalLikes,
      commentCount,
      replyCount,
      totalComments,
      isBuffed: false,
      engagement: {
        likes: totalLikes,
        comments: totalComments,
        total: totalLikes + totalComments,
      },
      isLike,
    };
  });
}

export const getPostUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const { type } = req.query;
    const loggedInUserId = req.user?.id;
    const cacheKey = `posts:user:${String(userId || "").toLowerCase()}:${type || "all"}:${loggedInUserId || "anon"}`;
    const cachedPostsPayload = getCache(cacheKey);
    if (cachedPostsPayload !== undefined) {
      return res.status(200).json(cachedPostsPayload);
    }

    let user = null;
    if (mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId)
        .select("_id username email isFake isVirtual isPrivate followers")
        .lean();
    }
    if (!user) {
      user = await User.findOne({ username: userId })
        .select("_id username email isFake isVirtual isPrivate followers")
        .lean();
    }

    // Nếu không phải user thật trong DB -> kiểm tra persona ảo (và kiểm tra bản ghi DB theo username)
    if (!user) {
      const virtualUser = getVirtualUserByIdentifier(userId);
      if (!virtualUser) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy người dùng",
        });
      }
      user = await User.findOne({ username: virtualUser.username })
        .select("_id username email isFake isVirtual isPrivate followers")
        .lean();
      if (!user) {
        let vPosts = getVirtualPostsByUsername(virtualUser._id);
        if (type === "image" || type === "video") {
          vPosts = vPosts.filter((p) => p.type === type);
        }
        const processedVirtualPosts = await enrichPostsBatch(
          vPosts,
          loggedInUserId
        );
        const payload = {
          success: true,
          posts: processedVirtualPosts,
          isBuffedUser: false,
        };
        setCache(cacheKey, payload, 30_000);
        return res.status(200).json(payload);
      }
    }

    const viewerId = loggedInUserId ? String(loggedInUserId) : null;
    const isOwner = Boolean(
      viewerId && user._id && viewerId === user._id.toString()
    );
    const isFollower = Boolean(
      viewerId &&
      Array.isArray(user.followers) &&
      user.followers.some((f) => f?.toString() === viewerId)
    );
    if (user.isPrivate && !isOwner && !isFollower) {
      return res.status(200).json({
        success: true,
        posts: [],
        isPrivate: true,
        isBuffedUser: false,
      });
    }

    const filter = { author: user._id };
    if (type === "image" || type === "video") {
      filter.type = type;
    }

    const posts = await Post.find(filter)
      .sort({ createdAt: -1 })
      .populate("author", "username profilePicture fullName checkMark")
      .populate("taggedUsers", "_id username fullName profilePicture checkMark")
      .lean();

    const isSeededVirtual = Boolean(
      user.email?.endsWith("@virtual.ig.local") || user.isFake || user.isVirtual
    );
    let combinedRaw = posts;
    if (isSeededVirtual) {
      const virtualMeta = getVirtualUserByIdentifier(user.username);
      if (virtualMeta) {
        let vPosts = getVirtualPostsByUsername(virtualMeta._id);
        if (type === "image" || type === "video") {
          vPosts = vPosts.filter((p) => p.type === type);
        }
        combinedRaw = [...posts, ...vPosts];
      }
    }

    const processedAll = await enrichPostsBatch(combinedRaw, loggedInUserId);
    const payload = {
      success: true,
      posts: processedAll,
      isBuffedUser: false,
    };
    setCache(cacheKey, payload, 25_000);
    return res.status(200).json(payload);
  } catch (error) {
    console.error("Lỗi khi lấy bài viết người dùng:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

export const getPostById = async (req, res) => {
  try {
    const { postId } = req.params;
    const loggedInUserId = req.user?.id;

    if (isVirtualPostId(postId)) {
      const vpost = getVirtualPostById(postId);
      if (!vpost) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy bài viết",
        });
      }
      const postWithCounts = await enrichPost(vpost, loggedInUserId);
      return res.status(200).json({
        success: true,
        post: postWithCounts,
        isBuffedPost: false,
      });
    }

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy bài viết",
      });
    }

    const post = await Post.findById(postId)
      .populate("author", "username profilePicture fullName checkMark isPrivate")
      .populate("taggedUsers", "_id username fullName profilePicture checkMark")
      .lean();

    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy bài viết",
      });
    }

    if (!loggedInUserId && post.author?.isPrivate) {
      return res.status(403).json({
        success: false,
        message: "Bài viết này thuộc tài khoản riêng tư",
      });
    }

    const postWithCounts = await enrichPost(post, loggedInUserId);

    res.status(200).json({
      success: true,
      post: postWithCounts,
      isBuffedPost: false,
    });
  } catch (error) {
    console.error("Lỗi khi lấy bài viết:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// Thêm comment hoặc reply (hỗ trợ cả bài viết thật lẫn bài viết ảo vpost_*)
export const addComment = async (req, res) => {
  try {
    const authorId = req.user.id;
    const { itemId, itemType, text, parentId } = req.body;

    if (!itemId || !itemType || !text?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Thiếu thông tin cần thiết.",
      });
    }

    const mappedType = itemType === "reel" ? "reel" : "post";

    let savedComment;
    if (parentId) {
      savedComment = await createReplyForComment(
        authorId,
        parentId,
        text,
        itemId,
        mappedType
      );
    } else if (mappedType === "post") {
      savedComment = await createCommentForPost(authorId, itemId, text);
    } else {
      savedComment = await createCommentForReel(authorId, itemId, text);
    }

    if (!savedComment) {
      throw new Error("Không thể lưu bình luận");
    }

    const populatedComment = await Comment.findById(savedComment._id)
      .populate(
        "author",
        "username profilePicture fullName isVerified checkMark"
      )
      .lean();

    res.status(201).json({
      success: true,
      message: "Bình luận đã được thêm thành công",
      comment: {
        ...populatedComment,
        likeCount: populatedComment.likes?.length || 0,
        likes: populatedComment.likes?.length || 0,
        isLiked: false,
        isOwnComment: true,
        replies: [],
      },
    });
  } catch (error) {
    console.error("Lỗi khi thêm bình luận:", error);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: error.message || "Lỗi máy chủ khi thêm bình luận",
      });
    }
  }
};

// Lấy danh sách comment và reply của một post hoặc reel (hỗ trợ skip & limit chuẩn)
export const getCommentsForItem = async (req, res) => {
  try {
    const { itemId, itemType } = req.params;
    const limit = Math.max(1, parseInt(req.query.limit) || 15);
    const skip = Math.max(0, parseInt(req.query.skip) || 0);
    const focusCommentId = req.query.focusCommentId
      ? String(req.query.focusCommentId).trim()
      : null;
    const loggedInUserId = req.user?.id?.toString() || null;

    if (!itemId || !itemType) {
      return res.status(400).json({
        success: false,
        message: "Thiếu thông tin item ID hoặc type.",
      });
    }

    const normalizedType = itemType === "reel" ? "reel" : "post";

    const { comments, metrics } = await getCommentsListForItem(
      itemId,
      normalizedType,
      limit,
      loggedInUserId,
      skip,
      focusCommentId
    );

    res.status(200).json({
      success: true,
      comments,
      metrics,
      isBuffedComments: false,
      currentLimit: limit,
      hasUserComments: comments.some((c) => c.isOwnComment),
    });
  } catch (error) {
    console.error("Lỗi khi lấy bình luận:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy bình luận",
    });
  }
};

// Like/Unlike Post (hỗ trợ cả bài viết thật lẫn bài viết ảo vpost_*)
export const likePost = async (req, res) => {
  try {
    const userId = req.user.id;
    const { postId } = req.params;

    if (isVirtualPostId(postId)) {
      const vpost = getVirtualPostById(postId);
      if (!vpost) {
        return res
          .status(404)
          .json({ success: false, message: "Không tìm thấy bài viết" });
      }

      const existing = await VirtualInteraction.findOne({
        targetType: "post",
        targetId: postId,
      });

      let isLike = false;
      let updatedDoc;

      if (
        existing &&
        existing.likes.some((id) => id.toString() === userId.toString())
      ) {
        updatedDoc = await VirtualInteraction.findOneAndUpdate(
          { targetType: "post", targetId: postId },
          { $pull: { likes: userId } },
          { new: true }
        );
        isLike = false;
      } else {
        updatedDoc = await VirtualInteraction.findOneAndUpdate(
          { targetType: "post", targetId: postId },
          { $addToSet: { likes: userId } },
          { new: true, upsert: true }
        );
        isLike = true;
      }

      const totalLikes =
        (vpost.baseLikes || 0) + (updatedDoc?.likes?.length || 0);
      void awardEngagementPoints([
        {
          userId,
          delta: isLike ? ENGAGEMENT_POINTS.LIKE_GIVEN : -ENGAGEMENT_POINTS.LIKE_GIVEN,
        },
      ]);
      invalidateFeedCaches();
      return res.status(200).json({ success: true, isLike, totalLikes });
    }

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy bài viết" });
    }

    const post = await Post.findById(postId).populate("author", "username");
    if (!post) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy bài viết" });
    }

    let isLike = false;
    const alreadyLiked =
      post.likes &&
      post.likes.some((id) => id.toString() === userId.toString());

    if (alreadyLiked) {
      post.likes = post.likes.filter(
        (id) => id.toString() !== userId.toString()
      );
      isLike = false;
      if (post.author && post.author._id.toString() !== userId.toString()) {
        await removeLikeNotification({
          user: post.author._id,
          fromUser: userId,
          post: post._id,
        });
      }
    } else {
      post.likes = [...(post.likes || []), userId];
      isLike = true;
      if (post.author && post.author._id.toString() !== userId.toString()) {
        await createNotification({
          user: post.author._id,
          type: "like",
          fromUser: userId,
          post: post._id,
        });
      }
    }

    await post.save();
    const scoreUpdates = [
      {
        userId,
        delta: isLike ? ENGAGEMENT_POINTS.LIKE_GIVEN : -ENGAGEMENT_POINTS.LIKE_GIVEN,
      },
    ];
    if (post.author && post.author._id.toString() !== userId.toString()) {
      scoreUpdates.push({
        userId: post.author._id,
        delta: isLike ? ENGAGEMENT_POINTS.LIKE_RECEIVED : -ENGAGEMENT_POINTS.LIKE_RECEIVED,
      });
    }
    void awardEngagementPoints(scoreUpdates);
    invalidateFeedCaches();
    const totalLikes =
      getPostBaseLikes(post._id.toString(), post) + post.likes.length;
    res.status(200).json({ success: true, isLike, totalLikes });
  } catch (error) {
    console.error("Lỗi khi like/unlike bài viết:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// Like/Unlike Comment (hỗ trợ cả comment thật lẫn comment seed vcmt_*)
export const toggleCommentLike = async (req, res) => {
  try {
    const userId = req.user.id;
    const { commentId } = req.params;

    if (!commentId) {
      return res
        .status(400)
        .json({ success: false, message: "Thiếu commentId" });
    }

    if (isVirtualCommentId(commentId)) {
      const existing = await VirtualInteraction.findOne({
        targetType: "comment",
        targetId: commentId,
      });

      let isLiked = false;
      let updatedDoc;

      if (
        existing &&
        existing.likes.some((id) => id.toString() === userId.toString())
      ) {
        updatedDoc = await VirtualInteraction.findOneAndUpdate(
          { targetType: "comment", targetId: commentId },
          { $pull: { likes: userId } },
          { new: true }
        );
        isLiked = false;
      } else {
        updatedDoc = await VirtualInteraction.findOneAndUpdate(
          { targetType: "comment", targetId: commentId },
          { $addToSet: { likes: userId } },
          { new: true, upsert: true }
        );
        isLiked = true;
      }

      const stripped = commentId.replace(/^vcmt_/, "");
      const m = stripped.match(/^(.*?)_(\d+)(?:_r(\d+))?$/);
      const parsedPostId = m ? m[1] : "";
      let isViralPost = false;
      if (
        parsedPostId &&
        !isVirtualPostId(parsedPostId) &&
        mongoose.Types.ObjectId.isValid(parsedPostId)
      ) {
        const postDoc = await Post.findById(parsedPostId)
          .populate("author", "username")
          .select("author buffedCommentCount")
          .lean();
        isViralPost =
          isVanlocPost(postDoc) ||
          (typeof postDoc?.buffedCommentCount === "number" &&
            postDoc.buffedCommentCount > 0);
      }

      const baseLikes = findSeedCommentBaseLikes(commentId, isViralPost);
      const likeCount = baseLikes + (updatedDoc?.likes?.length || 0);
      return res.status(200).json({
        success: true,
        commentId,
        isLiked,
        likeCount,
      });
    }

    if (!mongoose.Types.ObjectId.isValid(commentId)) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy bình luận" });
    }

    const comment = await Comment.findById(commentId);
    if (!comment) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy bình luận" });
    }

    const alreadyLiked =
      Array.isArray(comment.likes) &&
      comment.likes.some((id) => id.toString() === userId.toString());

    let isLiked = false;
    if (alreadyLiked) {
      comment.likes = comment.likes.filter(
        (id) => id.toString() !== userId.toString()
      );
      isLiked = false;
    } else {
      comment.likes = [...(comment.likes || []), userId];
      isLiked = true;
    }

    await comment.save();
    return res.status(200).json({
      success: true,
      commentId,
      isLiked,
      likeCount: comment.likes.length,
    });
  } catch (error) {
    console.error("Lỗi khi thích bình luận:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

const toVideoPosterUrl = (url, posterUrl) => {
  if (typeof posterUrl === "string" && posterUrl.trim()) return posterUrl.trim();
  if (typeof url !== "string" || !url.trim()) return "";
  // Legacy un-migrated Cloudinary video rows still support the derived .jpg frame
  if (url.includes("res.cloudinary.com") && url.includes("/video/upload/")) {
    return url.replace(/\.(mp4|mov|webm|m4v)(\?.*)?$/i, ".jpg");
  }
  return "";
};

const buildPublicPostSeoPayload = (post) => {
  const mediaList = Array.isArray(post.media) ? post.media : [];
  const imageUrls = [];
  const topPoster = typeof post.posterUrl === "string" ? post.posterUrl.trim() : "";
  if (topPoster) imageUrls.push(topPoster);

  for (const item of mediaList) {
    if (!item?.url) continue;
    if (item.type === "video") {
      const poster = toVideoPosterUrl(item.url, item.posterUrl || topPoster);
      if (poster) imageUrls.push(poster);
    } else {
      imageUrls.push(item.url);
    }
  }

  if (imageUrls.length === 0 && post.fileUrl) {
    if (post.type === "video") {
      const poster = toVideoPosterUrl(post.fileUrl, post.posterUrl);
      if (poster) imageUrls.push(poster);
    } else {
      imageUrls.push(post.fileUrl);
    }
  }

  const uniqueImages = Array.from(new Set(imageUrls.filter(Boolean)));
  const isVirtual = isVirtualPostId(String(post._id || ""));
  const seedSummary = isVirtual ? getSeedCommentSummaryForPost(String(post._id), post) : null;
  const likesCount =
    typeof post.buffedLikes === "number"
      ? post.buffedLikes
      : Array.isArray(post.likes) && post.likes.length > 0
        ? post.likes.length + (isVirtual ? Number(post.baseLikes || 0) : 0)
        : isVirtual
          ? Number(post.baseLikes || 0)
          : Number(post.likeCount || 0);
  const commentsCount =
    typeof post.buffedCommentCount === "number"
      ? post.buffedCommentCount
      : Array.isArray(post.comments) && post.comments.length > 0
        ? post.comments.length
        : isVirtual && seedSummary
          ? Number(seedSummary.seedTopCount || 0) + Number(seedSummary.seedReplyCount || 0)
          : Number(post.commentCount || 0);

  const videoMedia = mediaList.find((m) => m?.type === "video" && m?.url);
  const videoUrl = post.type === "video" ? (post.fileUrl || videoMedia?.url || "") : "";
  const duration = Number(post.duration || post.videoDuration || 0) || 0;

  return {
    _id: String(post._id),
    caption: String(post.caption || post.desc || "").trim(),
    type: post.type === "video" ? "video" : "image",
    fileUrl: post.fileUrl || "",
    videoUrl,
    thumbnailUrl: uniqueImages[0] || "",
    images: uniqueImages,
    ...(duration > 0 ? { duration } : {}),
    likesCount,
    commentsCount,
    createdAt: post.createdAt || null,
    updatedAt: post.updatedAt || post.createdAt || null,
    author: {
      username: post.author?.username || "imagelyfe",
      fullName: post.author?.fullName || post.author?.username || "ImageLyfe",
      profilePicture: post.author?.profilePicture || "",
      checkMark: Boolean(post.author?.checkMark),
    },
  };
};

// Real comments from DB (up to 5) + fallback to deterministic seed comments for virtual posts.
const buildCommentJsonLd = async (post) => {
  const idStr = String(post._id || "");
  let rows = [];
  if (mongoose.Types.ObjectId.isValid(idStr)) {
    rows = await Comment.find({ post: idStr, parentId: null })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate("author", "username fullName profilePicture")
      .lean();
  }
  if (rows.length > 0) {
    return rows
      .filter((c) => String(c.text || "").trim())
      .map((c) => ({
        text: String(c.text).trim(),
        authorName: c.author?.fullName || c.author?.username || "Người dùng",
        authorUsername: c.author?.username || "",
        datePublished: c.createdAt ? new Date(c.createdAt).toISOString() : null,
      }));
  }
  if (!isVirtualPostId(idStr)) return [];
  const slice = getSeedCommentsSliceForPost(idStr, post, 0, 5);
  return slice
    .filter((c) => String(c.text || "").trim())
    .map((c) => ({
      text: String(c.text).trim(),
      authorName: c.author?.fullName || c.author?.fullname || c.author?.username || "Người dùng",
      authorUsername: c.author?.username || "",
      datePublished: c.createdAt ? new Date(c.createdAt).toISOString() : null,
    }));
};

// Public metadata for one post/reel including up to 5 comments for JSON-LD.
export const getPublicPostSeoWithComments = async (post, reqCommentFilter = null) => {
  const payload = buildPublicPostSeoPayload(post);
  // If caller already supplied real DB comments (list), use them.
  if (Array.isArray(reqCommentFilter) && reqCommentFilter.length > 0) {
    payload.comments = reqCommentFilter.slice(0, 5).map((c) => ({
      text: String(c.text || "").trim(),
      authorName: c.author?.fullName || c.author?.username || "Người dùng",
      authorUsername: c.author?.username || "",
      datePublished: c.createdAt ? new Date(c.createdAt).toISOString() : null,
    }));
    return payload;
  }
  payload.comments = await buildCommentJsonLd(post);
  return payload;
};

// Public read-only SEO metadata endpoint for search engine crawlers (/post/[id])
export const getPublicPostSeo = async (req, res) => {
  try {
    const { postId } = req.params;

    if (isVirtualPostId(postId)) {
      const vpost = getVirtualPostById(postId);
      if (!vpost || vpost.author?.isPrivate) {
        return res.status(404).json({ success: false, message: "Không tìm thấy bài viết" });
      }
      const virtualSeo = buildPublicPostSeoPayload(vpost);
      virtualSeo.comments = await buildCommentJsonLd(vpost);
      virtualSeo.indexWorthy = isPostIndexWorthy(virtualSeo);
      res.set("Cache-Control", "public, max-age=300, s-maxage=600");
      return res.status(200).json({
        success: true,
        post: virtualSeo,
      });
    }

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy bài viết" });
    }

    const post = await Post.findById(postId)
      .select("caption desc fileUrl posterUrl type media music author likes comments buffedLikes buffedCommentCount createdAt updatedAt")
      .populate("author", "username fullName profilePicture isPrivate checkMark")
      .lean();

    if (!post || !post.author || post.author.isPrivate) {
      return res.status(404).json({ success: false, message: "Không tìm thấy bài viết công khai" });
    }

    const realSeo = buildPublicPostSeoPayload(post);
    realSeo.comments = await buildCommentJsonLd(post);
    realSeo.indexWorthy = isPostIndexWorthy(realSeo);
    res.set("Cache-Control", "public, max-age=300, s-maxage=600");
    return res.status(200).json({
      success: true,
      post: realSeo,
    });
  } catch (error) {
    console.error("Lỗi khi lấy SEO bài viết:", error);
    return res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// Public read-only sitemap feed of index-worthy public posts for /sitemap.xml and /video-sitemap.xml.
// Real media needs no engagement history. Apply caption and duplication gates to demo content only.
const toSitemapItem = (seo, extra = {}) => {
  // Virtual posts use deterministic generated timestamps, not real DB modification times.
  // Honest lastmod: omit dates entirely for virtual content instead of inventing freshness.
  const isVirtual = isVirtualPostId(String(seo._id || ""));
  return {
  _id: seo._id,
  type: seo.type,
  caption: seo.caption.slice(0, 140),
  captionLength: seo.caption.length,
  authorUsername: seo.author.username,
  authorFullName: seo.author.fullName || seo.author.username,
  authorProfilePicture: seo.author.profilePicture || "",
  updatedAt: isVirtual ? null : seo.updatedAt,
  createdAt: isVirtual ? null : seo.createdAt,
  thumbnailUrl: seo.thumbnailUrl,
  images: seo.images,
  likesCount: seo.likesCount,
  commentsCount: seo.commentsCount,
  ...(seo.type === "video"
    ? { videoUrl: seo.videoUrl || seo.fileUrl, duration: seo.duration || null }
    : {}),
  ...extra,
  };
};

export const getPublicSitemapPosts = async (req, res) => {
  try {
    const requestedLimit = Number.parseInt(String(req.query.limit || "200"), 10);
    const limit = Number.isNaN(requestedLimit)
      ? 200
      : Math.min(Math.max(requestedLimit, 1), 5000);
    const rawType = String(req.query.type || "all").toLowerCase();
    const videoOnly = rawType === "video";
    const imageOnly = rawType === "image";
    const includeAll = String(req.query.includeAll || "") === "1";
    const ratioParam = Number(req.query.videoRatio ?? (videoOnly || imageOnly ? 0 : 0.4));
    const ratio = Number.isFinite(ratioParam) ? Math.max(0, ratioParam) : 0;

    const sitemapCacheKey = `sitemap:posts:${rawType}:${limit}:${ratio}:${includeAll ? 1 : 0}`;
    const cachedPayload = await getOrSetCache(sitemapCacheKey, 300_000, async () => {
      const realQuery = videoOnly
        ? { type: "video" }
        : imageOnly
        ? { type: { $ne: "video" } }
        : {};
      const realPosts = await Post.find(realQuery)
        .sort({ updatedAt: -1, createdAt: -1 })
        .limit(5000)
        .select("_id caption desc fileUrl posterUrl type media music author createdAt updatedAt")
        .populate("author", "username fullName profilePicture isPrivate checkMark")
        .lean();

      const virtualPool = videoOnly
        ? VIRTUAL_REELS_FEED.slice()
        : imageOnly
        ? VIRTUAL_HOME_FEED.filter((p) => p?.type !== "video")
        : (() => {
            const pool = [];
            const maxLen = Math.max(VIRTUAL_HOME_FEED.length, VIRTUAL_REELS_FEED.length);
            for (let i = 0; i < maxLen; i++) {
              if (i < VIRTUAL_HOME_FEED.length) pool.push(VIRTUAL_HOME_FEED[i]);
              if (i < VIRTUAL_REELS_FEED.length) pool.push(VIRTUAL_REELS_FEED[i]);
            }
            return pool;
          })();

      const candidates = [];
      const candidateIds = new Set();
      const addCandidate = (post, source) => {
        if (!post?.author?.username || post.author.isPrivate) return;
        const id = String(post._id || "");
        if (!id || candidateIds.has(id)) return;
        candidateIds.add(id);
        candidates.push({ seo: buildPublicPostSeoPayload(post), source });
      };
      for (const post of realPosts) addCandidate(post, "real");
      for (const vpost of virtualPool) addCandidate(vpost, "virtual");

      const captionFreq = new Map();
      if (!includeAll) {
        for (const { seo } of candidates) {
          const key = normalizeQualityCaptionKey(seo.caption);
          if (!key) continue;
          captionFreq.set(key, (captionFreq.get(key) || 0) + 1);
        }
      }

      const demoMedia = new Set();
      const eligible = candidates.filter(({ seo, source }) => {
        if (includeAll) {
          if (seo.type === "video") return Boolean(seo.videoUrl && seo.thumbnailUrl);
          return Boolean(seo.fileUrl || seo.images.length);
        }
        if (source === "real") {
          return seo.type === "video" ? Boolean(seo.videoUrl) : Boolean(seo.fileUrl || seo.thumbnailUrl);
        }
        const key = normalizeQualityCaptionKey(seo.caption);
        const duplicateCaption = (captionFreq.get(key) || 0) > 1;
        if (!isPostIndexWorthy(seo, { duplicateCaption })) return false;
        const mediaKey = seo.type === "video" ? seo.videoUrl : JSON.stringify(seo.images);
        if (demoMedia.has(mediaKey)) return false;
        demoMedia.add(mediaKey);
        return true;
      });

      const seenIds = new Set();
      const publicPosts = [];
      const push = (seo) => {
        if (publicPosts.length >= limit || seenIds.has(seo._id)) return;
        seenIds.add(seo._id);
        publicPosts.push(toSitemapItem(seo));
      };

      const photoCandidates = eligible.filter((c) => c.seo.type !== "video");
      const videoCandidates = eligible.filter((c) => c.seo.type === "video");
      if (ratio > 0 && videoCandidates.length > 0) {
        const totalTarget = Math.min(limit, photoCandidates.length + videoCandidates.length);
        const videoQuota = Math.min(videoCandidates.length, Math.round(totalTarget * ratio));
        const photoQuota = Math.min(
          photoCandidates.length,
          Math.max(0, totalTarget - videoQuota)
        );
        const blockSize = 5;
        let vi = 0;
        let pi = 0;
        while (publicPosts.length < limit && (vi < videoQuota || pi < photoQuota)) {
          for (let n = 0; n < blockSize && vi < videoQuota && publicPosts.length < limit; n++) {
            push(videoCandidates[vi++].seo);
          }
          for (let n = 0; n < blockSize && pi < photoQuota && publicPosts.length < limit; n++) {
            push(photoCandidates[pi++].seo);
          }
          if (vi >= videoQuota && pi >= photoQuota) break;
        }
        for (const c of [...videoCandidates.slice(vi), ...photoCandidates.slice(pi)]) {
          if (publicPosts.length >= limit) break;
          push(c.seo);
        }
      } else {
        for (const c of eligible) {
          if (publicPosts.length >= limit) break;
          push(c.seo);
        }
      }

      return {
        success: true,
        totalCandidates: candidates.length,
        posts: publicPosts,
      };
    });

    res.set("Cache-Control", "public, max-age=300, s-maxage=600, stale-while-revalidate=600");
    return res.status(200).json(cachedPayload);
  } catch (error) {
    console.error("Lỗi khi lấy sitemap bài viết:", error);
    return res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// In-memory 5-minute cache of StoryMusic tracks used as lightweight fallback audio for silent stock videos
let cachedStoryMusic = { tracks: [], fetchedAt: 0 };
async function getCachedStoryMusicTracks() {
  const now = Date.now();
  if (cachedStoryMusic.tracks.length > 0 && now - cachedStoryMusic.fetchedAt < 300_000) {
    return cachedStoryMusic.tracks;
  }
  const tracks = await StoryMusic.find()
    .select("nameMusic author image media duration")
    .lean();
  cachedStoryMusic = { tracks, fetchedAt: now };
  return tracks;
}

function stableHashIndex(str, mod) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return mod > 0 ? (h >>> 0) % mod : 0;
}

async function getCachedRealVideoPosts() {
  return getOrSetCache("reels:realVideos", 60_000, () =>
    Post.find({
      $or: [{ type: "video" }, { "media.type": "video" }],
    })
      .populate(
        "author",
        "username fullName profilePicture checkMark isPrivate email isFake isVirtual"
      )
      .sort({ createdAt: -1 })
      .lean()
  );
}

function isBotVideoAuthor(author) {
  if (!author) return false;
  const email =
    typeof author.email === "string" ? author.email.toLowerCase() : "";
  return Boolean(
    email.endsWith("@virtual.ig.local") || author.isFake || author.isVirtual
  );
}

function stripPrivateAuthorFields(author) {
  if (!author || typeof author !== "object") return author;
  const { email, isFake, isVirtual, ...publicAuthor } = author;
  void email;
  void isFake;
  void isVirtual;
  return publicAuthor;
}

function spaceAdjacentReelCreators(list) {
  const arr = list.slice();
  const getKey = (item) =>
    String(item?.author?._id || item?.author?.username || "");
  for (let i = 1; i < arr.length; i++) {
    const prevKey = getKey(arr[i - 1]);
    if (!prevKey || getKey(arr[i]) !== prevKey) continue;
    for (let j = i + 1; j < Math.min(arr.length, i + 14); j++) {
      if (getKey(arr[j]) !== prevKey) {
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
        break;
      }
    }
  }
  return arr;
}

async function getCachedExploreRealPosts() {
  return getOrSetCache("explore:realPosts", 60_000, () =>
    Post.find()
      .populate("author", "username fullName profilePicture checkMark isPrivate")
      .sort({ createdAt: -1 })
      .lean()
  );
}

// Lấy danh sách Reels (chỉ các bài viết dạng video, ưu tiên video thật tải lên + xoay ngẫu nhiên theo phiên)
export const getReels = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(
      48,
      Math.max(1, parseInt(String(req.query.limit || "14"), 10) || 14)
    );
    const loggedInUserId = req.user?.id?.toString() || null;
    const effectiveSeed =
      parseFeedSeed(req.query.seed) ||
      (Math.floor(Date.now() / 1_800_000) >>> 0) ||
      1;

    const [me, realVideoPosts, storyMusicTracks] = await Promise.all([
      loggedInUserId && mongoose.Types.ObjectId.isValid(loggedInUserId)
        ? User.findById(loggedInUserId).select("following").lean()
        : Promise.resolve(null),
      getCachedRealVideoPosts(),
      getCachedStoryMusicTracks(),
    ]);

    const followingSet = new Set(
      Array.isArray(me?.following) ? me.following.map((id) => id.toString()) : []
    );

    const blockedIds = await getBlockedAuthorIds(req.user?.id?.toString());
    const visibleReal = realVideoPosts.filter((post) => {
      if (blockedIds.has(String(post.author?._id))) return false;
      if (!post.author) return false;
      const authorId = post.author._id?.toString();
      if (
        post.author.isPrivate &&
        authorId !== loggedInUserId &&
        !followingSet.has(authorId)
      ) {
        return false;
      }
      return true;
    });

    // Deduplicate virtual reels against real DB video URLs so no real post video ever appears under a virtual user
    const realVideoUrlSet = new Set();
    for (const rp of visibleReal) {
      if (rp.fileUrl) realVideoUrlSet.add(rp.fileUrl);
      if (Array.isArray(rp.media)) {
        for (const m of rp.media) {
          if (m?.url) realVideoUrlSet.add(m.url);
        }
      }
    }

    // Strict quality-first recommendation tiers (each shuffled per session seed):
    // 1. Organic human-uploaded real DB videos (highest priority)
    // 2. Curated native-audio vertical videos (isPriorityRealVideo / hasNativeAudio === true)
    // 3. Bot-authored DB videos & silent stock videos strictly deprioritized at the tail
    const organicReal = seededShuffle(
      visibleReal.filter((p) => !isBotVideoAuthor(p.author)),
      effectiveSeed
    );
    const botReal = seededShuffle(
      visibleReal.filter((p) => isBotVideoAuthor(p.author)),
      (effectiveSeed ^ 0x3c6ef372) >>> 0
    );

    const dedupedVirtualReels = VIRTUAL_REELS_FEED.filter(
      (v) => v.fileUrl && !realVideoUrlSet.has(v.fileUrl)
    );
    const priorityVirtualReels = seededShuffle(
      dedupedVirtualReels.filter(
        (v) => v.isPriorityRealVideo === true || v.hasNativeAudio === true
      ),
      (effectiveSeed ^ 0x9e3779b9) >>> 0
    );
    const secondaryVirtualReels = seededShuffle(
      dedupedVirtualReels.filter(
        (v) => !v.isPriorityRealVideo && v.hasNativeAudio === false
      ),
      (effectiveSeed ^ 0x5bd1e995) >>> 0
    );

    // Blend organic real videos prominently (2 organic : 1 curated native-audio) so real human videos dominate early slides
    // while keeping continuous fresh variety and zero back-to-back repeats of the same creator.
    const primaryBlend = [];
    let oi = 0;
    let pi = 0;
    while (oi < organicReal.length || pi < priorityVirtualReels.length) {
      if (oi < organicReal.length) primaryBlend.push(organicReal[oi++]);
      if (oi < organicReal.length) primaryBlend.push(organicReal[oi++]);
      if (pi < priorityVirtualReels.length)
        primaryBlend.push(priorityVirtualReels[pi++]);
    }

    const orderedAll = [
      ...spaceAdjacentReelCreators(primaryBlend),
      ...botReal,
      ...secondaryVirtualReels,
    ];
    const total = orderedAll.length;
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const pageItems = orderedAll.slice(startIndex, endIndex);

    const enrichedList = await enrichPostsBatch(pageItems, loggedInUserId);

    const reels = enrichedList.map((enriched) => {
      const videoMedia = Array.isArray(enriched.media)
        ? enriched.media.find((m) => m?.type === "video" && m?.url)
        : null;
      const authorId = enriched.author?._id?.toString() || "";
      const hasNativeAudio = enriched.hasNativeAudio !== false;

      let fallbackAudio = null;
      if (!hasNativeAudio && storyMusicTracks.length > 0) {
        const track =
          storyMusicTracks[
          stableHashIndex(String(enriched._id), storyMusicTracks.length)
          ];
        if (track?.media) {
          fallbackAudio = {
            url: track.media,
            title: track.nameMusic,
            author: track.author,
            image: track.image,
          };
        }
      }

      return {
        ...enriched,
        author: stripPrivateAuthorFields(enriched.author),
        type: "video",
        fileUrl: videoMedia?.url || enriched.fileUrl,
        hasNativeAudio,
        fallbackAudio,
        isFollowing: Boolean(authorId && followingSet.has(authorId)),
      };
    });

    return res.status(200).json({
      success: true,
      reels,
      posts: reels,
      total,
      page,
      limit,
      hasMore: startIndex + limit < total,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách Reels:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy danh sách Reels",
    });
  }
};

// Precomputed unified virtual Explore feed combining Home posts + ALL Reels videos (deduped & varied)
const VIRTUAL_EXPLORE_FEED = (() => {
  const seen = new Set();
  const homeList = [];
  const reelsList = [];

  for (const p of VIRTUAL_HOME_FEED) {
    if (!p?._id || seen.has(p._id)) continue;
    seen.add(p._id);
    homeList.push(p);
  }
  for (const r of VIRTUAL_REELS_FEED) {
    if (!r?._id || seen.has(r._id)) continue;
    seen.add(r._id);
    reelsList.push(r);
  }

  // Interleave videos/Reels and multi-photo/photo posts evenly so every 4-column row matches ImageLyfeExplore rhythm
  const combined = [];
  let hi = 0;
  let ri = 0;
  while (hi < homeList.length || ri < reelsList.length) {
    if (ri < reelsList.length) combined.push(reelsList[ri++]);
    for (let k = 0; k < 2 && hi < homeList.length; k++) {
      combined.push(homeList[hi++]);
    }
    if (ri < reelsList.length) combined.push(reelsList[ri++]);
    if (hi < homeList.length) combined.push(homeList[hi++]);
  }
  return combined;
})();

// Lấy danh sách Khám phá tổng hợp TẤT CẢ bài viết (ảnh, carousel, video, Reels)
export const getExplore = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const limit = Math.min(
      48,
      Math.max(1, parseInt(String(req.query.limit || "24"), 10) || 24)
    );
    const loggedInUserId = req.user?.id?.toString() || null;
    const effectiveSeed =
      parseFeedSeed(req.query.seed) ||
      (Math.floor(Date.now() / 1_800_000) >>> 0) ||
      1;

    const [me, realPosts, storyMusicTracks] = await Promise.all([
      loggedInUserId && mongoose.Types.ObjectId.isValid(loggedInUserId)
        ? User.findById(loggedInUserId).select("following").lean()
        : Promise.resolve(null),
      getCachedExploreRealPosts(),
      getCachedStoryMusicTracks(),
    ]);

    const followingSet = new Set(
      Array.isArray(me?.following) ? me.following.map((id) => id.toString()) : []
    );

    const blockedIds = await getBlockedAuthorIds(loggedInUserId);
    const visibleReal = realPosts.filter((post) => {
      if (!post.author) return false;
      const authorId = post.author._id?.toString();
      if (blockedIds.has(authorId)) return false;
      if (
        post.author.isPrivate &&
        authorId !== loggedInUserId &&
        !followingSet.has(authorId)
      ) {
        return false;
      }
      return true;
    });

    // Interleave real posts into top page cleanly alongside freshly shuffled virtual Explore posts & Reels
    const pinnedFirst = visibleReal.slice(0, 2);
    const remainingReal = seededShuffle(
      visibleReal.slice(2),
      (effectiveSeed ^ 0x5bd1e995) >>> 0
    );
    const realIds = new Set(visibleReal.map((p) => p._id.toString()));
    const virtualList = seededShuffle(
      VIRTUAL_EXPLORE_FEED.filter((vp) => !realIds.has(String(vp._id))),
      effectiveSeed
    );

    const allOrdered = [
      ...seededShuffle([...pinnedFirst, ...virtualList.slice(0, 6)], (effectiveSeed ^ 0x1b873593) >>> 0),
      ...remainingReal,
      ...virtualList.slice(6),
    ];
    const total = allOrdered.length;
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const pageItems = allOrdered.slice(startIndex, endIndex);

    const enrichedList = await enrichPostsBatch(pageItems, loggedInUserId);

    const posts = enrichedList.map((enriched) => {
      const authorId = enriched.author?._id?.toString() || "";
      const hasNativeAudio = enriched.hasNativeAudio !== false;

      let fallbackAudio = null;
      if (enriched.type === "video" && !hasNativeAudio && storyMusicTracks.length > 0) {
        const track =
          storyMusicTracks[
          stableHashIndex(String(enriched._id), storyMusicTracks.length)
          ];
        if (track?.media) {
          fallbackAudio = {
            url: track.media,
            title: track.nameMusic,
            author: track.author,
            image: track.image,
          };
        }
      }

      return {
        ...enriched,
        hasNativeAudio,
        fallbackAudio,
        isFollowing: Boolean(authorId && followingSet.has(authorId)),
      };
    });

    return res.status(200).json({
      success: true,
      posts,
      total,
      page,
      limit,
      hasMore: endIndex < total,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách Khám phá:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy danh sách Khám phá",
    });
  }
};

// Toggle save/bookmark on any real or virtual post for the authenticated user
export const toggleSavePost = async (req, res) => {
  try {
    const userId = req.user?.id;
    const rawPostId = String(req.params?.postId || "").trim();
    if (!userId || !rawPostId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu thông tin bài viết cần lưu",
      });
    }

    const result = await toggleUserSavedPost(userId, rawPostId);
    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    return res.status(200).json({
      success: true,
      saved: result.saved,
      postId: result.postId,
      savedPostIds: result.savedPostIds,
    });
  } catch (error) {
    console.error("Lỗi khi lưu/bỏ lưu bài viết:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lưu bài viết",
    });
  }
};

// Fetch authenticated user's saved posts (both real DB posts and virtual posts)
export const getSavedPosts = async (req, res) => {
  try {
    const userId = req.user?.id;
    const user = await User.findById(userId).select("savedPosts").lean();
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    const savedIds = Array.isArray(user.savedPosts)
      ? Array.from(new Set(user.savedPosts.map((id) => String(id)).filter(Boolean)))
      : [];

    if (savedIds.length === 0) {
      return res.status(200).json({
        success: true,
        posts: [],
        savedPostIds: [],
      });
    }

    const realObjectIds = savedIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const dbPosts =
      realObjectIds.length > 0
        ? await Post.find({ _id: { $in: realObjectIds } })
            .populate("author", "username fullName profilePicture checkMark isPrivate")
            .populate("taggedUsers", "_id username fullName profilePicture checkMark")
            .lean()
        : [];
    const dbMap = new Map(dbPosts.map((p) => [String(p._id), p]));

    const orderedRaw = [];
    for (const id of savedIds) {
      if (isVirtualPostId(id)) {
        const vpost = getVirtualPostById(id);
        if (vpost) orderedRaw.push(vpost);
      } else {
        const found = dbMap.get(id);
        if (found) orderedRaw.push(found);
      }
    }

    const enriched = await enrichPostsBatch(orderedRaw, userId);

    return res.status(200).json({
      success: true,
      posts: enriched,
      savedPostIds: savedIds,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách bài viết đã lưu:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy danh sách đã lưu",
    });
  }
};

// Fetch posts where the specified user (ObjectId or username) is tagged
export const getTaggedPosts = async (req, res) => {
  try {
    const identifier = String(req.params.identifier || "").trim();
    const loggedInUserId = req.user?.id || null;

    if (!identifier) {
      return res.status(400).json({
        success: false,
        message: "Thiếu thông tin người dùng",
      });
    }

    let user = null;
    if (mongoose.Types.ObjectId.isValid(identifier)) {
      user = await User.findById(identifier).select("_id username isPrivate followers").lean();
    } else {
      user = await User.findOne({ username: identifier }).select("_id username isPrivate followers").lean();
    }

    if (!user) {
      return res.status(200).json({
        success: true,
        posts: [],
      });
    }

    const isOwner = loggedInUserId && String(loggedInUserId) === String(user._id);
    const isFollower =
      loggedInUserId &&
      Array.isArray(user.followers) &&
      user.followers.some((fid) => String(fid) === String(loggedInUserId));

    if (user.isPrivate && !isOwner && !isFollower) {
      return res.status(200).json({
        success: true,
        posts: [],
        isPrivate: true,
      });
    }

    const posts = await Post.find({ taggedUsers: user._id })
      .sort({ createdAt: -1 })
      .limit(60)
      .populate("author", "username fullName profilePicture checkMark isPrivate")
      .populate("taggedUsers", "_id username fullName profilePicture checkMark")
      .lean();

    const visiblePosts = posts.filter((p) => {
      if (!p.author?.isPrivate) return true;
      if (loggedInUserId && String(p.author._id) === String(loggedInUserId)) return true;
      return isOwner;
    });

    const enriched = await enrichPostsBatch(visiblePosts, loggedInUserId);

    return res.status(200).json({
      success: true,
      posts: enriched,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách bài viết được gắn thẻ:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi tải bài viết được gắn thẻ",
    });
  }
};

// Update tagged users on a post (author can replace tags; a tagged user can untag themselves)
export const updatePostTags = async (req, res) => {
  try {
    const userId = req.user?.id;
    const { postId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(postId)) {
      return res.status(400).json({
        success: false,
        message: "Bài viết không hỗ trợ gắn thẻ",
      });
    }

    const post = await Post.findById(postId);
    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy bài viết",
      });
    }

    const isAuthor = String(post.author) === String(userId);
    const removeSelf = Boolean(req.body?.removeSelf);

    if (removeSelf && !isAuthor) {
      post.taggedUsers = (post.taggedUsers || []).filter(
        (id) => String(id) !== String(userId)
      );
      await post.save();
    } else if (isAuthor) {
      const incoming = Array.isArray(req.body?.taggedUsers) ? req.body.taggedUsers : [];
      const validIds = Array.from(
        new Set(
          incoming
            .map((id) => String(id || "").trim())
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
        )
      ).slice(0, 20);
      const prevIds = new Set((post.taggedUsers || []).map((id) => String(id)));
      const docs =
        validIds.length > 0
          ? await User.find({ _id: { $in: validIds } }).select("_id").lean()
          : [];
      post.taggedUsers = docs.map((u) => u._id);
      await post.save();

      // Notify newly added tagged users
      const newlyAdded = docs
        .map((u) => String(u._id))
        .filter((id) => id !== String(userId) && !prevIds.has(id));
      if (newlyAdded.length > 0) {
        await Promise.allSettled(
          newlyAdded.map((uid) =>
            createNotification({
              userId: uid,
              type: "tag",
              fromUserId: userId,
              postId: post._id,
            })
          )
        );
      }
    } else {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền chỉnh sửa thẻ bài viết này",
      });
    }

    invalidateFeedCaches();
    await post.populate("taggedUsers", "_id username fullName profilePicture checkMark");

    return res.status(200).json({
      success: true,
      taggedUsers: (post.taggedUsers || []).map((u) => ({
        _id: String(u._id),
        username: u.username,
        fullName: u.fullName || "",
        profilePicture: u.profilePicture || "",
        checkMark: Boolean(u.checkMark),
      })),
    });
  } catch (error) {
    console.error("Lỗi khi cập nhật gắn thẻ bài viết:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi cập nhật gắn thẻ",
    });
  }
};
