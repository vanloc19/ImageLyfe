import mongoose from 'mongoose';
import User from '../models/user.model.js';
import Post from '../models/post.model.js';
import Comment from '../models/comment.model.js';

export const ENGAGEMENT_POINTS = {
  POST_CREATED: 5,
  LIKE_GIVEN: 2,
  LIKE_RECEIVED: 3,
  COMMENT_GIVEN: 3,
  COMMENT_RECEIVED: 4,
};

const VIRTUAL_EMAIL_SUFFIX = '@virtual.ig.local';

export function isVirtualUserDoc(user) {
  if (!user) return false;
  if (user.isVirtual === true || user.isFake === true) return true;
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  return email.endsWith(VIRTUAL_EMAIL_SUFFIX);
}

export function isRealUserDoc(user) {
  return !isVirtualUserDoc(user);
}

// MongoDB aggregation expression: 1 for real user, 0 for seeded virtual/fake user.
export function buildIsRealUserExpr(prefix = '') {
  const f = (name) => (prefix ? `$${prefix}.${name}` : `$${name}`);
  return {
    $cond: [
      {
        $or: [
          { $eq: [f('isVirtual'), true] },
          { $eq: [f('isFake'), true] },
          {
            $regexMatch: {
              input: { $ifNull: [f('email'), ''] },
              regex: '@virtual\\.ig\\.local$',
              options: 'i',
            },
          },
        ],
      },
      0,
      1,
    ],
  };
}

export function buildHasCheckMarkExpr(prefix = '') {
  const f = (name) => (prefix ? `$${prefix}.${name}` : `$${name}`);
  return {
    $cond: [{ $eq: [f('checkMark'), true] }, 1, 0],
  };
}

export function buildScoreExpr(prefix = '') {
  const f = (name) => (prefix ? `$${prefix}.${name}` : `$${name}`);
  return {
    $ifNull: [f('recommendationScore'), 0],
  };
}

export function compareRankedUsers(a, b) {
  const realDiff = (isRealUserDoc(b) ? 1 : 0) - (isRealUserDoc(a) ? 1 : 0);
  if (realDiff !== 0) return realDiff;
  const checkDiff = (b?.checkMark ? 1 : 0) - (a?.checkMark ? 1 : 0);
  if (checkDiff !== 0) return checkDiff;
  const scoreDiff = (Number(b?.recommendationScore) || 0) - (Number(a?.recommendationScore) || 0);
  if (scoreDiff !== 0) return scoreDiff;
  return 0;
}

export async function awardEngagementPoints(entries = []) {
  if (
    !Array.isArray(entries) ||
    entries.length === 0 ||
    process.env.NODE_ENV === 'test' ||
    mongoose.connection.readyState !== 1 ||
    typeof User.bulkWrite !== 'function'
  ) {
    return;
  }

  const deltas = new Map();
  for (const entry of entries) {
    if (!entry?.userId || !Number.isFinite(entry.delta) || entry.delta === 0) continue;
    const rawId = String(entry.userId);
    if (!mongoose.Types.ObjectId.isValid(rawId)) continue;
    deltas.set(rawId, (deltas.get(rawId) || 0) + entry.delta);
  }
  if (deltas.size === 0) return;

  const ops = [];
  for (const [id, delta] of deltas.entries()) {
    if (delta === 0) continue;
    ops.push({
      updateOne: {
        filter: { _id: new mongoose.Types.ObjectId(id) },
        update: [
          {
            $set: {
              recommendationScore: {
                $max: [0, { $add: [{ $ifNull: ['$recommendationScore', 0] }, delta] }],
              },
            },
          },
        ],
      },
    });
  }

  if (ops.length > 0) {
    await User.bulkWrite(ops, { ordered: false }).catch(() => {});
  }
}

let backfillPromise = null;

// ponytail: one-time lazy per-process backfill for historical posts/likes/comments; move to a migration script once user count exceeds ~100k.
export function ensureEngagementScoresSynced() {
  if (
    process.env.NODE_ENV === 'test' ||
    mongoose.connection.readyState !== 1 ||
    typeof User.countDocuments !== 'function' ||
    typeof User.bulkWrite !== 'function'
  ) {
    return Promise.resolve();
  }
  if (backfillPromise) return backfillPromise;

  backfillPromise = (async () => {
    const unsyncedCount = await User.countDocuments({ engagementSynced: { $ne: true } });
    if (!unsyncedCount) return;

    const scores = new Map();
    const addScore = (uid, pts) => {
      if (!uid || !pts) return;
      const key = String(uid);
      if (!mongoose.Types.ObjectId.isValid(key)) return;
      scores.set(key, (scores.get(key) || 0) + pts);
    };

    const [postStats, likerStats, commentAuthorStats, postCommentStats] = await Promise.all([
      Post.aggregate([
        {
          $group: {
            _id: '$author',
            postCount: { $sum: 1 },
            likesReceived: { $sum: { $size: { $ifNull: ['$likes', []] } } },
          },
        },
      ]).catch(() => []),
      Post.aggregate([
        { $unwind: '$likes' },
        { $group: { _id: '$likes', count: { $sum: 1 } } },
      ]).catch(() => []),
      Comment.aggregate([
        { $group: { _id: '$author', count: { $sum: 1 } } },
      ]).catch(() => []),
      Comment.aggregate([
        { $match: { post: { $type: 'objectId' } } },
        {
          $lookup: {
            from: Post.collection.name,
            localField: 'post',
            foreignField: '_id',
            as: 'postDoc',
          },
        },
        { $unwind: '$postDoc' },
        { $match: { $expr: { $ne: ['$author', '$postDoc.author'] } } },
        { $group: { _id: '$postDoc.author', count: { $sum: 1 } } },
      ]).catch(() => []),
    ]);

    for (const row of postStats) {
      addScore(
        row._id,
        row.postCount * ENGAGEMENT_POINTS.POST_CREATED +
          row.likesReceived * ENGAGEMENT_POINTS.LIKE_RECEIVED
      );
    }
    for (const row of likerStats) {
      addScore(row._id, row.count * ENGAGEMENT_POINTS.LIKE_GIVEN);
    }
    for (const row of commentAuthorStats) {
      addScore(row._id, row.count * ENGAGEMENT_POINTS.COMMENT_GIVEN);
    }
    for (const row of postCommentStats) {
      addScore(row._id, row.count * ENGAGEMENT_POINTS.COMMENT_RECEIVED);
    }

    const unsyncedUsers = await User.find({ engagementSynced: { $ne: true } })
      .select('_id')
      .lean();

    const ops = unsyncedUsers.map((u) => {
      const uid = String(u._id);
      const pts = scores.get(uid) || 0;
      return {
        updateOne: {
          filter: { _id: u._id },
          update: {
            $set: {
              recommendationScore: pts,
              engagementSynced: true,
            },
          },
        },
      };
    });

    if (ops.length > 0) {
      await User.bulkWrite(ops, { ordered: false }).catch(() => {});
    }
  })().catch(() => {
    backfillPromise = null;
  });

  return backfillPromise;
}
