import { User, Post, Comment, VirtualInteraction, IssueReport, Story } from '@imagelyfe/db';
import { VIRTUAL_USERS, EXTENDED_USERS, getVirtualUserByIdentifier, getVirtualPostById, getVirtualPostsByUsername, getBuffedFollowersForUsername, getVirtualStoryStatusMap, getCache, setCache, getOrSetCache, invalidateUserCaches, invalidateFeedCaches, formatGeoPlace, buildHasCheckMarkExpr, buildIsRealUserExpr, buildScoreExpr, isProfileIndexWorthy, pingPublicPaths } from '@imagelyfe/common';
import { resolveAssets, attachAssets, uploadImage, deleteMedia } from '@imagelyfe/media';
import mongoose from "mongoose";
import { ensureVirtualUserDoc } from "../services/virtualMessengerSeed.js";
import { createNotification } from "@imagelyfe/notification";
import { recordUserClientContext } from "../services/clientContext.js";
import { ensureEngagementScoresSynced } from "../services/userRanking.js";

let virtualMessengerSeeder = null;

export function setVirtualMessengerSeeder(fn) {
  if (typeof fn !== "function") {
    throw new Error("User service requires an injected ensureVirtualMessengerSeeded function");
  }
  virtualMessengerSeeder = fn;
}

function getVirtualMessengerSeeder() {
  if (!virtualMessengerSeeder) {
    throw new Error("User service requires an injected ensureVirtualMessengerSeeded function");
  }
  return virtualMessengerSeeder;
}

function buildVirtualFollowSample(virtualMeta, listType, realUsers = [], maxItems = 60) {
  if (!virtualMeta?.username || (VIRTUAL_USERS.length === 0 && EXTENDED_USERS.length === 0)) {
    return realUsers;
  }
  const targetTotal = Math.max(
    0,
    listType === "followers"
      ? Number(virtualMeta.followersCount || 0)
      : Number(virtualMeta.followingCount || 0)
  );
  const desiredVirtualCount = Math.min(maxItems, targetTotal);
  const seen = new Set([
    virtualMeta.username.toLowerCase(),
    ...realUsers.map((u) => String(u?.username || "").toLowerCase()),
  ]);

  let seed = 2166136261 >>> 0;
  const seedKey = `${virtualMeta.username}:${listType}`;
  for (let i = 0; i < seedKey.length; i++) {
    seed ^= seedKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }

  const sampled = [];
  const sampleFromPool = (pool, cap, step) => {
    if (!pool.length || sampled.length >= cap) return;
    let cursor = seed % pool.length;
    for (let tries = 0; tries < pool.length && sampled.length < cap; tries++) {
      const candidate = pool[cursor];
      cursor = (cursor + step) % pool.length;
      const uname = String(candidate?.username || "").toLowerCase();
      if (!uname || seen.has(uname)) continue;
      seen.add(uname);
      sampled.push({
        _id: candidate._id,
        username: candidate.username,
        fullName: candidate.fullName || candidate.username,
        profilePicture: candidate.profilePicture || "",
        checkMark: Boolean(candidate.checkMark),
        isPrivate: false,
        isVirtual: true,
      });
    }
  };

  // Prioritize curated real-looking VIRTUAL_USERS (with full posts/Reels/Stories/Highlights) first
  const curatedCount = Math.min(desiredVirtualCount, VIRTUAL_USERS.length);
  sampleFromPool(VIRTUAL_USERS, curatedCount, 7);

  // Fill remaining slots with EXTENDED_USERS (preferring migrated ImageKit avatars first)
  if (sampled.length < desiredVirtualCount) {
    const imagekitExtended = EXTENDED_USERS.filter((u) =>
      String(u?.profilePicture || "").includes("ik.imagekit.io")
    );
    sampleFromPool(imagekitExtended, desiredVirtualCount, 13);
  }
  if (sampled.length < desiredVirtualCount) {
    sampleFromPool(EXTENDED_USERS, desiredVirtualCount, 17);
  }

  return [...realUsers, ...sampled];
}

const getCookieClearOptions = () => {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: "Lax",
    path: "/",
  };
};

export const deleteUser = async (req, res) => {
  try {
    const userId = req.params.id;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    if (req.user.id !== userId && req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền xóa người dùng này",
      });
    }

    await User.findByIdAndDelete(userId);

    if (req.user.id === userId) {
      res.clearCookie("token", getCookieClearOptions());
    }

    res.status(200).json({
      success: true,
      message: "Đã xóa người dùng thành công",
    });
  } catch (error) {
    console.error("Lỗi khi xóa người dùng:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ",
    });
  }
};

function sanitizePublicUserProfile(user, { hidePrivateContent = false } = {}) {
  return {
    _id: user._id,
    id: user.id || String(user._id || ""),
    username: user.username || "",
    fullName: user.fullName || "",
    profilePicture: user.profilePicture || "",
    bio: user.bio || "",
    website: user.website || "",
    checkMark: Boolean(user.checkMark),
    isVerified: Boolean(user.isVerified),
    isPrivate: Boolean(user.isPrivate),
    showThreadsBadge: Boolean(user.showThreadsBadge),
    posts: hidePrivateContent
      ? []
      : Array.isArray(user.posts)
      ? user.posts
      : [],
    postsCount: Array.isArray(user.posts)
      ? user.posts.length
      : Number(user.postsCount || 0),
    followersCount: Number(user.followersCount || 0),
    followingCount: Number(user.followingCount || 0),
    isFollowing: Boolean(user.isFollowing),
    isBuffed: Boolean(user.isBuffed),
    isVirtual: Boolean(user.isVirtual),
    hasStories: hidePrivateContent ? false : Boolean(user.hasStories),
    hasViewedStories: hidePrivateContent
      ? false
      : Boolean(user.hasViewedStories),
    createdAt: user.createdAt || null,
  };
}

function toPublicVideoPosterUrl(url) {
  if (!url || typeof url !== "string") return "";
  if (url.includes("/video/upload/")) {
    return url
      .replace("/video/upload/", "/video/upload/so_0,f_jpg,q_auto/")
      .replace(/\.(mp4|mov|webm|m3u8)(\?.*)?$/i, ".jpg");
  }
  return "";
}

function extractPostThumbnail(post) {
  const mediaList = Array.isArray(post?.media) ? post.media : [];
  for (const item of mediaList) {
    if (!item?.url) continue;
    if (item.type === "video") {
      const poster = (item.posterUrl || "").trim() || toPublicVideoPosterUrl(item.url);
      if (poster) return poster;
    } else {
      return item.url;
    }
  }
  if (post?.fileUrl) {
    if (post.type === "video") {
      return (post.posterUrl || "").trim() || toPublicVideoPosterUrl(post.fileUrl);
    }
    return post.fileUrl;
  }
  return "";
}

export const getPublicProfileSeo = async (req, res) => {
  try {
    const rawIdentifier = String(req.params.identifier || "").trim();
    if (!rawIdentifier) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    let user = null;
    if (mongoose.Types.ObjectId.isValid(rawIdentifier)) {
      user = await User.findById(rawIdentifier)
        .select(
          "_id username fullName profilePicture bio website checkMark isVerified isPrivate followers following createdAt updatedAt email isFake isVirtual"
        )
        .lean();
    }
    if (!user) {
      user = await User.findOne({ username: rawIdentifier })
        .select(
          "_id username fullName profilePicture bio website checkMark isVerified isPrivate followers following createdAt updatedAt email isFake isVirtual"
        )
        .lean();
    }

    let virtualMeta = null;
    if (!user) {
      virtualMeta = getVirtualUserByIdentifier(rawIdentifier);
      if (!virtualMeta) {
        return res
          .status(404)
          .json({ success: false, message: "Không tìm thấy người dùng" });
      }
      user = await User.findOne({ username: virtualMeta.username })
        .select(
          "_id username fullName profilePicture bio website checkMark isVerified isPrivate followers following createdAt updatedAt email isFake isVirtual"
        )
        .lean();
    }

    if (!user && virtualMeta) {
      const vPosts = getVirtualPostsByUsername(virtualMeta._id) || [];
      const recentPosts = vPosts.slice(0, 12).map((p) => ({
        _id: String(p._id),
        caption: String(p.caption || "").trim().slice(0, 180),
        type: p.type === "video" ? "video" : "image",
        thumbnailUrl: extractPostThumbnail(p),
        createdAt: p.createdAt || null,
      }));
      res.set("Cache-Control", "public, max-age=300, s-maxage=600");
      return res.status(200).json({
        success: true,
        profile: {
          _id: String(virtualMeta._id),
          username: virtualMeta.username,
          fullName: virtualMeta.fullName || virtualMeta.username,
          bio: virtualMeta.bio || "",
          website: virtualMeta.website || "",
          profilePicture: virtualMeta.profilePicture || "",
          checkMark: Boolean(virtualMeta.checkMark),
          isPrivate: false,
          postsCount: vPosts.length,
          followersCount: Number(virtualMeta.followersCount || 0),
          followingCount: Number(virtualMeta.followingCount || 0),
          updatedAt: null,
          recentPosts,
          indexWorthy: isProfileIndexWorthy({
            bio: virtualMeta.bio || "",
            profilePicture: virtualMeta.profilePicture || "",
            postsCount: vPosts.length,
            recentPosts,
          }),
        },
      });
    }

    const isSeededVirtual = Boolean(
      user.email?.endsWith("@virtual.ig.local") || user.isFake || user.isVirtual
    );
    if (!virtualMeta && isSeededVirtual) {
      virtualMeta = getVirtualUserByIdentifier(user.username);
    }

    const isPrivate = Boolean(user.isPrivate);
    const realPostsCount = await Post.countDocuments({ author: user._id });
    const vPosts = virtualMeta
      ? getVirtualPostsByUsername(virtualMeta._id) || []
      : [];

    let recentPosts = [];
    if (!isPrivate) {
      const dbRecent = await Post.find({ author: user._id })
        .sort({ createdAt: -1 })
        .limit(12)
        .select("_id caption desc type fileUrl media createdAt")
        .lean();
      recentPosts = [
        ...dbRecent.map((p) => ({
          _id: String(p._id),
          caption: String(p.caption || p.desc || "").trim().slice(0, 180),
          type: p.type === "video" ? "video" : "image",
          thumbnailUrl: extractPostThumbnail(p),
          createdAt: p.createdAt || null,
        })),
        ...vPosts.slice(0, Math.max(0, 12 - dbRecent.length)).map((p) => ({
          _id: String(p._id),
          caption: String(p.caption || "").trim().slice(0, 180),
          type: p.type === "video" ? "video" : "image",
          thumbnailUrl: extractPostThumbnail(p),
          createdAt: p.createdAt || null,
        })),
      ];
    }

    const realFollowersLen = Array.isArray(user.followers)
      ? user.followers.length
      : 0;
    const realFollowingLen = Array.isArray(user.following)
      ? user.following.length
      : 0;

    res.set("Cache-Control", "public, max-age=300, s-maxage=600");
    return res.status(200).json({
      success: true,
      profile: {
        _id: String(user._id),
        username: user.username,
        fullName: user.fullName || user.username,
        bio: user.bio || "",
        website: user.website || "",
        profilePicture: user.profilePicture || "",
        checkMark: Boolean(user.checkMark || virtualMeta?.checkMark),
        isPrivate,
        postsCount: realPostsCount + vPosts.length,
        followersCount:
          (virtualMeta
            ? Number(virtualMeta.followersCount || 0)
            : getBuffedFollowersForUsername(user.username)) + realFollowersLen,
        followingCount:
          (virtualMeta?.followingCount || 0) + realFollowingLen,
        updatedAt: user.updatedAt || user.createdAt || null,
        recentPosts,
        indexWorthy: isProfileIndexWorthy({
          bio: user.bio || "",
          profilePicture: user.profilePicture || "",
          postsCount: realPostsCount + vPosts.length,
          recentPosts,
        }),
      },
    });
  } catch (error) {
    console.error("Lỗi khi lấy SEO trang cá nhân:", error);
    return res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

// Public paginated directory of index-worthy profiles (SSR grids for /posts, /explore, /reels, home).
export const getPublicProfileDirectory = async (req, res) => {
  try {
    const requestedLimit = Number.parseInt(String(req.query.limit || "48"), 10);
    const limit = Number.isNaN(requestedLimit)
      ? 48
      : Math.min(Math.max(requestedLimit, 1), 200);
    const requestedPage = Number.parseInt(String(req.query.page || "1"), 10);
    const page = Number.isNaN(requestedPage) ? 1 : Math.max(1, requestedPage);

    const virtualUsernames = new Set(
      [...VIRTUAL_USERS, ...EXTENDED_USERS].map((u) => String(u.username || "").toLowerCase())
    );

    const realDocs = await User.find({
      isPrivate: { $ne: true },
      username: { $exists: true, $ne: "" },
    })
      .sort({ updatedAt: -1, createdAt: -1 })
      .select("username fullName bio profilePicture checkMark email isFake isVirtual")
      .lean();

    const realPostCounts = await Post.aggregate([
      { $group: { _id: "$author", count: { $sum: 1 } } },
    ]);
    const postCountByAuthor = new Map(
      realPostCounts.map((row) => [String(row._id), row.count])
    );

    const all = [];
    const seen = new Set();
    for (const u of realDocs) {
      const uname = String(u.username || "").trim();
      if (!uname || seen.has(uname.toLowerCase())) continue;
      const isVirtualDoc =
        String(u.email || "").toLowerCase().endsWith("@virtual.ig.local") ||
        Boolean(u.isFake) ||
        Boolean(u.isVirtual) ||
        virtualUsernames.has(uname.toLowerCase());
      if (isVirtualDoc) continue;
      const count = postCountByAuthor.get(String(u._id)) || 0;
      if (count <= 0) continue;
      const profile = {
        username: uname,
        fullName: u.fullName || uname,
        profilePicture: u.profilePicture || "",
        checkMark: Boolean(u.checkMark),
        postsCount: count,
      };
      if (!profile.profilePicture) continue;
      seen.add(uname.toLowerCase());
      all.push(profile);
    }

    for (const vu of VIRTUAL_USERS) {
      const uname = String(vu?.username || "").trim();
      if (!uname || seen.has(uname.toLowerCase())) continue;
      const vPosts = getVirtualPostsByUsername(uname) || [];
      if (vPosts.length === 0) continue;
      seen.add(uname.toLowerCase());
      all.push({
        username: uname,
        fullName: vu.fullName || uname,
        profilePicture: vu.profilePicture || "",
        checkMark: Boolean(vu.checkMark),
        postsCount: vPosts.length,
      });
    }

    const start = (page - 1) * limit;
    const items = all.slice(start, start + limit);
    res.set("Cache-Control", "public, max-age=120, s-maxage=300");
    return res.status(200).json({
      success: true,
      total: all.length,
      page,
      limit,
      hasMore: start + limit < all.length,
      users: items,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách hồ sơ công khai:", error);
    return res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

export const getPublicSitemapUsers = async (req, res) => {
  try {
    const requestedLimit = Number.parseInt(String(req.query.limit || "200"), 10);
    const limit = Number.isNaN(requestedLimit)
      ? 200
      : Math.min(Math.max(requestedLimit, 1), 5000);
    const includeExtended = String(req.query.includeAll || "") === "1";

    const cacheKey = `sitemap:users:${limit}:${includeExtended ? 1 : 0}`;
    const payload = await getOrSetCache(cacheKey, 300_000, async () => {
      const dbUserDocs = await User.find({
        isPrivate: { $ne: true },
        username: { $exists: true, $ne: "" },
      })
        .sort({ updatedAt: -1, createdAt: -1 })
        .limit(5000)
        .select("_id username fullName bio profilePicture checkMark email isFake isVirtual updatedAt createdAt")
        .lean();

      const realPostsAuthorIds = new Set();
      const realPostAuthorRows = await Post.aggregate([
        { $group: { _id: "$author", count: { $sum: 1 } } },
      ]);
      for (const row of realPostAuthorRows) {
        if (row.count > 0) realPostsAuthorIds.add(String(row._id));
      }

      const seen = new Set();
      const users = [];
      const virtualUsernames = new Set(
        [...VIRTUAL_USERS, ...EXTENDED_USERS].map((u) => String(u.username || "").toLowerCase())
      );

      const pushIfWorthy = (candidate, isReal = false) => {
        const uname = String(candidate.username || "").trim();
        if (!uname || seen.has(uname.toLowerCase())) return;
        seen.add(uname.toLowerCase());
        if (uname.includes("@")) return;
        if (isReal && !candidate.postsCount && !candidate.bio?.trim()) return;
        if (!isReal && !isProfileIndexWorthy(candidate)) return;
        users.push({
          username: uname,
          fullName: candidate.fullName || uname,
          bio: candidate.bio || "",
          profilePicture: candidate.profilePicture || "",
          postsCount: candidate.postsCount || 0,
          // Never fabricate a date: unknown/virtual profile dates stay null so the sitemap omits lastmod.
          updatedAt: candidate.updatedAt || null,
        });
      };

      for (const u of dbUserDocs) {
        const uname = String(u.username || "").trim();
        if (!uname) continue;
        const isVirtualDoc =
          String(u.email || "").toLowerCase().endsWith("@virtual.ig.local") ||
          Boolean(u.isFake) ||
          Boolean(u.isVirtual) ||
          virtualUsernames.has(uname.toLowerCase());
        if (isVirtualDoc) continue;
        const hasRealPosts = realPostsAuthorIds.has(String(u._id));
        pushIfWorthy(
          {
            username: uname,
            fullName: u.fullName,
            bio: u.bio || "",
            profilePicture: u.profilePicture || "",
            postsCount: hasRealPosts ? 1 : 0,
            updatedAt: u.updatedAt || u.createdAt || null,
          },
          true
        );
      }

      const personaPool = includeExtended
        ? [...VIRTUAL_USERS, ...EXTENDED_USERS]
        : VIRTUAL_USERS;
      for (const vu of personaPool) {
        if (users.length >= limit) break;
        const vPosts = getVirtualPostsByUsername(vu.username) || [];
        pushIfWorthy({
          username: vu.username,
          fullName: vu.fullName,
          bio: vu.bio || "",
          profilePicture: vu.profilePicture || "",
          postsCount: vPosts.length,
          updatedAt: null,
        });
      }

      return {
        success: true,
        total: users.length,
        users: users.slice(0, limit),
      };
    });

    res.set("Cache-Control", "public, max-age=300, s-maxage=600, stale-while-revalidate=600");
    return res.status(200).json(payload);
  } catch (error) {
    console.error("Lỗi khi lấy sitemap người dùng:", error);
    return res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

export const getUser = async (req, res) => {
  try {
    const { identifier } = req.params;
    const viewerId = req.user?.id?.toString() || null;
    const cacheKey = `user:profile:${String(identifier || "").toLowerCase()}:${viewerId || "anon"}`;
    const cachedProfile = getCache(cacheKey);
    if (cachedProfile !== undefined) {
      return res.status(200).json(cachedProfile);
    }

    let user = null;
    const isValidObjectId = mongoose.Types.ObjectId.isValid(identifier);

    if (isValidObjectId) {
      user = await User.findById(identifier)
        .select("-password")
        .populate(
          "archivedStories",
          "media mediaType caption createdAt viewCount"
        )
        .lean();
    }

    if (!user) {
      user = await User.findOne({ username: identifier })
        .select("-password")
        .populate(
          "archivedStories",
          "media mediaType caption createdAt viewCount"
        )
        .lean();
    }

    // Nếu không tìm thấy user thật, thử tìm persona cộng đồng (và kiểm tra bản ghi DB theo username)
    if (!user) {
      const virtualUser = getVirtualUserByIdentifier(identifier);
      if (virtualUser) {
        user = await User.findOne({ username: virtualUser.username })
          .select("-password")
          .populate(
            "archivedStories",
            "media mediaType caption createdAt viewCount"
          )
          .lean();
        if (!user) {
          const virtualStoryStatus = getVirtualStoryStatusMap(viewerId).get(
            virtualUser.username
          );
          const payload = {
            success: true,
            user: sanitizePublicUserProfile({
              ...virtualUser,
              isFollowing: false,
              hasStories: Boolean(virtualStoryStatus?.hasStory),
              hasViewedStories: Boolean(virtualStoryStatus?.hasViewedStories),
            }),
          };
          setCache(cacheKey, payload, 45_000);
          return res.status(200).json(payload);
        }
      } else {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy người dùng",
        });
      }
    }

    // Đồng bộ danh sách post thật + story đang hoạt động SONG SONG
    const now = new Date();
    const storyFilter = {
      author: user._id,
      isArchived: false,
    };
    if (user.username !== "vanloc19_6") {
      storyFilter.expiresAt = { $gt: now };
    }

    const [realPosts, activeUserStories] = await Promise.all([
      Post.find({ author: user._id }).select("_id").lean(),
      Story.find(storyFilter).select("_id viewers").lean(),
    ]);

    const isSeededVirtual = Boolean(
      user.email?.endsWith("@virtual.ig.local") || user.isFake || user.isVirtual
    );
    const virtualMeta = isSeededVirtual
      ? getVirtualUserByIdentifier(user.username)
      : null;

    if (virtualMeta) {
      const realPostIds = realPosts.map((p) => p._id.toString());
      user.posts = [...realPostIds, ...(virtualMeta.posts || [])];
      const realFollowersLen = Array.isArray(user.followers)
        ? user.followers.length
        : 0;
      const realFollowingLen = Array.isArray(user.following)
        ? user.following.length
        : 0;
      user.followersCount = (virtualMeta.followersCount || 0) + realFollowersLen;
      user.followingCount = (virtualMeta.followingCount || 0) + realFollowingLen;
      user.checkMark = Boolean(user.checkMark || virtualMeta.checkMark);
      user.isVirtual = true;
    } else {
      const buffedFollowers = getBuffedFollowersForUsername(user.username);
      user.posts = realPosts.map((p) => p._id);
      user.followersCount =
        buffedFollowers +
        (Array.isArray(user.followers) ? user.followers.length : 0);
      user.followingCount = Array.isArray(user.following)
        ? user.following.length
        : 0;
    }
    user.isFollowing = Boolean(
      viewerId &&
        Array.isArray(user.followers) &&
        user.followers.some((f) => f?.toString() === viewerId)
    );
    user.isBuffed = false;

    user.archivedStories = user.archivedStories || [];
    user.archivedStoriesCount = user.archivedStories.length;
    user.archivedStories.sort((a, b) => b.createdAt - a.createdAt);

    const virtualStoryStatus = virtualMeta
      ? getVirtualStoryStatusMap(viewerId).get(user.username)
      : null;
    user.hasStories =
      activeUserStories.length > 0 || Boolean(virtualStoryStatus?.hasStory);
    user.hasViewedStories =
      activeUserStories.length > 0
        ? Boolean(
            viewerId &&
              activeUserStories.every((s) =>
                s.viewers?.some((v) => (v.user || v._id)?.toString() === viewerId)
              )
          )
        : Boolean(virtualStoryStatus?.hasViewedStories);

    const isOwner = Boolean(
      viewerId && user._id && viewerId === user._id.toString()
    );
    const hidePrivateContent = Boolean(
      user.isPrivate && !isOwner && !user.isFollowing
    );

    const payload = {
      success: true,
      user: isOwner
        ? user
        : sanitizePublicUserProfile(user, { hidePrivateContent }),
    };
    setCache(cacheKey, payload, 30_000);
    res.status(200).json(payload);
  } catch (error) {
    console.error("Lỗi khi lấy thông tin người dùng:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ",
    });
  }
};

// Upload avatar
export const uploadAvatar = async (req, res) => {
  try {
    const userId = req.user.id;

    const verified = req.body?.assets && await resolveAssets(userId,'avatar',req.body);
    if (!verified && !req.file) {
      return res
        .status(400)
        .json({ success: false, message: "Không có file nào được tải lên" });
    }

    const userToUpdate = await User.findById(userId);
    if (!userToUpdate) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const result = verified?.[0] || await uploadImage(req.file.path, "avatars");

    const request = verified && req.body.clientRequestId;
    const updatedUser = await User.findOneAndUpdate(
      { _id:userId, ...(request ? {avatarRequests:{$ne:request}} : {}), profilePicture:userToUpdate.profilePicture },
      {
        ...(request ? {$addToSet:{avatarRequests:request}} : {}),
        profilePicture: result.secure_url,
        profilePicturePublicId: result.publicId,
        profilePictureProvider: result.provider,
        profilePictureStorageKey: result.storageKey,
      },
      { new: true }
    )
      .select("-password")
      .lean();

    if (!updatedUser) {
      const saved = request && await User.findOne({_id:userId,avatarRequests:request}).select('profilePicture');
      if (saved) return res.json({success:true,profilePicture:saved.profilePicture});
      return res.status(409).json({message:'Ảnh đại diện đã thay đổi.'});
    }
    if (request) await attachAssets(userId,request,[req.body.assets[0].assetId]);
    if (userToUpdate.profilePicturePublicId && userToUpdate.profilePicturePublicId !== result.publicId) {
      await deleteMedia({provider:userToUpdate.profilePictureProvider,storageKey:userToUpdate.profilePictureStorageKey,
        publicId:userToUpdate.profilePicturePublicId,url:userToUpdate.profilePicture,resourceType:'image'})
        .catch(()=>console.warn('Chưa dọn được ảnh đại diện cũ.'));
    }
    res.status(200).json({
      success: true,
      message: "Tải ảnh đại diện thành công",
      profilePicture: updatedUser.profilePicture,
      user: updatedUser,
    });
    invalidateUserCaches(userId);
    if (updatedUser?.username) invalidateUserCaches(updatedUser.username);
    invalidateFeedCaches();
  } catch (error) {
    if (error.uploadStatus) return res.status(error.uploadStatus).json({success:false,message:error.message});
    console.error('Lỗi khi upload avatar:', error.name);
    res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi tải ảnh đại diện" });
  }
};

// Xóa avatar
export const deleteAvatar = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const previous = { provider: user.profilePictureProvider, storageKey: user.profilePictureStorageKey,
      publicId: user.profilePicturePublicId, url: user.profilePicture, resourceType: 'image' };
    user.profilePicture = User.schema.path("profilePicture").defaultValue;
    user.profilePicturePublicId = null;
    user.profilePictureProvider = null;
    user.profilePictureStorageKey = null;
    await user.save();
    if (previous.publicId) await deleteMedia(previous).catch(() => console.warn('Chưa dọn được ảnh đại diện cũ.'));

    const userResponse = user.toObject();
    delete userResponse.password;

    res.status(200).json({
      success: true,
      message: "Đã xóa ảnh đại diện",
      profilePicture: userResponse.profilePicture,
      user: userResponse,
    });
    invalidateUserCaches(userId);
    if (userResponse?.username) invalidateUserCaches(userResponse.username);
    invalidateFeedCaches();
  } catch (error) {
    console.error("Lỗi khi xóa avatar:", error);
    res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi xóa ảnh đại diện" });
  }
};

export const updateBio = async (req, res) => {
  try {
    const userId = req.user.id;
    const { bio } = req.body;

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { bio: bio || "" },
      { new: true, runValidators: true }
    )
      .select("-password")
      .lean();

    if (!updatedUser) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    invalidateUserCaches(userId);
    if (updatedUser?.username) invalidateUserCaches(updatedUser.username);
    if (updatedUser?.username && !updatedUser.isPrivate) {
      void pingPublicPaths([`/${encodeURIComponent(updatedUser.username)}`]).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: "Cập nhật bio thành công",
      user: updatedUser,
    });
  } catch (error) {
    console.error("Lỗi khi cập nhật bio:", error);
    if (error.name === "ValidationError") {
      return res
        .status(400)
        .json({ success: false, message: "Dữ liệu không hợp lệ", errors: error.errors });
    }
    res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi cập nhật bio" });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      username,
      fullName,
      bio,
      website,
      gender,
      email,
      phoneNumber,
      isPrivate,
      showThreadsBadge,
      showActivityStatus,
      notificationPreferences,
      language,
    } = req.body;

    const currentUser = await User.findById(userId);
    if (!currentUser) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const updateFields = {};

    if (typeof username === "string") {
      const normalizedUsername = username.trim().toLowerCase();
      if (normalizedUsername !== (currentUser.username || "").toLowerCase()) {
        if (normalizedUsername.length < 3 || normalizedUsername.length > 30) {
          return res.status(400).json({
            success: false,
            message: "Tên người dùng phải dài từ 3 đến 30 ký tự",
          });
        }
        if (
          !/^[a-z0-9._]+$/.test(normalizedUsername) ||
          normalizedUsername.startsWith(".") ||
          normalizedUsername.endsWith(".") ||
          normalizedUsername.includes("..")
        ) {
          return res.status(400).json({
            success: false,
            message:
              "Tên người dùng chỉ gồm chữ thường, số, dấu chấm (.) và gạch dưới (_)",
          });
        }
        const escaped = normalizedUsername.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );
        const existingUsername = await User.findOne({
          username: new RegExp(`^${escaped}$`, "i"),
          _id: { $ne: userId },
        }).lean();
        if (existingUsername) {
          return res.status(409).json({
            success: false,
            message: "Tên người dùng này đã có người sử dụng",
          });
        }
        updateFields.username = normalizedUsername;
      }
    }

    if (typeof fullName === "string") {
      const trimmedName = fullName.trim();
      if (!trimmedName) {
        return res
          .status(400)
          .json({ success: false, message: "Họ tên không được để trống" });
      }
      if (trimmedName.length > 60) {
        return res
          .status(400)
          .json({ success: false, message: "Họ tên tối đa 60 ký tự" });
      }
      updateFields.fullName = trimmedName;
    }

    if (typeof bio === "string") {
      if (bio.length > 150) {
        return res
          .status(400)
          .json({ success: false, message: "Tiểu sử tối đa 150 ký tự" });
      }
      updateFields.bio = bio;
    }

    if (typeof website === "string") {
      const trimmedSite = website.trim();
      if (trimmedSite.length > 200) {
        return res
          .status(400)
          .json({ success: false, message: "Trang web tối đa 200 ký tự" });
      }
      updateFields.website = trimmedSite;
    }

    if (typeof gender === "string") {
      const allowedGenders = ["male", "female", "custom", "prefer_not_to_say"];
      if (!allowedGenders.includes(gender)) {
        return res
          .status(400)
          .json({ success: false, message: "Giá trị giới tính không hợp lệ" });
      }
      updateFields.gender = gender;
    }

    if (typeof email === "string") {
      const normalizedEmail = email.trim().toLowerCase();
      if (normalizedEmail && normalizedEmail !== (currentUser.email || "").toLowerCase()) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(normalizedEmail)) {
          return res
            .status(400)
            .json({ success: false, message: "Địa chỉ email không hợp lệ" });
        }
        const existingEmail = await User.findOne({
          email: normalizedEmail,
          _id: { $ne: userId },
        }).lean();
        if (existingEmail) {
          return res
            .status(409)
            .json({ success: false, message: "Email này đã được sử dụng" });
        }
        updateFields.email = normalizedEmail;
      }
    }

    if (typeof phoneNumber === "string") {
      const normalizedPhone = phoneNumber.trim();
      if (normalizedPhone && normalizedPhone !== (currentUser.phoneNumber || "")) {
        const existingPhone = await User.findOne({
          phoneNumber: normalizedPhone,
          _id: { $ne: userId },
        }).lean();
        if (existingPhone) {
          return res
            .status(409)
            .json({ success: false, message: "Số điện thoại này đã được sử dụng" });
        }
        updateFields.phoneNumber = normalizedPhone;
      }
    }

    if (typeof isPrivate === "boolean") {
      updateFields.isPrivate = isPrivate;
    }

    if (typeof showThreadsBadge === "boolean") {
      updateFields.showThreadsBadge = showThreadsBadge;
    }

    if (typeof showActivityStatus === "boolean") {
      updateFields.showActivityStatus = showActivityStatus;
    }

    if (notificationPreferences && typeof notificationPreferences === "object") {
      const currentPrefs = currentUser.notificationPreferences?.toObject
        ? currentUser.notificationPreferences.toObject()
        : currentUser.notificationPreferences || {};
      const nextPrefs = { ...currentPrefs };
      for (const key of ["pauseAll", "likes", "comments", "follows", "messages"]) {
        if (typeof notificationPreferences[key] === "boolean") {
          nextPrefs[key] = notificationPreferences[key];
        }
      }
      updateFields.notificationPreferences = nextPrefs;
    }

    if (typeof language === "string" && ["vi", "en"].includes(language)) {
      updateFields.language = language;
    }

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: updateFields },
      { new: true, runValidators: true }
    )
      .select("-password")
      .lean();

    invalidateUserCaches(userId);
    if (currentUser?.username) invalidateUserCaches(currentUser.username);
    if (updatedUser?.username) invalidateUserCaches(updatedUser.username);
    invalidateFeedCaches();
    if (updatedUser?.username && !updatedUser.isPrivate) {
      const profilePaths = [`/${encodeURIComponent(updatedUser.username)}`];
      if (currentUser?.username && currentUser.username !== updatedUser.username) {
        profilePaths.push(`/${encodeURIComponent(currentUser.username)}`);
      }
      void pingPublicPaths(profilePaths).catch(() => {});
    }

    const updatedRealFollowers = Array.isArray(updatedUser?.followers)
      ? updatedUser.followers.length
      : 0;
    const updatedRealFollowing = Array.isArray(updatedUser?.following)
      ? updatedUser.following.length
      : 0;

    return res.status(200).json({
      success: true,
      message: "Đã lưu thay đổi",
      user: updatedUser
        ? {
            ...updatedUser,
            followersCount:
              updatedRealFollowers +
              getBuffedFollowersForUsername(updatedUser.username),
            followingCount: updatedRealFollowing,
          }
        : updatedUser,
    });
  } catch (error) {
    console.error("Lỗi khi cập nhật hồ sơ:", error);
    if (error.code === 11000) {
      return res
        .status(409)
        .json({ success: false, message: "Thông tin liên hệ đã tồn tại" });
    }
    if (error.name === "ValidationError") {
      return res
        .status(400)
        .json({ success: false, message: "Dữ liệu không hợp lệ" });
    }
    return res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi cập nhật hồ sơ" });
  }
};

export const changePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập mật khẩu hiện tại và mật khẩu mới",
      });
    }

    if (typeof newPassword !== "string" || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu mới phải có ít nhất 6 ký tự",
      });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu mới không được trùng mật khẩu hiện tại",
      });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    if (user.authType && user.authType !== "local") {
      return res.status(400).json({
        success: false,
        message: `Tài khoản đăng nhập bằng ${user.authType} không hỗ trợ đổi mật khẩu tại đây`,
      });
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu hiện tại không chính xác",
      });
    }

    user.password = newPassword;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Đổi mật khẩu thành công",
    });
  } catch (error) {
    console.error("Lỗi khi đổi mật khẩu:", error);
    return res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi đổi mật khẩu" });
  }
};

export const toggleFollowUser = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const param = req.params.id;

    let targetUser;

    if (mongoose.Types.ObjectId.isValid(param)) {
      targetUser = await User.findById(param).select("username followers");
    }
    if (!targetUser) {
      targetUser = await User.findOne({ username: param }).select(
        "username followers"
      );
    }
    if (!targetUser) {
      targetUser = await ensureVirtualUserDoc(param);
    }

    if (!targetUser) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng mục tiêu." });
    }

    if (currentUserId === targetUser._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "Bạn không thể tự tương tác với chính mình theo cách này.",
      });
    }

    const currentUser = await User.findById(currentUserId).select("following");

    if (!currentUser) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng hiện tại." });
    }

    const isCurrentlyFollowing = currentUser.following.includes(targetUser._id);

    let message;
    let actionStatus;

    if (isCurrentlyFollowing) {
      await User.findByIdAndUpdate(currentUserId, {
        $pull: { following: targetUser._id },
      });
      await User.findByIdAndUpdate(targetUser._id, {
        $pull: { followers: currentUserId },
      });
      message = `Đã hủy theo dõi ${targetUser.username} thành công.`;
      actionStatus = "unfollowed";
    } else {
      await User.findByIdAndUpdate(currentUserId, {
        $addToSet: { following: targetUser._id },
      });
      await User.findByIdAndUpdate(targetUser._id, {
        $addToSet: { followers: currentUserId },
      });
      message = `Đã theo dõi ${targetUser.username} thành công.`;
      actionStatus = "followed";
      await createNotification({
        user: targetUser._id,
        type: "follow",
        fromUser: currentUserId,
      });
    }

    invalidateUserCaches(currentUserId);
    invalidateUserCaches(targetUser._id.toString());
    if (targetUser.username) invalidateUserCaches(targetUser.username);

    return res.status(200).json({
      success: true,
      message,
      action: actionStatus,
      followUser: actionStatus === "followed",
    });
  } catch (error) {
    console.error("Lỗi khi xử lý theo dõi/hủy theo dõi:", error);
    if (error.name === "CastError" && error.kind === "ObjectId") {
      return res
        .status(400)
        .json({ success: false, message: "ID người dùng không hợp lệ." });
    }
    return res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi xử lý yêu cầu." });
  }
};

export const getFollowing = async (req, res) => {
  try {
    const userId = req.params.id;
    let user = null;

    if (mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId)
        .populate({
          path: "following",
          select: "username fullName profilePicture checkMark isPrivate",
        })
        .select("username fullName email isFake isVirtual following")
        .lean();
    }
    if (!user) {
      user = await User.findOne({ username: userId })
        .populate({
          path: "following",
          select: "username fullName profilePicture checkMark isPrivate",
        })
        .select("username fullName email isFake isVirtual following")
        .lean();
    }

    const virtualFallback = !user ? getVirtualUserByIdentifier(userId) : null;
    if (!user && virtualFallback) {
      user = await User.findOne({ username: virtualFallback.username })
        .populate({
          path: "following",
          select: "username fullName profilePicture checkMark isPrivate",
        })
        .select("username fullName email isFake isVirtual following")
        .lean();
    }

    if (!user && !virtualFallback) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const isSeededVirtual = Boolean(
      !user || user.email?.endsWith("@virtual.ig.local") || user.isFake || user.isVirtual
    );
    const virtualMeta = isSeededVirtual
      ? getVirtualUserByIdentifier(user?.username || virtualFallback?.username)
      : null;
    const realFollowing = Array.isArray(user?.following) ? user.following : [];

    if (virtualMeta) {
      const mergedFollowing = buildVirtualFollowSample(
        virtualMeta,
        "following",
        realFollowing
      );
      const totalCount = (virtualMeta.followingCount || 0) + realFollowing.length;
      return res.status(200).json({
        success: true,
        message: `Lấy danh sách đang theo dõi của ${virtualMeta.username} thành công`,
        username: user?.username || virtualMeta.username,
        fullName: user?.fullName || virtualMeta.fullName,
        totalFollowingCount: totalCount,
        realFollowingCount: realFollowing.length,
        displayedFollowingCount: totalCount,
        following: mergedFollowing,
      });
    }

    res.status(200).json({
      success: true,
      message: `Lấy danh sách đang theo dõi của ${user.username} thành công`,
      username: user.username,
      fullName: user.fullName,
      totalFollowingCount: realFollowing.length,
      realFollowingCount: realFollowing.length,
      displayedFollowingCount: realFollowing.length,
      following: realFollowing,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách đang theo dõi:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy danh sách đang theo dõi",
    });
  }
};

export const getFollowers = async (req, res) => {
  try {
    const userId = req.params.id;
    let user = null;

    if (mongoose.Types.ObjectId.isValid(userId)) {
      user = await User.findById(userId)
        .populate({
          path: "followers",
          select: "username fullName profilePicture checkMark isPrivate",
        })
        .select("username fullName email isFake isVirtual followers")
        .lean();
    }
    if (!user) {
      user = await User.findOne({ username: userId })
        .populate({
          path: "followers",
          select: "username fullName profilePicture checkMark isPrivate",
        })
        .select("username fullName email isFake isVirtual followers")
        .lean();
    }

    const virtualFallback = !user ? getVirtualUserByIdentifier(userId) : null;
    if (!user && virtualFallback) {
      user = await User.findOne({ username: virtualFallback.username })
        .populate({
          path: "followers",
          select: "username fullName profilePicture checkMark isPrivate",
        })
        .select("username fullName email isFake isVirtual followers")
        .lean();
    }

    if (!user && !virtualFallback) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const isSeededVirtual = Boolean(
      !user || user.email?.endsWith("@virtual.ig.local") || user.isFake || user.isVirtual
    );
    const virtualMeta = isSeededVirtual
      ? getVirtualUserByIdentifier(user?.username || virtualFallback?.username)
      : null;
    const realFollowers = Array.isArray(user?.followers) ? user.followers : [];

    if (virtualMeta) {
      const mergedFollowers = buildVirtualFollowSample(
        virtualMeta,
        "followers",
        realFollowers
      );
      const totalCount = (virtualMeta.followersCount || 0) + realFollowers.length;
      return res.status(200).json({
        success: true,
        message: `Lấy danh sách người theo dõi của ${virtualMeta.username} thành công`,
        username: user?.username || virtualMeta.username,
        fullName: user?.fullName || virtualMeta.fullName,
        totalFollowersCount: totalCount,
        realFollowersCount: realFollowers.length,
        displayedFollowersCount: totalCount,
        isBuffed: false,
        followers: mergedFollowers,
      });
    }

    const buffedRealFollowers = getBuffedFollowersForUsername(user.username);
    const totalRealFollowersCount = buffedRealFollowers + realFollowers.length;
    const displayFollowersList =
      buffedRealFollowers > 0
        ? buildVirtualFollowSample(
            { username: user.username, followersCount: buffedRealFollowers },
            "followers",
            realFollowers
          )
        : realFollowers;

    res.status(200).json({
      success: true,
      message: `Lấy danh sách người theo dõi của ${user.username} thành công`,
      username: user.username,
      fullName: user.fullName,
      totalFollowersCount: totalRealFollowersCount,
      realFollowersCount: realFollowers.length,
      displayedFollowersCount: totalRealFollowersCount,
      isBuffed: false,
      followers: displayFollowersList,
    });
  } catch (error) {
    console.error("Lỗi khi lấy danh sách người theo dõi:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy danh sách người theo dõi",
    });
  }
};

// Return authenticated user's activity summary (liked posts, recent comments, saved count)
export const getUserActivity = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Chưa đăng nhập" });
    }

    const user = await User.findById(userId)
      .select("_id username savedPosts posts createdAt location lastDevice deviceHistory")
      .lean();
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "Không tìm thấy người dùng" });
    }

    const [realLikedPosts, virtualLikes, recentComments] = await Promise.all([
      Post.find({ likes: userId })
        .sort({ updatedAt: -1, createdAt: -1 })
        .limit(40)
        .select("_id caption type fileUrl media music author createdAt updatedAt")
        .populate("author", "username fullName profilePicture")
        .lean(),
      VirtualInteraction.find({ targetType: "post", likes: userId })
        .sort({ updatedAt: -1 })
        .limit(40)
        .lean(),
      Comment.find({ author: userId })
        .sort({ createdAt: -1 })
        .limit(40)
        .select("_id text post createdAt")
        .lean(),
    ]);

    const likedItems = [];
    const seenPostIds = new Set();

    for (const p of realLikedPosts) {
      const id = String(p._id);
      if (seenPostIds.has(id)) continue;
      seenPostIds.add(id);
      likedItems.push({
        _id: id,
        type: p.type === "video" ? "video" : "image",
        caption: String(p.caption || "").slice(0, 120),
        thumbnailUrl: extractPostThumbnail(p),
        authorUsername: p.author?.username || "",
        createdAt: p.createdAt || null,
      });
    }

    for (const vl of virtualLikes) {
      const id = String(vl.targetId || "");
      if (!id || seenPostIds.has(id)) continue;
      const vpost = getVirtualPostById(id);
      if (!vpost) continue;
      seenPostIds.add(id);
      likedItems.push({
        _id: id,
        type: vpost.type === "video" ? "video" : "image",
        caption: String(vpost.caption || "").slice(0, 120),
        thumbnailUrl: extractPostThumbnail(vpost),
        authorUsername: vpost.author?.username || "",
        createdAt: vl.updatedAt || vpost.createdAt || null,
      });
    }

    const commentPostRealIds = recentComments
      .map((c) => String(c.post || ""))
      .filter((pid) => mongoose.Types.ObjectId.isValid(pid));
    const commentedRealPosts =
      commentPostRealIds.length > 0
        ? await Post.find({ _id: { $in: commentPostRealIds } })
            .select("_id caption type fileUrl media music author")
            .populate("author", "username")
            .lean()
        : [];
    const commentedPostMap = new Map(
      commentedRealPosts.map((p) => [String(p._id), p])
    );

    const comments = recentComments.map((c) => {
      const pid = String(c.post || "");
      const realPost = commentedPostMap.get(pid);
      const vPost = !realPost && pid ? getVirtualPostById(pid) : null;
      const source = realPost || vPost;
      return {
        _id: String(c._id),
        text: String(c.text || ""),
        postId: pid,
        postType: source?.type === "video" ? "video" : "image",
        postThumbnail: source ? extractPostThumbnail(source) : "",
        postAuthorUsername: source?.author?.username || "",
        createdAt: c.createdAt || null,
      };
    });

    const postsCount = await Post.countDocuments({ author: userId });
    const deviceHistory = Array.isArray(user.deviceHistory)
      ? user.deviceHistory.slice(0, 10).map((d) => ({
          deviceType: d?.deviceType || "unknown",
          deviceLabel: d?.deviceLabel || "",
          deviceModel: d?.deviceModel || "",
          os: d?.os || "",
          osVersion: d?.osVersion || "",
          browser: d?.browser || "",
          browserVersion: d?.browserVersion || "",
          locationLabel: d?.locationLabel || "",
          lastSeenAt: d?.lastSeenAt || null,
        }))
      : [];

    return res.status(200).json({
      success: true,
      activity: {
        likedPosts: likedItems,
        comments,
        savedCount: Array.isArray(user.savedPosts) ? user.savedPosts.length : 0,
        postsCount,
        accountCreatedAt: user.createdAt || null,
        currentLocationLabel: formatGeoPlace(user.location),
        lastDevice: user.lastDevice?.deviceLabel
          ? {
              deviceType: user.lastDevice.deviceType || "unknown",
              deviceLabel: user.lastDevice.deviceLabel || "",
              deviceModel: user.lastDevice.deviceModel || "",
              os: user.lastDevice.os || "",
              osVersion: user.lastDevice.osVersion || "",
              browser: user.lastDevice.browser || "",
              browserVersion: user.lastDevice.browserVersion || "",
              locationLabel: user.lastDevice.locationLabel || "",
              lastSeenAt: user.lastDevice.lastSeenAt || null,
            }
          : null,
        deviceHistory,
      },
    });
  } catch (error) {
    console.error("Lỗi khi lấy hoạt động của người dùng:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi tải hoạt động",
    });
  }
};

// Persist a user problem report from the More menu
export const reportProblem = async (req, res) => {
  try {
    const userId = req.user?.id;
    const rawDesc = String(req.body?.description || "").trim();
    const rawCategory = String(req.body?.category || "other").trim();
    const rawPageUrl = String(req.body?.pageUrl || "").trim().slice(0, 500);

    if (rawDesc.length < 3) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng mô tả sự cố ít nhất 3 ký tự",
      });
    }
    if (rawDesc.length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Nội dung báo cáo tối đa 2000 ký tự",
      });
    }

    const allowedCategories = new Set(["ui", "feature", "account", "performance", "other"]);
    const category = allowedCategories.has(rawCategory) ? rawCategory : "other";

    const report = await IssueReport.create({
      reporter: userId,
      category,
      description: rawDesc,
      pageUrl: rawPageUrl,
      userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
    });

    return res.status(201).json({
      success: true,
      reportId: String(report._id),
      message: "Cảm ơn bạn đã gửi báo cáo sự cố. Chúng tôi sẽ xem xét sớm nhất!",
    });
  } catch (error) {
    console.error("Lỗi khi gửi báo cáo sự cố:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể gửi báo cáo lúc này, vui lòng thử lại",
    });
  }
};

// Sync real client IP geolocation & device/browser/OS hints for the authenticated user
export const syncClientContext = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Chưa đăng nhập" });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const clientHints = {
      model: typeof body.model === "string" ? body.model.slice(0, 80) : "",
      platform: typeof body.platform === "string" ? body.platform.slice(0, 40) : "",
      platformVersion:
        typeof body.platformVersion === "string"
          ? body.platformVersion.slice(0, 32)
          : "",
      browser: typeof body.browser === "string" ? body.browser.slice(0, 40) : "",
      maxTouchPoints: Number.isFinite(Number(body.maxTouchPoints))
        ? Number(body.maxTouchPoints)
        : 0,
    };

    const synced = await recordUserClientContext(userId, req, {
      force: Boolean(body.force),
      clientHints,
    });

    return res.status(200).json({
      success: true,
      locationLabel: synced?.location ? formatGeoPlace(synced.location) : "",
      device: synced?.lastDevice
        ? {
            deviceType: synced.lastDevice.deviceType,
            deviceLabel: synced.lastDevice.deviceLabel,
            deviceModel: synced.lastDevice.deviceModel,
            os: synced.lastDevice.os,
            osVersion: synced.lastDevice.osVersion,
            browser: synced.lastDevice.browser,
            browserVersion: synced.lastDevice.browserVersion,
            locationLabel: synced.lastDevice.locationLabel,
          }
        : null,
    });
  } catch (error) {
    console.error("Lỗi khi đồng bộ ngữ cảnh thiết bị/vị trí:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể đồng bộ thông tin thiết bị",
    });
  }
};

// Search real registered users for post tagging
export const searchTagCandidates = async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const limit = Math.min(20, Math.max(1, Number.parseInt(String(req.query.limit || "10"), 10) || 10));

    let filter = {};
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter = {
        $or: [{ username: regex }, { fullName: regex }],
      };
    }

    const users = await User.find(filter)
      .select("_id username fullName profilePicture checkMark")
      .sort({ checkMark: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({
      success: true,
      users: users.map((u) => ({
        _id: String(u._id),
        username: u.username,
        fullName: u.fullName || "",
        profilePicture: u.profilePicture || "",
        checkMark: Boolean(u.checkMark),
      })),
    });
  } catch (error) {
    console.error("Lỗi tìm kiếm người để gắn thẻ:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tìm kiếm người dùng",
    });
  }
};

// Ranked, paginated user search (limit=20 default) prioritizing real users, verified checkMark, and engagement score
export const searchUsers = async (req, res) => {
  try {
    await Promise.all([
      getVirtualMessengerSeeder()().catch(() => {}),
      ensureEngagementScoresSynced().catch(() => {}),
    ]);

    const currentUserId = String(req.user?._id || req.user?.id || "");
    const rawQuery = typeof req.query?.q === "string" ? req.query.q.trim() : "";
    const qLower = rawQuery.toLowerCase();
    const rawPage = Number.parseInt(String(req.query?.page ?? "1"), 10);
    const rawLimit = Number.parseInt(String(req.query?.limit ?? "20"), 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(50, Math.max(1, rawLimit))
      : 20;
    const skip = (page - 1) * limit;

    let matchStage = {};
    if (rawQuery) {
      const escaped = rawQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const orClauses = [{ username: regex }, { fullName: regex }];
      if (
        currentUserId &&
        mongoose.Types.ObjectId.isValid(currentUserId) &&
        ("bạn".includes(qLower) || "tôi".includes(qLower) || "me".includes(qLower))
      ) {
        orClauses.push({ _id: new mongoose.Types.ObjectId(currentUserId) });
      }
      matchStage = { $or: orClauses };
    }

    const prefixRegex = rawQuery
      ? new RegExp(`^${rawQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i")
      : null;

    const addFieldsStage = {
      isReal: buildIsRealUserExpr(),
      hasCheckMark: buildHasCheckMarkExpr(),
      score: buildScoreExpr(),
      followersCount: { $size: { $ifNull: ["$followers", []] } },
      ...(rawQuery
        ? {
            exactMatch: {
              $cond: [{ $eq: [{ $toLower: "$username" }, qLower] }, 1, 0],
            },
            prefixMatch: {
              $cond: [
                {
                  $or: [
                    { $regexMatch: { input: { $ifNull: ["$username", ""] }, regex: prefixRegex } },
                    { $regexMatch: { input: { $ifNull: ["$fullName", ""] }, regex: prefixRegex } },
                  ],
                },
                1,
                0,
              ],
            },
          }
        : {}),
    };

    const sortStage = rawQuery
      ? {
          exactMatch: -1,
          isReal: -1,
          hasCheckMark: -1,
          score: -1,
          prefixMatch: -1,
          followersCount: -1,
          _id: -1,
        }
      : {
          isReal: -1,
          hasCheckMark: -1,
          score: -1,
          followersCount: -1,
          _id: -1,
        };

    const [result] = await User.aggregate([
      ...(Object.keys(matchStage).length > 0 ? [{ $match: matchStage }] : []),
      { $addFields: addFieldsStage },
      { $sort: sortStage },
      {
        $facet: {
          items: [
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                _id: 1,
                username: 1,
                fullName: 1,
                profilePicture: 1,
                bio: 1,
                checkMark: 1,
                isReal: 1,
                score: 1,
                followersCount: 1,
              },
            },
          ],
          meta: [{ $count: "total" }],
        },
      },
    ]);

    const items = Array.isArray(result?.items) ? result.items : [];
    const total = Number(result?.meta?.[0]?.total || 0);
    const hasMore = skip + items.length < total;

    const users = items.map((u) => {
      const uid = String(u._id);
      return {
        _id: uid,
        username: u.username,
        fullName: u.fullName || u.username,
        profilePicture: u.profilePicture || "",
        bio: u.bio || "",
        checkMark: Boolean(u.checkMark),
        isReal: Boolean(u.isReal),
        recommendationScore: Number(u.score) || 0,
        followersCount: Number(u.followersCount) || 0,
        isSelf: Boolean(currentUserId && uid === currentUserId),
      };
    });

    return res.status(200).json({
      success: true,
      users,
      page,
      limit,
      total,
      hasMore,
    });
  } catch (error) {
    console.error("Lỗi khi tìm kiếm người dùng:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tìm kiếm người dùng",
    });
  }
};
