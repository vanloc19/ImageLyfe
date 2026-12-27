import mongoose from 'mongoose';
import { Notification } from '@imagelyfe/db';
import {
  getCache,
  setCache,
  invalidateNotificationCaches,
  sendJsonWithEtag,
} from '@imagelyfe/common';

function encodeCursor(doc) {
  return Buffer.from(
    JSON.stringify({
      createdAt: new Date(doc.createdAt).toISOString(),
      id: String(doc._id),
    })
  ).toString('base64url');
}

function decodeCursor(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 256) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString());
    if (
      !parsed ||
      typeof parsed.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.createdAt)) ||
      !mongoose.Types.ObjectId.isValid(String(parsed.id || ''))
    ) {
      return null;
    }
    return {
      createdAt: new Date(parsed.createdAt),
      id: new mongoose.Types.ObjectId(String(parsed.id)),
    };
  } catch {
    return null;
  }
}

// Lấy danh sách thông báo cho user (phân trang cursor mặc định limit=20)
export const getNotifications = async (req, res) => {
  try {
    const userId = req.user._id;
    const rawLimit = Number.parseInt(String(req.query?.limit ?? '20'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 20;

    const filter = { user: userId };
    const tabType = String(req.query?.type || 'all').trim().toLowerCase();
    if (tabType === 'like') {
      filter.type = 'like';
    } else if (tabType === 'comment') {
      filter.type = { $in: ['comment', 'reply'] };
    } else if (tabType === 'follow') {
      filter.type = 'follow';
    }

    const beforeRaw = req.query?.before !== undefined ? String(req.query.before).trim() : '';
    const isFirstPage = beforeRaw === '';
    const cacheKey = `notif:${userId}:${tabType}:${limit}`;
    if (isFirstPage) {
      const cached = getCache(cacheKey);
      if (cached !== undefined) {
        return sendJsonWithEtag(req, res, cached, 15);
      }
    }

    if (!isFirstPage) {
      const cursor = decodeCursor(beforeRaw);
      if (!cursor) {
        return res.status(400).json({ success: false, message: 'Mốc trang thông báo không hợp lệ' });
      }
      filter.$or = [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
      ];
    }

    const rows = await Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .populate('fromUser', 'username fullName profilePicture checkMark')
      .populate('post', '_id fileUrl type media caption')
      .populate('comment', '_id text parentId')
      .limit(limit + 1)
      .lean();

    const hasMore = rows.length > limit;
    const notifications = hasMore ? rows.slice(0, limit) : rows;
    const last = notifications[notifications.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(last) : null;

    const payload = {
      success: true,
      notifications,
      hasMore,
      nextCursor,
      limit,
    };
    if (isFirstPage) {
      setCache(cacheKey, payload, 60_000);
      return sendJsonWithEtag(req, res, payload, 15);
    }
    return res.json(payload);
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi lấy thông báo', error });
  }
};

// Đánh dấu đã đọc
export const markAsRead = async (req, res) => {
  try {
    const userId = req.user._id;
    await Notification.updateMany({ user: userId, isRead: false }, { isRead: true });
    invalidateNotificationCaches(userId);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi cập nhật', error });
  }
};
