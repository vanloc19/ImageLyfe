// DB-writing part of ranking helpers. Read-only ranking helpers live in @imagelyfe/common.
// ponytail: temporarily in gateway until step 6c moves these to services/user public API.
import mongoose from 'mongoose';
import { User, Post, Comment } from '@imagelyfe/db';
import { ENGAGEMENT_POINTS } from '@imagelyfe/common';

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
