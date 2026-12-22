import mongoose from 'mongoose';
import Message from '../models/messenger.model.js';
import Group from '../models/groupConversation.model.js';
import GroupMessage from '../models/groupMessage.model.js';
import User from '../models/user.model.js';
import Story from '../models/story.model.js';
import ChatPreference from '../models/chatPreference.model.js';
import { groupView } from './group.controller.js';
import { validId } from '../server/groupAuth.js';
import { getIO } from '../middlewares/socket.middleware.js';
import { ensureVirtualMessengerSeeded } from '../helper/virtualMessengerSeed.js';
import { getVirtualStoryStatusMap } from '../helper/virtualStories.js';
import {
  buildHasCheckMarkExpr,
  buildIsRealUserExpr,
  buildScoreExpr,
  ensureEngagementScoresSynced,
  isRealUserDoc,
} from '../helper/userRanking.js';

export async function getInbox(req, res) {
  try {
    await Promise.all([
      ensureVirtualMessengerSeeded().catch(() => {}),
      ensureEngagementScoresSynced().catch(() => {}),
    ]);
    const owner = new mongoose.Types.ObjectId(validId(String(req.user._id)));
    const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
    if (limit !== 20) return res.status(400).json({ message: 'Mỗi trang gồm 20 hội thoại' });
    let cursor;
    if (req.query.before !== undefined) {
      try {
        if (typeof req.query.before !== 'string' || req.query.before.length > 320) throw Error();
        const parsed = JSON.parse(Buffer.from(req.query.before, 'base64url').toString());
        if (
          !parsed ||
          !/^\d{4}-\d\d-\d\dT/.test(parsed.at) ||
          !Number.isFinite(Date.parse(parsed.at)) ||
          !/^(direct|group|recipient):[a-f\d]{24}$/.test(parsed.key)
        ) {
          throw Error();
        }
        const h = parsed.h === undefined ? (parsed.key.startsWith('recipient:') ? 0 : 1) : Number(parsed.h);
        const r = parsed.r === undefined ? 1 : Number(parsed.r);
        const v = parsed.v === undefined ? 0 : Number(parsed.v);
        const s = parsed.s === undefined ? 0 : Number(parsed.s);
        if (![0, 1].includes(h) || ![0, 1].includes(r) || ![0, 1].includes(v) || !Number.isFinite(s)) {
          throw Error();
        }
        cursor = { h, r, v, at: new Date(parsed.at), s, key: parsed.key };
      } catch {
        return res.status(400).json({ message: 'Mốc trang không hợp lệ' });
      }
    }

    const cursorMatch = cursor
      ? [{
          $match: {
            $or: [
              { hasHistory: { $lt: cursor.h } },
              { hasHistory: cursor.h, isReal: { $lt: cursor.r } },
              { hasHistory: cursor.h, isReal: cursor.r, hasCheckMark: { $lt: cursor.v } },
              { hasHistory: cursor.h, isReal: cursor.r, hasCheckMark: cursor.v, activityAt: { $lt: cursor.at } },
              { hasHistory: cursor.h, isReal: cursor.r, hasCheckMark: cursor.v, activityAt: cursor.at, score: { $lt: cursor.s } },
              { hasHistory: cursor.h, isReal: cursor.r, hasCheckMark: cursor.v, activityAt: cursor.at, score: cursor.s, key: { $lt: cursor.key } },
            ],
          },
        }]
      : [];

    // Page globally with real-user, verified, and engagement priority before hydrating.
    const rows = await Message.aggregate([
      { $match: { $or: [{ senderId: owner }, { receiverId: owner }], deletedFor: { $ne: owner } } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: { $cond: [{ $eq: ['$senderId', owner] }, '$receiverId', '$senderId'] }, lastMessage: { $first: '$$ROOT' } } },
      {
        $lookup: {
          from: User.collection.name,
          localField: '_id',
          foreignField: '_id',
          pipeline: [{ $project: { email: 1, isVirtual: 1, isFake: 1, checkMark: 1, recommendationScore: 1 } }],
          as: 'peerDoc',
        },
      },
      { $unwind: { path: '$peerDoc', preserveNullAndEmptyArrays: false } },
      {
        $project: {
          kind: { $literal: 'direct' },
          hasHistory: { $literal: 1 },
          isReal: buildIsRealUserExpr('peerDoc'),
          hasCheckMark: buildHasCheckMarkExpr('peerDoc'),
          score: buildScoreExpr('peerDoc'),
          activityAt: '$lastMessage.createdAt',
          lastMessage: 1,
          key: { $concat: ['direct:', { $toString: '$_id' }] },
        },
      },
      {
        $unionWith: {
          coll: Group.collection.name,
          pipeline: [
            { $match: { members: owner } },
            {
              $lookup: {
                from: GroupMessage.collection.name,
                localField: '_id',
                foreignField: 'conversationId',
                pipeline: [
                  { $match: { deletedFor: { $ne: owner } } },
                  { $sort: { createdAt: -1, _id: -1 } },
                  { $limit: 1 },
                  { $project: { createdAt: 1 } },
                ],
                as: 'latest',
              },
            },
            {
              $project: {
                kind: { $literal: 'group' },
                hasHistory: { $literal: 1 },
                isReal: { $literal: 1 },
                hasCheckMark: { $literal: 0 },
                score: { $literal: 0 },
                activityAt: { $ifNull: [{ $arrayElemAt: ['$latest.createdAt', 0] }, '$createdAt'] },
                key: { $concat: ['group:', { $toString: '$_id' }] },
              },
            },
          ],
        },
      },
      {
        $unionWith: {
          coll: User.collection.name,
          pipeline: [
            { $match: { _id: { $ne: owner } } },
            {
              $lookup: {
                from: Message.collection.name,
                let: { peer: '$_id' },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $or: [
                          { $and: [{ $eq: ['$senderId', owner] }, { $eq: ['$receiverId', '$$peer'] }] },
                          { $and: [{ $eq: ['$receiverId', owner] }, { $eq: ['$senderId', '$$peer'] }] },
                        ],
                      },
                    },
                  },
                  { $match: { deletedFor: { $ne: owner } } },
                  { $limit: 1 },
                  { $project: { _id: 1 } },
                ],
                as: 'history',
              },
            },
            { $match: { 'history.0': { $exists: false } } },
            {
              $project: {
                kind: { $literal: 'recipient' },
                hasHistory: { $literal: 0 },
                isReal: buildIsRealUserExpr(),
                hasCheckMark: buildHasCheckMarkExpr(),
                score: buildScoreExpr(),
                activityAt: { $literal: new Date(0) },
                key: { $concat: ['recipient:', { $toString: '$_id' }] },
              },
            },
          ],
        },
      },
      ...cursorMatch,
      { $sort: { hasHistory: -1, isReal: -1, hasCheckMark: -1, activityAt: -1, score: -1, key: -1 } },
      { $limit: limit + 1 },
    ]);

    const page = rows.slice(0, limit);
    const peerIds = page.filter(row => row.kind !== 'group').map(row => row._id);
    const users = await User.find({ _id: { $in: peerIds } })
      .select('username fullName profilePicture checkMark lastActive lastOnline showActivityStatus email isVirtual isFake recommendationScore')
      .lean();
    const identities = new Map(users.map(user => [String(user._id), user]));
    const ownerStr = String(owner);
    const virtualStoryMap = getVirtualStoryStatusMap(ownerStr);
    const vanlocUser = users.find((u) => u.username === 'vanloc19_6');
    const activeStories = mongoose.connection.readyState === 1 && peerIds.length > 0
      ? await Story.find({
          author: { $in: peerIds },
          isArchived: false,
          $or: [
            { expiresAt: { $gt: new Date() } },
            ...(vanlocUser ? [{ author: vanlocUser._id }] : []),
          ],
        }).select('author viewers').lean()
      : [];
    const storiesByAuthor = new Map();
    for (const s of activeStories) {
      const aid = s.author?.toString();
      if (!aid) continue;
      if (!storiesByAuthor.has(aid)) storiesByAuthor.set(aid, []);
      storiesByAuthor.get(aid).push(s);
    }
    const prefsMap = new Map();
    if (mongoose.connection.readyState === 1 && peerIds.length > 0) {
      const prefs = await ChatPreference.find({ ownerId: owner, targetUserId: { $in: peerIds } }).lean();
      for (const p of prefs) prefsMap.set(String(p.targetUserId), p);
    }
    let ioInstance = null;
    try { ioInstance = getIO(); } catch { /* Presence is optional before socket startup. */ }
    const isOnlineFor = (user) => {
      if (user.showActivityStatus === false) return false;
      if (ioInstance?.isUserVisiblyOnline) return ioInstance.isUserVisiblyOnline(String(user._id));
      return Boolean(ioInstance?.onlineUsers?.has(String(user._id)));
    };
    const items = (await Promise.all(page.map(async row => {
      if (row.kind === 'group') {
        const group = await Group.findOne({ _id: row._id, members: owner }).populate('members', 'username fullName profilePicture');
        return group ? { kind: 'group', group: await groupView(group, owner) } : null;
      }
      const user = identities.get(String(row._id));
      if (!user) return null;
      const pref = prefsMap.get(String(user._id));
      const uid = String(user._id);
      const authorStories = storiesByAuthor.get(uid) || [];
      const virtualStatus = virtualStoryMap.get(user.username);
      const hasStory = authorStories.length > 0 || Boolean(virtualStatus?.hasStory);
      const realAllViewed =
        authorStories.length > 0 &&
        authorStories.every(
          (s) =>
            Array.isArray(s.viewers) &&
            s.viewers.some((v) => (v.user || v._id)?.toString() === ownerStr)
        );
      const hasViewedStories =
        hasStory &&
        (authorStories.length > 0 ? realAllViewed : Boolean(virtualStatus?.hasViewedStories));
      const userPayload = {
        _id: user._id,
        username: user.username,
        fullName: user.fullName,
        profilePicture: user.profilePicture,
        lastActive: user.lastActive,
        lastOnline: user.lastOnline,
        showActivityStatus: user.showActivityStatus,
        isOnline: isOnlineFor(user),
        checkMark: !!user.checkMark,
        isReal: isRealUserDoc(user),
        recommendationScore: Number(user.recommendationScore) || 0,
        hasStory,
        hasViewedStories,
        ...(pref?.nickname ? { nickname: pref.nickname } : {}),
        ...(pref?.muted ? { muted: true } : {}),
      };
      if (row.kind === 'recipient') return { kind: 'recipient', user: userPayload };
      const message = row.lastMessage;
      return {
        kind: 'direct',
        chat: {
          user: userPayload,
          lastMessage: {
            _id: String(message._id),
            senderId: String(message.senderId),
            message: message.isRecalled ? 'Tin nhắn đã được thu hồi' : (message.message || (message.mediaUrl ? 'Tệp đính kèm' : '')),
            isRecalled: Boolean(message.isRecalled),
            createdAt: message.createdAt,
            isOwnMessage: String(message.senderId) === String(owner),
            isRead: !!message.isRead,
            ...(message.call ? { call: message.call } : {}),
            ...(message.storyReply ? { storyReply: message.storyReply } : {}),
          },
        },
      };
    }))).filter(Boolean);
    const last = page.at(-1);
    const nextCursorPayload = last
      ? {
          h: last.hasHistory ?? (last.kind === 'recipient' ? 0 : 1),
          r: last.isReal ?? 1,
          v: last.hasCheckMark ?? 0,
          at: new Date(last.activityAt).toISOString(),
          s: Number(last.score) || 0,
          key: last.key,
        }
      : null;
    res.json({
      items,
      hasMore: rows.length > limit,
      nextCursor: rows.length > limit && nextCursorPayload
        ? Buffer.from(JSON.stringify(nextCursorPayload)).toString('base64url')
        : null,
    });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Không thể tải hội thoại' });
  }
}
