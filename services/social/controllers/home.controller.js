import { Post, Comment, User, Story, VirtualInteraction } from '@imagelyfe/db';
import { getVirtualHomeStories, isRealUserDoc, formatGeoPlace, haversineDistanceKm, VIRTUAL_HOME_FEED, getPostBaseLikes, getSeedCommentSummaryForPost, getCache, setCache, getOrSetCache, sendJsonWithEtag, parseFeedSeed, seededShuffle } from '@imagelyfe/common';
import { archiveExpiredStories } from "../services/ScanStory.js";
import { getBlockedAuthorIds } from "../services/blocked.js";
import { getFeedShares, liftSharedPosts } from "../services/shares.js";

let virtualMessengerSeeder = null;

export function setVirtualMessengerSeeder(fn) {
  if (typeof fn !== "function") {
    throw new Error("Social service requires an injected ensureVirtualMessengerSeeded function");
  }
  virtualMessengerSeeder = fn;
}

function getVirtualMessengerSeeder() {
  if (!virtualMessengerSeeder) {
    throw new Error("Social service requires an injected ensureVirtualMessengerSeeded function");
  }
  return virtualMessengerSeeder;
}
import { ensureEngagementScoresSynced, recordUserClientContext } from "@imagelyfe/user";

async function getCachedVanlocUser() {
  const cached = getCache("meta:vanlocUser");
  if (cached !== undefined) return cached;
  const doc = await User.findOne({ username: "vanloc19_6" })
    .select("_id username")
    .lean();
  return setCache("meta:vanlocUser", doc || null, 300_000);
}

async function getCachedHomeRealPosts() {
  return getOrSetCache("home:realPosts", 60_000, () =>
    Post.find()
      .populate(
        "author",
        "username profilePicture fullName checkMark email isFake isVirtual"
      )
      .populate("taggedUsers", "_id username fullName profilePicture checkMark")
      .sort({ createdAt: -1 })
      .lean()
  );
}

function isBotAuthor(author) {
  if (!author) return false;
  const email =
    typeof author.email === "string" ? author.email.toLowerCase() : "";
  return Boolean(
    email.endsWith("@virtual.ig.local") || author.isFake || author.isVirtual
  );
}

function sanitizeHomeAuthor(author) {
  if (!author || typeof author !== "object") return author;
  return {
    _id: author._id,
    username: author.username,
    profilePicture: author.profilePicture,
    fullName: author.fullName,
    checkMark: author.checkMark,
  };
}

function spreadAdjacentCreators(items) {
  const result = items.slice();
  const getAuthorKey = (item) => {
    const a = item?.post?.author;
    return String(a?._id || a?.username || "");
  };
  for (let i = 1; i < result.length; i++) {
    const prevKey = getAuthorKey(result[i - 1]);
    if (!prevKey || getAuthorKey(result[i]) !== prevKey) continue;
    for (let j = i + 1; j < Math.min(result.length, i + 12); j++) {
      if (getAuthorKey(result[j]) !== prevKey) {
        const tmp = result[i];
        result[i] = result[j];
        result[j] = tmp;
        break;
      }
    }
  }
  return result;
}

function isVideoPost(post) {
  return (
    post?.type === "video" ||
    (Array.isArray(post?.media) && post.media.some((m) => m?.type === "video"))
  );
}

function createFreshFeedSeed() {
  return (
    (((Date.now() & 0xffff) << 16) ^
      Math.floor(Math.random() * 0xffffffff)) >>>
      0 || 1
  );
}

function sortPostsDeterministically(list) {
  return [...list].sort((a, b) => {
    const tA = new Date(a?.createdAt || 0).getTime() || 0;
    const tB = new Date(b?.createdAt || 0).getTime() || 0;
    if (tB !== tA) return tB - tA;
    return String(a?._id || "").localeCompare(String(b?._id || ""));
  });
}

export const getPostHome = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.max(1, parseInt(req.query.limit) || 15);
    const loggedInUserId = req.user?.id?.toString() || null;
    const parsedSeed = parseFeedSeed(req.query.seed);
    const effectiveSeed = parsedSeed || createFreshFeedSeed();

    // 1 & 2. Fetch real posts, cached vanloc meta, and active stories in parallel
    const now = new Date();
    const [posts, vanlocUserForFeed] = await Promise.all([
      getCachedHomeRealPosts(),
      getCachedVanlocUser(),
    ]);

    const activeStoriesForFeed = await Story.find({
      isArchived: false,
      $or: [
        { expiresAt: { $gt: now } },
        ...(vanlocUserForFeed ? [{ author: vanlocUserForFeed._id }] : []),
      ],
    })
      .select("author viewers")
      .lean();

    const storiesByAuthorFeed = new Map();
    for (const s of activeStoriesForFeed) {
      const aid = s.author?.toString();
      if (!aid) continue;
      if (!storiesByAuthorFeed.has(aid)) storiesByAuthorFeed.set(aid, []);
      storiesByAuthorFeed.get(aid).push(s);
    }

    const usersWithStoriesSet = new Set(storiesByAuthorFeed.keys());
    const usersViewedAllStoriesMap = new Map();
    for (const [aid, authorStories] of storiesByAuthorFeed.entries()) {
      const allViewed =
        Boolean(loggedInUserId) &&
        authorStories.length > 0 &&
        authorStories.every((s) =>
          Array.isArray(s.viewers) &&
          s.viewers.some((v) => (v.user || v._id)?.toString() === loggedInUserId)
        );
      usersViewedAllStoriesMap.set(aid, allViewed);
    }

    // 3. Keep ONLY a brand-new (<10m) organic upload #1 so users immediately see what they just posted;
    // no hardcoded 3-post pinned trio — rotate fresh high-quality native-audio videos & real posts naturally.
    const blockedIds = await getBlockedAuthorIds(loggedInUserId);
    const validRealPosts = posts.filter(
      (post) => post.author && !blockedIds.has(String(post.author._id))
    );
    const freshPinnedIds = new Set();
    const pinnedItems = [];

    const freshThresholdMs = 10 * 60 * 1000;
    if (validRealPosts.length > 0) {
      const newestOrganic = validRealPosts.find((p) => !isBotAuthor(p.author));
      if (newestOrganic) {
        const newestAgeMs =
          Date.now() - new Date(newestOrganic.createdAt || 0).getTime();
        if (
          Number.isFinite(newestAgeMs) &&
          newestAgeMs >= 0 &&
          newestAgeMs < freshThresholdMs
        ) {
          pinnedItems.push({ kind: "real", post: newestOrganic });
          freshPinnedIds.add(newestOrganic._id.toString());
        }
      }
    }

    const remainingReal = validRealPosts.filter(
      (p) => !freshPinnedIds.has(p._id.toString())
    );
    const organicRealPosts = remainingReal.filter((p) => !isBotAuthor(p.author));
    const botDbPosts = remainingReal.filter((p) => isBotAuthor(p.author));

    const realVideos = seededShuffle(
      sortPostsDeterministically(organicRealPosts.filter((p) => isVideoPost(p))),
      effectiveSeed
    );
    const realImages = seededShuffle(
      sortPostsDeterministically(organicRealPosts.filter((p) => !isVideoPost(p))),
      (effectiveSeed ^ 0x5bd1e995) >>> 0
    );
    const botDbVideos = seededShuffle(
      sortPostsDeterministically(botDbPosts.filter((p) => isVideoPost(p))),
      (effectiveSeed ^ 0x3c6ef372) >>> 0
    );
    const botDbImages = seededShuffle(
      sortPostsDeterministically(botDbPosts.filter((p) => !isVideoPost(p))),
      (effectiveSeed ^ 0x1b873593) >>> 0
    );

    // Exclude any virtual video whose URL already exists in real DB posts
    const realVideoUrlSet = new Set();
    for (const rp of validRealPosts) {
      if (rp.type === "video" && rp.fileUrl) realVideoUrlSet.add(rp.fileUrl);
      if (Array.isArray(rp.media)) {
        for (const m of rp.media) {
          if (m?.type === "video" && m?.url) realVideoUrlSet.add(m.url);
        }
      }
    }
    const virtualWithoutDupVideos = VIRTUAL_HOME_FEED.filter(
      (p) => p.type !== "video" || !realVideoUrlSet.has(p.fileUrl)
    );

    // Curated native-audio videos (high-quality vertical clips) vs silent stock/bot videos
    const priorityVirtualVideos = seededShuffle(
      sortPostsDeterministically(
        virtualWithoutDupVideos.filter(
          (p) =>
            p.type === "video" &&
            (p.isPriorityRealVideo === true || p.hasNativeAudio === true)
        )
      ),
      (effectiveSeed ^ 0x9e3779b9) >>> 0
    );
    const virtualPhotos = seededShuffle(
      sortPostsDeterministically(
        virtualWithoutDupVideos.filter((p) => p.type !== "video")
      ),
      (effectiveSeed ^ 0x7f4a7c15) >>> 0
    );
    const stockSilentVideos = seededShuffle(
      sortPostsDeterministically(
        virtualWithoutDupVideos.filter(
          (p) =>
            p.type === "video" &&
            !p.isPriorityRealVideo &&
            p.hasNativeAudio === false
        )
      ),
      (effectiveSeed ^ 0x27d4eb2d) >>> 0
    );

    // Recommendation rhythm:
    // Strongly lead with randomized organic real videos + curated native-audio videos,
    // blended naturally with organic photos & curated photos; push bot/stock silent videos strictly last.
    const rotatedTail = [];
    let rv = 0;
    let pv = 0;
    let ri = 0;
    let vp = 0;
    let cycle = 0;

    const pushNextQualityVideo = () => {
      // Favor organic human videos 2:1 ahead of curated native-audio videos while both exist
      const preferOrganic =
        rv < realVideos.length &&
        (pv >= priorityVirtualVideos.length || cycle % 3 !== 2);
      if (preferOrganic) {
        rotatedTail.push({ kind: "real", post: realVideos[rv++] });
        return true;
      }
      if (pv < priorityVirtualVideos.length) {
        rotatedTail.push({ kind: "virtual", post: priorityVirtualVideos[pv++] });
        return true;
      }
      if (rv < realVideos.length) {
        rotatedTail.push({ kind: "real", post: realVideos[rv++] });
        return true;
      }
      return false;
    };

    while (
      rv < realVideos.length ||
      pv < priorityVirtualVideos.length ||
      ri < realImages.length ||
      vp < virtualPhotos.length
    ) {
      // Slot 1 & 2: prioritize quality native-audio videos first
      pushNextQualityVideo();
      cycle++;
      if (rv < realVideos.length || pv < priorityVirtualVideos.length) {
        pushNextQualityVideo();
        cycle++;
      }

      // Slot 3: organic photo post (or curated photo fallback)
      if (ri < realImages.length) {
        rotatedTail.push({ kind: "real", post: realImages[ri++] });
      } else if (vp < virtualPhotos.length) {
        rotatedTail.push({ kind: "virtual", post: virtualPhotos[vp++] });
      }

      // Slot 4: another quality video if available, else curated photo
      if (rv < realVideos.length || pv < priorityVirtualVideos.length) {
        pushNextQualityVideo();
        cycle++;
      } else if (vp < virtualPhotos.length) {
        rotatedTail.push({ kind: "virtual", post: virtualPhotos[vp++] });
      }

      // Slot 5: photo breather
      if (vp < virtualPhotos.length) {
        rotatedTail.push({ kind: "virtual", post: virtualPhotos[vp++] });
      } else if (ri < realImages.length) {
        rotatedTail.push({ kind: "real", post: realImages[ri++] });
      }
    }

    // Bot-authored DB posts and silent stock videos come strictly after primary quality feed
    for (const botImg of botDbImages) {
      rotatedTail.push({ kind: "real", post: botImg });
    }
    for (const botVid of botDbVideos) {
      rotatedTail.push({ kind: "real", post: botVid });
    }
    for (const stockVid of stockSilentVideos) {
      rotatedTail.push({ kind: "virtual", post: stockVid });
    }

    const spacedTail = spreadAdjacentCreators(rotatedTail);
    const shares = await getFeedShares(loggedInUserId, blockedIds);
    const combinedFeed = liftSharedPosts([...pinnedItems, ...spacedTail], shares);
    const totalPosts = combinedFeed.length;
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const hasMore = endIndex < totalPosts;
    const pageItems = combinedFeed.slice(startIndex, endIndex);

    const pageRealPosts = pageItems
      .filter((item) => item.kind === "real")
      .map((item) => item.post);
    const pageVirtualPosts = pageItems
      .filter((item) => item.kind === "virtual")
      .map((item) => item.post);

    // 4 & 5. Batch-fetch real comments and virtual likes IN PARALLEL for the current page only
    const realPostObjectIds = pageRealPosts.map((p) => p._id);
    const realPostIdStrings = pageRealPosts.map((p) => p._id.toString());
    const virtualPostIdStrings = pageVirtualPosts.map((p) => p._id);

    const matchIds = [
      ...realPostObjectIds,
      ...realPostIdStrings,
      ...virtualPostIdStrings,
    ];

    const [commentAgg, virtualLikesDocs] = await Promise.all([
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
      virtualPostIdStrings.length > 0
        ? VirtualInteraction.find({
            targetType: "post",
            targetId: { $in: virtualPostIdStrings },
          }).lean()
        : Promise.resolve([]),
    ]);

    const realCommentCounts = new Map();
    for (const row of commentAgg) {
      const pid = row._id.postId;
      const entry = realCommentCounts.get(pid) || { top: 0, reply: 0 };
      if (row._id.isReply) {
        entry.reply += row.count;
      } else {
        entry.top += row.count;
      }
      realCommentCounts.set(pid, entry);
    }

    const virtualLikesMap = new Map(
      virtualLikesDocs.map((d) => [d.targetId, d.likes || []])
    );

    // 6. Xử lý bài viết thật trên trang hiện tại
    const processedRealPosts = pageRealPosts.map((post) => {
        const pid = post._id.toString();
        const likesArr = Array.isArray(post.likes)
          ? post.likes.map((id) => id?.toString()).filter(Boolean)
          : [];
        const isLike = loggedInUserId
          ? likesArr.includes(loggedInUserId)
          : false;

        const dbCounts = realCommentCounts.get(pid) || { top: 0, reply: 0 };
        const { seedTopCount, seedReplyCount } = getSeedCommentSummaryForPost(
          pid,
          post,
          vanlocUserForFeed?._id
        );

        const commentCount = dbCounts.top + seedTopCount;
        const replyCount = dbCounts.reply + seedReplyCount;
        const totalComments = commentCount + replyCount;
        const totalLikes =
          getPostBaseLikes(pid, post, vanlocUserForFeed?._id) + likesArr.length;

        return {
          ...post,
          author: sanitizeHomeAuthor(post.author),
          likes: totalLikes,
          totalLikes,
          commentCount,
          replyCount,
          totalComments,
          engagement: {
            likes: totalLikes,
            comments: totalComments,
            total: totalLikes + totalComments,
          },
          isLike,
          isBuffed: false,
          hasStories: usersWithStoriesSet.has(post.author._id.toString()),
          hasViewedStories:
            usersViewedAllStoriesMap.get(post.author._id.toString()) || false,
        };
      });

    // 7. Xử lý bài viết ảo trên trang hiện tại
    const processedVirtualPosts = pageVirtualPosts.map((vpost) => {
      const extraLikes = virtualLikesMap.get(vpost._id) || [];
      const isLike = loggedInUserId
        ? extraLikes.some((id) => id.toString() === loggedInUserId)
        : false;
      const totalLikes =
        getPostBaseLikes(vpost._id, vpost) + extraLikes.length;

      const dbCounts = realCommentCounts.get(vpost._id) || { top: 0, reply: 0 };
      const { seedTopCount, seedReplyCount } = getSeedCommentSummaryForPost(
        vpost._id,
        vpost
      );

      const commentCount = dbCounts.top + seedTopCount;
      const replyCount = dbCounts.reply + seedReplyCount;
      const totalComments = commentCount + replyCount;

      return {
        ...vpost,
        likes: totalLikes,
        totalLikes,
        commentCount,
        replyCount,
        totalComments,
        engagement: {
          likes: totalLikes,
          comments: totalComments,
          total: totalLikes + totalComments,
        },
        isLike,
        isBuffed: false,
        hasStories: false,
        hasViewedStories: false,
      };
    });

    const realById = new Map(processedRealPosts.map((p) => [p._id.toString(), p]));
    const virtualById = new Map(
      processedVirtualPosts.map((p) => [p._id.toString(), p])
    );
    const paginatedPosts = pageItems
      .map((item) =>
        item.kind === "real"
          ? realById.get(item.post._id.toString())
          : virtualById.get(item.post._id.toString())
      )
      .filter(Boolean)
      .map((post) => {
        const sharedBy = shares.get(String(post._id));
        return sharedBy ? { ...post, sharedBy } : post;
      });

    const payload = {
      success: true,
      posts: paginatedPosts,
      total: totalPosts,
      page,
      limit,
      hasMore,
      seed: effectiveSeed,
      totalPages: Math.ceil(totalPosts / limit),
    };
    return sendJsonWithEtag(req, res, payload, parsedSeed > 0 ? 15 : 0);
  } catch (error) {
    console.error("Lỗi khi lấy bài viết trang chủ:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

export const suggestUsers = async (req, res) => {
  try {
    // Background sync jobs must not block the suggestions response.
    void Promise.all([
      getVirtualMessengerSeeder()().catch(() => {}),
      ensureEngagementScoresSynced().catch(() => {}),
    ]);
    const myId = req.user.id;
    const rawPage = Number.parseInt(String(req.query.page ?? "1"), 10);
    const rawLimit = Number.parseInt(String(req.query.limit ?? "20"), 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(50, Math.max(1, rawLimit))
      : 20;

    const suggestCacheKey = `suggest:${myId}:${page}:${limit}`;
    const cachedSuggest = getCache(suggestCacheKey);
    if (cachedSuggest !== undefined) {
      return sendJsonWithEtag(req, res, cachedSuggest, 20);
    }

    let currentUser = await User.findById(myId)
      .select("following location")
      .lean();

    // Ensure the current user's real IP location is recorded if missing
    if (!currentUser?.location?.latitude && !currentUser?.location?.city) {
      const synced = await recordUserClientContext(myId, req, { force: true });
      if (synced?.location && currentUser) {
        currentUser = { ...currentUser, location: synced.location };
      }
    } else {
      void recordUserClientContext(myId, req);
    }

    const followingIds = currentUser
      ? currentUser.following.map((id) => id.toString())
      : [];

    const myLoc = currentUser?.location || null;
    const myHasCoords =
      typeof myLoc?.latitude === "number" && typeof myLoc?.longitude === "number";
    const myCityLower = String(myLoc?.city || "").trim().toLowerCase();
    const myRegionLower = String(myLoc?.region || "").trim().toLowerCase();

    const rawUsers = await User.find({
      _id: { $ne: myId, $nin: followingIds },
    })
      .select("username fullName profilePicture checkMark bio email isVirtual isFake recommendationScore createdAt location.city location.region location.country location.latitude location.longitude")
      .lean();

    const scored = rawUsers.map((u) => {
      const uLoc = u.location || null;
      const uHasCoords =
        typeof uLoc?.latitude === "number" && typeof uLoc?.longitude === "number";
      const uCity = String(uLoc?.city || "").trim();
      const uRegion = String(uLoc?.region || "").trim();
      const place = formatGeoPlace(uLoc);

      let distanceKm = null;
      let locationLabel = "Gợi ý cho bạn";
      let locationBonus = 0;

      if (myHasCoords && uHasCoords) {
        const km = haversineDistanceKm(
          myLoc.latitude,
          myLoc.longitude,
          uLoc.latitude,
          uLoc.longitude
        );
        distanceKm = Number(km.toFixed(1));
        if (distanceKm < 1) {
          locationBonus = 8;
          locationLabel = uCity
            ? `Gần bạn · < 1 km (${uCity})`
            : "Gần bạn · < 1 km";
        } else if (distanceKm <= 50) {
          locationBonus = 6;
          locationLabel = uCity
            ? `Gần bạn · ${distanceKm} km (${uCity})`
            : `Gần bạn · ${distanceKm} km`;
        } else if (place) {
          locationBonus = 2;
          locationLabel = `${place} · ${Math.round(distanceKm)} km`;
        } else {
          locationBonus = 1;
          locationLabel = `Cách bạn ${Math.round(distanceKm)} km`;
        }
      } else if (
        myCityLower &&
        uCity &&
        uCity.toLowerCase() === myCityLower
      ) {
        locationBonus = 4;
        locationLabel = `Cùng khu vực · ${uCity}`;
      } else if (
        myRegionLower &&
        uRegion &&
        uRegion.toLowerCase() === myRegionLower
      ) {
        locationBonus = 4;
        locationLabel = `Cùng khu vực · ${uRegion}`;
      } else if (place) {
        locationBonus = 1;
        locationLabel = place;
      }

      const isReal = isRealUserDoc(u);
      const engagementScore = Number(u.recommendationScore) || 0;

      // Never expose raw IP or exact coordinates of other users
      return {
        _id: u._id,
        username: u.username,
        fullName: u.fullName,
        profilePicture: u.profilePicture,
        bio: u.bio,
        checkMark: !!u.checkMark,
        isReal,
        recommendationScore: engagementScore,
        isBuffed: false,
        distanceKm,
        locationLabel,
        _rankScore: engagementScore + locationBonus,
        _createdAt: u.createdAt ? new Date(u.createdAt).getTime() : 0,
      };
    });

    scored.sort((a, b) => {
      const realDiff = (b.isReal ? 1 : 0) - (a.isReal ? 1 : 0);
      if (realDiff !== 0) return realDiff;
      const checkDiff = (b.checkMark ? 1 : 0) - (a.checkMark ? 1 : 0);
      if (checkDiff !== 0) return checkDiff;
      if (b._rankScore !== a._rankScore) return b._rankScore - a._rankScore;
      if (a.distanceKm !== null && b.distanceKm !== null && a.distanceKm !== b.distanceKm) {
        return a.distanceKm - b.distanceKm;
      }
      return b._createdAt - a._createdAt;
    });

    const start = (page - 1) * limit;
    const total = scored.length;
    const hasMore = start + limit < total;
    const users = scored
      .slice(start, start + limit)
      .map(({ _rankScore, _createdAt, ...rest }) => rest);

    const suggestPayload = {
      success: true,
      users,
      page,
      limit,
      total,
      hasMore,
      currentLocation: myLoc?.city || myLoc?.region
        ? {
            city: myLoc.city || "",
            region: myLoc.region || "",
            country: myLoc.country || "",
            label: formatGeoPlace(myLoc),
          }
        : null,
    };
    setCache(suggestCacheKey, suggestPayload, 120_000);
    return sendJsonWithEtag(req, res, suggestPayload, 20);
  } catch (error) {
    console.error("Lỗi khi gợi ý người dùng:", error);
    res
      .status(500)
      .json({ success: false, message: "Lỗi máy chủ khi gợi ý người dùng" });
  }
};

// Lấy stories cho trang chủ - mỗi F5 có seed mới để cập nhật story mới,
// nhưng vẫn giữ cache theo seed + ETag 304 khi không có thay đổi và luôn đẩy story đã xem xuống cuối.
export const getStoryHome = async (req, res) => {
  try {
    const myId = req.user.id;
    const { userId } = req.query;
    const rawPage = Number.parseInt(String(req.query.page || "1"), 10);
    const page = Number.isNaN(rawPage) || rawPage < 1 ? 1 : rawPage;
    const rawLimit = Number.parseInt(String(req.query.limit || "10"), 10);
    const limit = Number.isNaN(rawLimit)
      ? 10
      : Math.min(Math.max(rawLimit, 1), 50);

    const parsedSeed = parseFeedSeed(req.query.seed);
    const hasClientSeed = parsedSeed > 0;
    const effectiveSeed = hasClientSeed ? parsedSeed : createFreshFeedSeed();

    const groupsCacheKey = `story:home:groups:${myId}:${effectiveSeed}:${userId || ""}`;

    const groupStoriesByAuthor = (flatStories, { sortForHome = true } = {}) => {
      const groupedMap = new Map();
      const myIdStr = myId.toString();
      for (const story of flatStories) {
        const authorId = story?.author?._id?.toString?.();
        if (!authorId) continue;
        if (!groupedMap.has(authorId)) {
          groupedMap.set(authorId, {
            authorId,
            stories: [],
            allViewed: true,
          });
        }
        const entry = groupedMap.get(authorId);
        entry.stories.push(story);
        if (!story.hasViewed) entry.allViewed = false;
      }
      const groups = Array.from(groupedMap.values());
      if (!sortForHome) return groups;
      // Preserve incoming shuffled order within each bucket: own -> unviewed -> viewed
      const own = groups.filter((g) => g.authorId === myIdStr);
      const unviewed = groups.filter((g) => g.authorId !== myIdStr && !g.allViewed);
      const viewed = groups.filter((g) => g.authorId !== myIdStr && g.allViewed);
      return [...own, ...unviewed, ...viewed];
    };

    const sendPagedGroups = (allGroups) => {
      if (userId) {
        const payload = {
          success: true,
          stories: allGroups.flatMap((g) => g.stories),
          page: 1,
          limit: allGroups.length || limit,
          totalAuthors: allGroups.length,
          hasMore: false,
          seed: effectiveSeed,
          isSpecificUser: true,
        };
        return sendJsonWithEtag(req, res, payload, hasClientSeed ? 15 : 0);
      }
      const start = (page - 1) * limit;
      const pageGroups = allGroups.slice(start, start + limit);
      const payload = {
        success: true,
        stories: pageGroups.flatMap((g) => g.stories),
        page,
        limit,
        totalAuthors: allGroups.length,
        hasMore: start + limit < allGroups.length,
        seed: effectiveSeed,
        isSpecificUser: false,
      };
      return sendJsonWithEtag(req, res, payload, hasClientSeed ? 15 : 0);
    };

    if (hasClientSeed) {
      const cachedGroups = getCache(groupsCacheKey);
      if (cachedGroups !== undefined) {
        return sendPagedGroups(cachedGroups);
      }
    }

    // Tất cả story giữ vĩnh viễn (không tự động hết hạn / archive sau 24h)
    const storyCondition = {
      isArchived: false,
    };

    const isStoryViewedByMe = (story) =>
      Boolean(
        Array.isArray(story.viewers) &&
          story.viewers.some(
            (v) => (v.user || v._id)?.toString() === myId.toString()
          )
      );

    const buildGroupsFromResult = (realStories, virtualStories) => {
      const flat = [
        ...realStories.map((story) => ({
          _id: story._id,
          author: story.author,
          createdAt: story.createdAt ? new Date(story.createdAt).toISOString() : null,
          hasViewed: isStoryViewedByMe(story),
        })),
        ...virtualStories,
      ];
      return groupStoriesByAuthor(flat, { sortForHome: true });
    };

    const vanlocUser = await getCachedVanlocUser();
    if (vanlocUser) {
      if (!userId) {
        storyCondition.author = { $ne: vanlocUser._id };
        const [vanlocStories, stories, virtualStories] = await Promise.all([
          Story.find({
            author: vanlocUser._id,
            isArchived: false,
          })
            .select("_id author viewers createdAt")
            .populate("author", "username profilePicture checkMark")
            .sort({ createdAt: -1 })
            .lean(),
          Story.find(storyCondition)
            .select("_id author viewers createdAt")
            .populate("author", "username profilePicture checkMark")
            .sort({ createdAt: -1 })
            .lean(),
          getVirtualHomeStories(myId, effectiveSeed),
        ]);
        const groups = buildGroupsFromResult(
          [...vanlocStories, ...stories],
          virtualStories
        );
        setCache(groupsCacheKey, groups, 60_000);
        return sendPagedGroups(groups);
      } else if (userId && userId.toString() === vanlocUser._id.toString()) {
        const vanlocStories = await Story.find({
          author: vanlocUser._id,
          isArchived: false,
        })
          .select("_id author viewers createdAt")
          .populate("author", "username profilePicture checkMark")
          .sort({ createdAt: -1 })
          .lean();
        const groups = groupStoriesByAuthor(
          vanlocStories.map((story) => ({
            _id: story._id,
            author: story.author,
            createdAt: story.createdAt ? new Date(story.createdAt).toISOString() : null,
            hasViewed: isStoryViewedByMe(story),
          })),
          { sortForHome: false }
        );
        setCache(groupsCacheKey, groups, 60_000);
        return sendPagedGroups(groups);
      }
    }

    const [stories, virtualStories] = await Promise.all([
      Story.find(storyCondition)
        .select("_id author viewers createdAt")
        .populate("author", "username profilePicture checkMark")
        .sort({ createdAt: -1 })
        .lean(),
      !userId ? getVirtualHomeStories(myId, effectiveSeed) : Promise.resolve([]),
    ]);

    const groups = buildGroupsFromResult(stories, virtualStories);
    setCache(groupsCacheKey, groups, 60_000);
    return sendPagedGroups(groups);
  } catch (error) {
    console.error("Lỗi khi lấy stories:", error);
    res
      .status(500)
      .json({ success: false, message: "Lỗi server khi lấy stories" });
  }
};
