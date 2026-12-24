import mongoose from 'mongoose';
import { validId } from '../server/groupAuth.js';
import Message from '../models/messenger.model.js';
import Group from '../models/groupConversation.model.js';
import User from '../models/user.model.js';
import ChatPreference from '../models/chatPreference.model.js';
import ChatReport from '../models/chatReport.model.js';
import { groupView } from './group.controller.js';
import { getIO } from '../middlewares/socket.middleware.js';
import { uploadImage, uploadVideo, deleteMedia } from '../utils/mediaUpload.js';
import { getVirtualUserByIdentifier } from '../helper/realisticEngagement.js';
import { ensureVirtualMessengerSeeded } from '../helper/virtualMessengerSeed.js';
import { getVirtualStoryStatusMap } from '../helper/virtualStories.js';
import {
  buildHasCheckMarkExpr,
  buildIsRealUserExpr,
  buildScoreExpr,
  compareRankedUsers,
  ensureEngagementScoresSynced,
  isRealUserDoc,
} from '../helper/userRanking.js';

async function resolveMessageReceiverId(rawReceiverId) {
  if (!rawReceiverId) return null;
  const raw = String(rawReceiverId).trim();
  if (/^[0-9a-fA-F]{24}$/.test(raw)) return raw;

  const vUser = getVirtualUserByIdentifier(raw);
  if (!vUser) return null;

  let existing = await User.findOne({ username: vUser.username }).select('_id profilePicture').lean();
  if (existing) {
    // Keep shadow virtual user's avatar synced with latest pretty Vietnamese avatar
    if (vUser.profilePicture && existing.profilePicture !== vUser.profilePicture) {
      await User.updateOne({ _id: existing._id }, { $set: { profilePicture: vUser.profilePicture } }).catch(() => {});
    }
    return existing._id;
  }

  try {
    const created = await User.create({
      username: vUser.username,
      fullName: vUser.fullName || vUser.username,
      email: `${vUser.username.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}@virtual.ig.local`,
      password: `Virtual_${vUser._id}_Pass2026!`,
      profilePicture: vUser.profilePicture,
      bio: vUser.bio || '',
      checkMark: Boolean(vUser.checkMark),
      gender: vUser.gender === 'women' ? 'female' : 'male',
    });
    return created._id;
  } catch {
    const fallback = await User.findOne({ username: vUser.username }).select('_id').lean();
    return fallback?._id || null;
  }
}

const isUserVisiblyOnline = (user, ioInstance) => {
  if (!user || user.showActivityStatus === false) return false;
  const uid = String(user._id);
  if (ioInstance?.isUserVisiblyOnline) return ioInstance.isUserVisiblyOnline(uid);
  return Boolean(ioInstance?.onlineUsers?.has(uid));
};

// Gửi tin nhắn (hỗ trợ gửi file upload hoặc đính kèm mediaUrl/mediaType từ Story)
export const sendMessage = async (req, res) => {
  try {
    const {
      receiverId: rawReceiverId,
      message,
      replyTo,
      mediaUrl: bodyMediaUrl,
      mediaType: bodyMediaType,
      storyReply: rawStoryReply,
    } = req.body;
    const senderId = req.user._id;
    let mediaUrl =
      typeof bodyMediaUrl === 'string' && bodyMediaUrl.trim()
        ? bodyMediaUrl.trim()
        : null;
    let mediaType =
      bodyMediaType === 'video' || bodyMediaType === 'image'
        ? bodyMediaType
        : null;
    let mediaProvider = null;
    let mediaStorageKey = null;
    let posterUrl = null;
    let posterStorageKey = null;
    let storyReply = undefined;
    if (rawStoryReply && typeof rawStoryReply === 'object') {
      storyReply = {
        storyId: typeof rawStoryReply.storyId === 'string' ? rawStoryReply.storyId.trim() : '',
        authorId: typeof rawStoryReply.authorId === 'string' ? rawStoryReply.authorId.trim() : '',
        authorUsername:
          typeof rawStoryReply.authorUsername === 'string'
            ? rawStoryReply.authorUsername.trim()
            : '',
        reaction: Boolean(rawStoryReply.reaction),
      };
    }

    // Xử lý file upload nếu có
    if (req.file) {
      if (req.file.mimetype.startsWith('image/')) {
        const result = await uploadImage(req.file.path, 'messenger/images');
        mediaUrl = result.secure_url;
        mediaType = 'image';
        mediaProvider = result.provider;
        mediaStorageKey = result.storageKey;
      } else if (req.file.mimetype.startsWith('video/')) {
        const result = await uploadVideo(req.file.path, 'messenger/videos');
        mediaUrl = result.secure_url;
        mediaType = 'video';
        mediaProvider = result.provider;
        mediaStorageKey = result.storageKey;
      }
    }

    const receiverId = await resolveMessageReceiverId(rawReceiverId);

    if (!receiverId || (!message && !mediaUrl)) {
      return res.status(400).json({ message: 'receiverId và message hoặc media là bắt buộc' });
    }

    // Kiểm tra tin nhắn được reply có tồn tại không (nếu có replyTo)
    let parentMessage = null;
    if (replyTo) {
      parentMessage = await Message.findById(replyTo)
        .populate('senderId', 'username fullName')
        .populate('receiverId', 'username fullName');

      if (!parentMessage) {
        return res.status(400).json({ message: 'Tin nhắn được reply không tồn tại' });
      }
    }

    // Xác định rõ ràng replyTo là trả lời tin nhắn của chính mình hay của người khác
    let replyType = null;
    if (parentMessage) {
      if (parentMessage.senderId.toString() === senderId.toString()) {
        replyType = "self"; // Trả lời tin nhắn của chính mình
      } else {
        replyType = "other"; // Trả lời tin nhắn của người khác
      }
    }

    const isSelfChat = senderId.toString() === receiverId.toString();

    if (!isSelfChat && mongoose.connection.readyState === 1) {
      const blockRecord = await ChatPreference.findOne({
        blocked: true,
        $or: [
          { ownerId: senderId, targetUserId: receiverId },
          { ownerId: receiverId, targetUserId: senderId },
        ],
      }).lean();
      if (blockRecord) {
        const msg =
          String(blockRecord.ownerId) === String(senderId)
            ? 'Bạn đã chặn người dùng này. Hãy bỏ chặn để tiếp tục nhắn tin.'
            : 'Bạn không thể gửi tin nhắn cho người dùng này.';
        return res.status(403).json({ message: msg });
      }
    }

    const newMessage = new Message({
      senderId,
      receiverId,
      message,
      replyTo: parentMessage ? parentMessage._id : undefined,
      mediaUrl,
      mediaType,
      mediaProvider,
      mediaStorageKey,
      posterUrl,
      posterStorageKey,
      ...(storyReply ? { storyReply } : {}),
      isRead: isSelfChat,
      replyType // Thêm trường này để FE biết rõ loại reply
    });

    const savedMessage = await newMessage.save();

    // Populate để lấy thông tin đầy đủ
    const populatedMessage = await Message.findById(savedMessage._id)
      .populate('senderId', 'username fullName profilePicture checkMark lastActive lastOnline')
      .populate('receiverId', 'username fullName profilePicture checkMark lastActive lastOnline')
      .populate({
        path: 'replyTo',
        populate: {
          path: 'senderId',
          select: 'username fullName'
        }
      });

    const responseMessage = { ...populatedMessage.toObject(), replyType };

    // Broadcast realtime ONCE so Story replies/reactions & REST messages appear instantly in Messenger without duplicate client emits
    try {
      const io = getIO();
      if (io) {
        const socketPayload = {
          _id: populatedMessage._id,
          message: populatedMessage.message,
          senderId: populatedMessage.senderId,
          receiverId: populatedMessage.receiverId,
          createdAt: populatedMessage.createdAt,
          isRead: populatedMessage.isRead,
          author: populatedMessage.senderId,
          replyTo: populatedMessage.replyTo || null,
          mediaUrl: populatedMessage.mediaUrl,
          mediaType: populatedMessage.mediaType,
          ...(populatedMessage.storyReply ? { storyReply: populatedMessage.storyReply } : {}),
        };
        io.to(receiverId.toString()).emit('receiveMessage', socketPayload);
        if (!isSelfChat) {
          io.to(senderId.toString()).emit('receiveMessage', socketPayload);
        }
      }
    } catch {
      // Realtime broadcast is optional if socket server is not initialized
    }

    // Đưa replyType vào response
    return res.status(201).json({
      message: responseMessage
    });
  } catch (error) {
    console.error('Lỗi gửi tin nhắn:', error);
    return res.status(500).json({ message: 'Lỗi server khi gửi tin nhắn' });
  }
};

// lấy tin nhắn giữa 2 người dùng
export const getMessages = async (req, res) => {
  try {
    const userId1 = req.user._id.toString();
    const userId2 = req.params.userId;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const loadAll = req.query.loadAll === 'true';

    if (!userId2) {
      return res.status(400).json({ message: 'userId là bắt buộc' });
    }

    let messages;
    let totalMessages = 0;
    let hasMore = false;

    const populateOptions = [
      { path: 'senderId', select: '_id username fullName profilePicture checkMark' },
      { path: 'receiverId', select: '_id username fullName profilePicture checkMark' },
      {
        path: 'replyTo',
        populate: {
          path: 'senderId',
          select: 'username fullName'
        }
      }
    ];

    if (loadAll) {
      messages = await Message.find({
        $or: [
          { senderId: userId1, receiverId: userId2 },
          { senderId: userId2, receiverId: userId1 },
        ],
        deletedFor: { $ne: req.user._id },
      })
        .populate(populateOptions)
        .sort({ createdAt: 1 })
        .lean();

      totalMessages = messages.length;
    } else {
      const skip = (page - 1) * limit;

      totalMessages = await Message.countDocuments({
        $or: [
          { senderId: userId1, receiverId: userId2 },
          { senderId: userId2, receiverId: userId1 },
        ],
        deletedFor: { $ne: req.user._id },
      });

      messages = await Message.find({
        $or: [
          { senderId: userId1, receiverId: userId2 },
          { senderId: userId2, receiverId: userId1 },
        ],
        deletedFor: { $ne: req.user._id },
      })
        .populate(populateOptions)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();

      messages.reverse();
      hasMore = skip + limit < totalMessages;
    }

    // Đánh dấu tin nhắn từ người khác là đã đọc
    const unreadMessageIds = messages
      .filter(msg =>
        msg.senderId._id.toString() === userId2 &&
        msg.receiverId._id.toString() === userId1 &&
        !msg.isRead
      )
      .map(msg => msg._id);

    if (unreadMessageIds.length > 0) {
      await Message.updateMany(
        { _id: { $in: unreadMessageIds } },
        { isRead: true }
      );

      const io = getIO();
      if (io) {
        io.to(userId2).emit('messagesRead', {
          messageIds: unreadMessageIds,
          readBy: userId1
        });
      }
    }

    // Format response data
    const formattedMessages = messages.map(msg => {
      // Xác định rõ ràng replyType cho từng message
      let replyType = null;
      let replyToWithType = null;
      if (msg.replyTo && typeof msg.replyTo === 'object' && msg.replyTo.senderId) {
        // Nếu senderId là object, lấy _id, nếu là string thì dùng luôn
        const replySenderId = typeof msg.replyTo.senderId === 'object' ? msg.replyTo.senderId._id : msg.replyTo.senderId;
        if (replySenderId && replySenderId.toString() === msg.senderId._id.toString()) {
          replyType = 'self';
        } else {
          replyType = 'other';
        }
        // Gắn replyType vào replyTo object để FE phân biệt
        replyToWithType = { ...msg.replyTo, replyType };
      } else {
        replyToWithType = msg.replyTo || null;
      }
      return {
        _id: msg._id,
        senderId: msg.senderId,
        receiverId: msg.receiverId,
        message: msg.isRecalled ? '' : msg.message,
        mediaUrl: msg.isRecalled ? null : msg.mediaUrl,
        mediaType: msg.isRecalled ? null : msg.mediaType,
        ...(msg.storyReply ? { storyReply: msg.storyReply } : {}),
        isRecalled: Boolean(msg.isRecalled),
        recalledAt: msg.recalledAt || null,
        ...(msg.call ? { call: msg.call } : {}),
        replyTo: replyToWithType,
        isRead: unreadMessageIds.includes(msg._id.toString()) ? true : msg.isRead,
        createdAt: msg.createdAt,
        updatedAt: msg.updatedAt,
        isOwnMessage: msg.senderId._id.toString() === userId1,
        replyType // Thêm trường này vào mỗi message (nếu cần tổng thể)
      };
    });

    return res.status(200).json({
      messages: formattedMessages,
      pagination: {
        currentPage: page,
        totalMessages,
        hasMore,
        messagesPerPage: limit
      },
      unreadCount: unreadMessageIds.length
    });

  } catch (error) {
    console.error('Lỗi lấy tin nhắn:', error);
    return res.status(500).json({ message: 'Lỗi server khi lấy tin nhắn' });
  }
};

// cuộn để lấy tin nhắn với phân trang
export const getMessagesWithPagination = async (req, res) => {
  try {
    const userId1 = validId(req.user._id.toString());
    const userId2 = validId(req.params.userId);
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return res.status(400).json({ message: 'Giới hạn trang cần từ 1 đến 50' });
    const pair = {
      $or: [{ senderId: userId1, receiverId: userId2 }, { senderId: userId2, receiverId: userId1 }],
      deletedFor: { $ne: userId1 },
    };
    let query = pair;
    if (req.query.before !== undefined) {
      const cursor = await Message.findOne({ ...pair, _id: validId(req.query.before) }).lean();
      if (!cursor) return res.status(400).json({ message: 'Mốc trang không thuộc hội thoại' });
      query = { $and: [pair, { $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }] }] };
    }
    const rows = await Message.find(query)
      .populate('senderId', '_id username fullName profilePicture checkMark')
      .populate('receiverId', '_id username fullName profilePicture checkMark')
      .populate({ path: 'replyTo', populate: { path: 'senderId', select: 'username fullName' } })
      .sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
    const hasMore = rows.length > limit;
    const messages = rows.slice(0, limit).reverse();
    // Fetching is read-only: background warmup must not consume unread messages.
    return res.status(200).json({
      messages: messages.map(msg => ({
        ...msg,
        message: msg.isRecalled ? '' : msg.message,
        mediaUrl: msg.isRecalled ? null : msg.mediaUrl,
        mediaType: msg.isRecalled ? null : msg.mediaType,
        ...(msg.storyReply ? { storyReply: msg.storyReply } : {}),
        isRecalled: Boolean(msg.isRecalled),
        recalledAt: msg.recalledAt || null,
        isOwnMessage: msg.senderId._id.toString() === userId1,
      })),
      hasMore, nextCursor: hasMore ? String(messages[0]._id) : null,
      oldestTimestamp: messages[0]?.createdAt || null,
    });

  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi lấy tin nhắn phân trang:', error);
    return res.status(500).json({ message: 'Lỗi server khi lấy tin nhắn' });
  }
};

// Lấy số lượng tin nhắn chưa đọc
export const getUnreadCount = async (req, res) => {
  try {
    const senderId = req.params.senderId;
    const receiverId = req.query.receiverId;

    if (!senderId || !receiverId) {
      return res.status(400).json({ message: 'Thiếu senderId hoặc receiverId' });
    }

    // Đếm số lượng tin nhắn chưa đọc từ senderId gửi cho receiverId
    const count = await Message.countDocuments({
      senderId,
      receiverId,
      isRead: false
    });

    // Lấy tin nhắn chưa đọc mới nhất từ senderId gửi cho receiverId
    const latestUnread = await Message.findOne({
      senderId,
      receiverId,
      isRead: false
    })
      .sort({ createdAt: -1 })
      .select('message')
      .lean();

    return res.status(200).json({
      unreadCount: count,
      message: latestUnread ? latestUnread.message : null
    });
  } catch (error) {
    console.error('Lỗi khi lấy số tin nhắn chưa đọc:', error);
    return res.status(500).json({ message: 'Lỗi server' });
  }
};

// trạng thái online/ offline của người dùng
export const checkUserStatus = async (req, res) => {
  try {
    const { identifier } = req.params;
    const io = getIO();
    const onlineUsers = io.onlineUsers || new Map();

    let user;
    if (identifier.match(/^[0-9a-fA-F]{24}$/)) {
      user = await User.findById(identifier)
        .select('username lastActive lastOnline isOnline showActivityStatus');
    } else {
      user = await User.findOne({ username: identifier })
        .select('username lastActive lastOnline isOnline showActivityStatus');
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy người dùng'
      });
    }

    const isOnline = isUserVisiblyOnline(user, io);

    // Nếu user offline và lastOnline là null, cập nhật lastOnline bằng lastActive
    if (!isOnline && !user.lastOnline && user.lastActive) {
      await User.findByIdAndUpdate(user._id, {
        lastOnline: user.lastActive
      });
      user.lastOnline = user.lastActive;
    }

    return res.status(200).json({
      success: true,
      userId: user._id,
      username: user.username,
      status: isOnline ? 'online' : 'offline',
      lastActive: user.lastActive || new Date(),
      lastOnline: user.lastOnline || user.lastActive || new Date()
    });
  } catch (error) {
    console.error('Lỗi kiểm tra trạng thái:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi server khi kiểm tra trạng thái online'
    });
  }
};

// lấy danh sách người dùng để nhắn tin
export const getUserMessages = async (req, res) => {
  try {
    await Promise.all([
      ensureVirtualMessengerSeeded().catch(() => {}),
      ensureEngagementScoresSynced().catch(() => {}),
    ]);
    const userId = req.user._id.toString();
    const io = getIO();
    const Story = (await import('../models/story.model.js')).default;
    const virtualStoryMap = getVirtualStoryStatusMap(userId);

    const users = await User.find({})
      .select('_id username fullName profilePicture checkMark email isVirtual isFake recommendationScore lastActive lastOnline showActivityStatus')
      .lean();

    users.sort((a, b) => {
      const rank = compareRankedUsers(a, b);
      if (rank !== 0) return rank;
      const aTime = a.lastActive ? new Date(a.lastActive).getTime() : 0;
      const bTime = b.lastActive ? new Date(b.lastActive).getTime() : 0;
      return bTime - aTime;
    });

    const vanlocDoc = users.find((u) => u.username === 'vanloc19_6');
    const vanlocId = vanlocDoc?._id;
    const userIds = users.map((u) => u._id);

    const activeStories = await Story.find({
      author: { $in: userIds },
      isArchived: false,
      $or: [
        { expiresAt: { $gt: new Date() } },
        ...(vanlocId ? [{ author: vanlocId }] : []),
      ],
    })
      .select('author viewers')
      .lean();

    const storiesByAuthor = new Map();
    for (const s of activeStories) {
      const aid = s.author?.toString();
      if (!aid) continue;
      if (!storiesByAuthor.has(aid)) storiesByAuthor.set(aid, []);
      storiesByAuthor.get(aid).push(s);
    }

    const usersWithStatus = users.map((u) => {
      const uid = u._id.toString();
      const authorStories = storiesByAuthor.get(uid) || [];
      const virtualStatus = virtualStoryMap.get(u.username);
      const hasStory = authorStories.length > 0 || Boolean(virtualStatus?.hasStory);
      const realAllViewed =
        authorStories.length > 0 &&
        authorStories.every(
          (s) =>
            Array.isArray(s.viewers) &&
            s.viewers.some((v) => (v.user || v._id)?.toString() === userId)
        );
      const hasViewedStories =
        hasStory &&
        (authorStories.length > 0 ? realAllViewed : Boolean(virtualStatus?.hasViewedStories));

      return {
        _id: u._id,
        username: u.username,
        fullName: u.fullName || u.username,
        profilePicture: u.profilePicture,
        checkMark: !!u.checkMark,
        isReal: isRealUserDoc(u),
        recommendationScore: Number(u.recommendationScore) || 0,
        isSelf: uid === userId,
        isOnline: isUserVisiblyOnline(u, io),
        lastActive: u.lastActive,
        lastOnline: u.lastOnline,
        hasStory,
        hasViewedStories,
      };
    });

    return res.status(200).json(usersWithStatus);
  } catch (error) {
    console.error('Lỗi lấy danh sách user:', error);
    return res.status(500).json({ message: 'Lỗi server khi lấy danh sách user' });
  }
};

// Thêm controller mới
export const getRecentChats = async (req, res) => {
  try {
    const userId = req.user._id;
    const io = getIO();
    const onlineUsers = io.onlineUsers || new Map();

    // Lấy tin nhắn mới nhất cho mỗi cuộc trò chuyện
    const recentMessages = await Message.aggregate([
      {
        $match: {
          $or: [
            { senderId: userId },
            { receiverId: userId }
          ],
          deletedFor: { $ne: userId }
        }
      },
      {
        $sort: { createdAt: -1 }
      },
      {
        $group: {
          _id: {
            $cond: {
              if: { $eq: ["$senderId", userId] },
              then: "$receiverId",
              else: "$senderId"
            }
          },
          messageId: { $first: "$_id" },
          lastMessage: { $first: "$message" },
          isRecalled: { $first: "$isRecalled" },
          call: { $first: "$call" },
          storyReply: { $first: "$storyReply" },
          senderId: { $first: "$senderId" },
          createdAt: { $first: "$createdAt" },
          isRead: { $first: "$isRead" }
        }
      }
    ]);

    // Batch-fetch thông tin user cho tất cả cuộc trò chuyện trong 1 query
    const partnerIds = recentMessages.map((chat) => chat._id).filter(Boolean);
    const partnerUsers = partnerIds.length > 0
      ? await User.find({ _id: { $in: partnerIds } })
          .select('username fullName profilePicture checkMark email isVirtual isFake recommendationScore lastActive lastOnline showActivityStatus')
          .lean()
      : [];
    const userMap = new Map(partnerUsers.map((u) => [u._id.toString(), u]));
    const viewerIdStr = userId.toString();
    const virtualStoryMap = getVirtualStoryStatusMap(viewerIdStr);
    const Story = (await import('../models/story.model.js')).default;
    const vanlocPartner = partnerUsers.find((u) => u.username === 'vanloc19_6');
    const activePartnerStories = partnerIds.length > 0
      ? await Story.find({
          author: { $in: partnerIds },
          isArchived: false,
          $or: [
            { expiresAt: { $gt: new Date() } },
            ...(vanlocPartner ? [{ author: vanlocPartner._id }] : []),
          ],
        })
          .select('author viewers')
          .lean()
      : [];
    const partnerStoriesByAuthor = new Map();
    for (const s of activePartnerStories) {
      const aid = s.author?.toString();
      if (!aid) continue;
      if (!partnerStoriesByAuthor.has(aid)) partnerStoriesByAuthor.set(aid, []);
      partnerStoriesByAuthor.get(aid).push(s);
    }

    const filteredChats = recentMessages
      .map((chat) => {
        const otherUser = userMap.get(chat._id?.toString());
        if (!otherUser) return null;
        const oid = otherUser._id.toString();
        const authorStories = partnerStoriesByAuthor.get(oid) || [];
        const virtualStatus = virtualStoryMap.get(otherUser.username);
        const hasStory = authorStories.length > 0 || Boolean(virtualStatus?.hasStory);
        const realAllViewed =
          authorStories.length > 0 &&
          authorStories.every(
            (s) =>
              Array.isArray(s.viewers) &&
              s.viewers.some((v) => (v.user || v._id)?.toString() === viewerIdStr)
          );
        const hasViewedStories =
          hasStory &&
          (authorStories.length > 0 ? realAllViewed : Boolean(virtualStatus?.hasViewedStories));

        return {
          user: {
            _id: otherUser._id,
            username: otherUser.username,
            fullName: otherUser.fullName,
            profilePicture: otherUser.profilePicture,
            checkMark: !!otherUser.checkMark,
            isReal: isRealUserDoc(otherUser),
            recommendationScore: Number(otherUser.recommendationScore) || 0,
            isOnline: isUserVisiblyOnline(otherUser, io),
            lastActive: otherUser.lastActive,
            lastOnline: otherUser.lastOnline,
            hasStory,
            hasViewedStories,
          },
          lastMessage: {
            _id: chat.messageId,
            message: chat.isRecalled ? 'Tin nhắn đã được thu hồi' : chat.lastMessage,
            isRecalled: Boolean(chat.isRecalled),
            ...(chat.call ? { call: chat.call } : {}),
            ...(chat.storyReply ? { storyReply: chat.storyReply } : {}),
            isOwnMessage: chat.senderId.equals(userId),
            createdAt: chat.createdAt,
            isRead: chat.isRead
          }
        };
      })
      .filter((chat) => chat !== null)
      .sort((a, b) => {
        const realDiff = (b.user.isReal ? 1 : 0) - (a.user.isReal ? 1 : 0);
        if (realDiff !== 0) return realDiff;
        const checkDiff = (b.user.checkMark ? 1 : 0) - (a.user.checkMark ? 1 : 0);
        if (checkDiff !== 0) return checkDiff;
        return new Date(b.lastMessage.createdAt) - new Date(a.lastMessage.createdAt);
      });

    return res.status(200).json(filteredChats);
  } catch (error) {
    console.error('Lỗi khi lấy danh sách chat gần đây:', error);
    return res.status(500).json({
      message: 'Lỗi server khi lấy danh sách chat gần đây'
    });
  }
};

// đánh dấu tin nhắn đã đọc
export const markMessagesAsRead = async (req, res) => {
  try {
    const { messageIds, senderId } = req.body;
    const receiverId = req.user._id;

    if (!messageIds || !Array.isArray(messageIds) || !senderId) {
      return res.status(400).json({
        message: 'messageIds (array) và senderId là bắt buộc'
      });
    }

    // Cập nhật trạng thái đã đọc cho các tin nhắn
    await Message.updateMany(
      {
        _id: { $in: messageIds },
        senderId: senderId,
        receiverId: receiverId
      },
      { isRead: true }
    );

    const io = getIO();

    // Lấy thông tin user để gửi về
    const receiver = await User.findById(receiverId)
      .select('username profilePicture checkMark lastActive lastOnline');

    // Tạo object chứa thông tin cập nhật
    const updateData = {
      user: {
        _id: receiver._id,
        username: receiver.username,
        profilePicture: receiver.profilePicture,
        checkMark: !!receiver.checkMark,
        isOnline: io.onlineUsers.has(receiver._id.toString()),
        lastActive: receiver.lastActive,
        lastOnline: receiver.lastOnline
      },
      messages: messageIds.map(id => ({
        messageId: id,
        isRead: true
      }))
    };

    // Emit cho người gửi tin nhắn
    io.to(senderId.toString()).emit('messagesStatusUpdate', updateData);

    // Emit cho người nhận tin nhắn
    io.to(receiverId.toString()).emit('messagesStatusUpdate', updateData);

    // Emit cập nhật trạng thái trong recent chats
    io.to(senderId.toString()).emit('updateRecentChat', {
      userId: receiverId,
      lastMessageId: messageIds[messageIds.length - 1],
      isRead: true
    });

    return res.status(200).json({
      success: true,
      message: 'Đã cập nhật trạng thái đọc tin nhắn'
    });

  } catch (error) {
    console.error('Lỗi khi đánh dấu tin nhắn đã đọc:', error);
    return res.status(500).json({
      message: 'Lỗi server khi đánh dấu tin nhắn đã đọc'
    });
  }
};

// Xóa tất cả tin nhắn giữa 2 user (bao gồm cả media trên Cloudinary)
export const deleteMessagesBetweenUsers = async (req, res) => {
  try {
    const userId1 = req.user._id.toString();
    const userId2 = req.params.userId;
    if (!userId2) {
      return res.status(400).json({ message: 'userId là bắt buộc' });
    }
    // Lấy tất cả tin nhắn giữa 2 user
    const messages = await Message.find({
      $or: [
        { senderId: userId1, receiverId: userId2 },
        { senderId: userId2, receiverId: userId1 },
      ],
    });
    // Xóa media theo provider/storageKey (hoặc Cloudinary cũ nếu tin nhắn cũ chưa backfill)
    for (const msg of messages) {
      if (msg.mediaUrl || msg.mediaStorageKey) {
        let publicId = msg.mediaStorageKey || null;
        if (!publicId && /res\.cloudinary\.com/i.test(msg.mediaUrl || '')) {
          publicId = msg.mediaUrl.split('/').slice(-2).join('/').replace(/\.(jpg|jpeg|png|mp4|webm|mov|gif)$/i, '');
        }
        try {
          await deleteMedia({
            provider: msg.mediaProvider || null,
            storageKey: msg.mediaStorageKey || null,
            publicId,
            url: msg.mediaUrl,
            resourceType: msg.mediaType === 'video' || msg.mediaType === 'audio' ? 'video' : 'image',
          });
          if (msg.posterStorageKey) {
            await deleteMedia({ provider: 'imagekit', storageKey: msg.posterStorageKey, url: msg.posterUrl, resourceType: 'image' });
          }
        } catch (err) {
          console.error('Lỗi xóa media:', err);
        }
      }
    }
    // Xóa tin nhắn trong MongoDB
    await Message.deleteMany({
      $or: [
        { senderId: userId1, receiverId: userId2 },
        { senderId: userId2, receiverId: userId1 },
      ],
    });
    return res.status(200).json({ success: true, message: 'Đã xóa toàn bộ tin nhắn giữa 2 người dùng' });
  } catch (error) {
    console.error('Lỗi khi xóa tin nhắn giữa 2 user:', error);
    return res.status(500).json({ message: 'Lỗi server khi xóa tin nhắn' });
  }
};

// Tìm kiếm hội thoại nhóm và tài khoản người dùng (chuẩn Direct Search, phân trang limit=20)
export const searchMessenger = async (req, res) => {
  try {
    await Promise.all([
      ensureVirtualMessengerSeeded().catch(() => {}),
      ensureEngagementScoresSynced().catch(() => {}),
    ]);

    const raw = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    const qLower = raw.toLowerCase();
    const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = escaped ? new RegExp(escaped, 'i') : null;
    const prefixRegex = escaped ? new RegExp(`^${escaped}`, 'i') : null;
    const rawPage = Number.parseInt(String(req.query?.page ?? '1'), 10);
    const rawLimit = Number.parseInt(String(req.query?.limit ?? '20'), 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 20;
    const skip = (page - 1) * limit;

    let ioInstance = null;
    try {
      ioInstance = getIO();
    } catch {
      // Presence optional
    }

    const userFilter = regex
      ? { $or: [{ username: regex }, { fullName: regex }] }
      : { _id: { $ne: req.user._id } };

    const groupFilter = regex
      ? { members: req.user._id, name: regex }
      : { members: req.user._id };

    const addFieldsStage = {
      isReal: buildIsRealUserExpr(),
      hasCheckMark: buildHasCheckMarkExpr(),
      score: buildScoreExpr(),
      ...(raw
        ? {
            exactMatch: {
              $cond: [{ $eq: [{ $toLower: '$username' }, qLower] }, 1, 0],
            },
            prefixMatch: {
              $cond: [
                {
                  $or: [
                    { $regexMatch: { input: { $ifNull: ['$username', ''] }, regex: prefixRegex } },
                    { $regexMatch: { input: { $ifNull: ['$fullName', ''] }, regex: prefixRegex } },
                  ],
                },
                1,
                0,
              ],
            },
          }
        : {}),
    };

    const sortStage = raw
      ? { exactMatch: -1, isReal: -1, hasCheckMark: -1, score: -1, prefixMatch: -1, _id: -1 }
      : { isReal: -1, hasCheckMark: -1, score: -1, _id: -1 };

    const [aggResult, groupDocs] = await Promise.all([
      User.aggregate([
        { $match: userFilter },
        { $addFields: addFieldsStage },
        { $sort: sortStage },
        {
          $facet: {
            items: [
              { $skip: skip },
              { $limit: limit },
              {
                $project: {
                  username: 1,
                  fullName: 1,
                  profilePicture: 1,
                  checkMark: 1,
                  bio: 1,
                  isOnline: 1,
                  lastActive: 1,
                  lastOnline: 1,
                  showActivityStatus: 1,
                  isReal: 1,
                  score: 1,
                },
              },
            ],
            meta: [{ $count: 'total' }],
          },
        },
      ]),
      page === 1
        ? Group.find(groupFilter)
            .sort({ updatedAt: -1 })
            .limit(20)
            .populate('members', 'username fullName profilePicture')
        : Promise.resolve([]),
    ]);

    const userDocs = Array.isArray(aggResult?.[0]?.items) ? aggResult[0].items : [];
    const total = Number(aggResult?.[0]?.meta?.[0]?.total || 0);
    const hasMore = skip + userDocs.length < total;

    const currentId = String(req.user._id);
    const users = userDocs.map((u) => ({
      _id: String(u._id),
      username: u.username,
      fullName: u.fullName || '',
      profilePicture: u.profilePicture || '',
      checkMark: Boolean(u.checkMark),
      isReal: Boolean(u.isReal),
      recommendationScore: Number(u.score) || 0,
      bio: u.bio || '',
      isSelf: String(u._id) === currentId,
      isOnline: isUserVisiblyOnline(u, ioInstance),
      lastActive: u.lastActive || '',
      lastOnline: u.lastOnline || '',
    }));

    const groups = await Promise.all(groupDocs.map((g) => groupView(g, req.user._id)));

    return res.json({ users, groups, page, limit, total, hasMore });
  } catch (error) {
    console.error('Lỗi khi tìm kiếm messenger:', error);
    return res.status(500).json({ message: 'Không thể tìm kiếm hội thoại' });
  }
};

// Lấy tùy chọn cuộc trò chuyện 1-1 (tắt thông báo, biệt danh, trạng thái chặn)
export const getChatPreferences = async (req, res) => {
  try {
    const ownerId = validId(String(req.user._id));
    const targetUserId = validId(req.params.targetUserId);
    const isSelf = ownerId === targetUserId;

    const [ownPref, reversePref] = await Promise.all([
      ChatPreference.findOne({ ownerId, targetUserId }).lean(),
      isSelf ? null : ChatPreference.findOne({ ownerId: targetUserId, targetUserId: ownerId }).lean(),
    ]);

    return res.json({
      muted: Boolean(ownPref?.muted),
      nickname: ownPref?.nickname || '',
      isBlockedByMe: isSelf ? false : Boolean(ownPref?.blocked),
      hasBlockedMe: isSelf ? false : Boolean(reversePref?.blocked),
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi lấy tùy chọn trò chuyện:', error);
    return res.status(500).json({ message: 'Không thể lấy tùy chọn trò chuyện' });
  }
};

// Cập nhật tùy chọn cuộc trò chuyện 1-1 (tắt thông báo, biệt danh, chặn/bỏ chặn)
export const updateChatPreferences = async (req, res) => {
  try {
    const ownerId = validId(String(req.user._id));
    const targetUserId = validId(req.params.targetUserId);
    const isSelf = ownerId === targetUserId;

    const targetExists = await User.exists({ _id: targetUserId });
    if (!targetExists) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' });
    }

    const update = {};
    if (typeof req.body?.muted === 'boolean') {
      update.muted = req.body.muted;
    }
    if (typeof req.body?.nickname === 'string') {
      const trimmed = req.body.nickname.trim();
      if (trimmed.length > 50) {
        return res.status(400).json({ message: 'Biệt danh tối đa 50 ký tự' });
      }
      update.nickname = trimmed;
    }
    if (typeof req.body?.blocked === 'boolean') {
      if (isSelf) {
        return res.status(400).json({ message: 'Không thể tự chặn chính mình' });
      }
      update.blocked = req.body.blocked;
    }

    const pref = await ChatPreference.findOneAndUpdate(
      { ownerId, targetUserId },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    const reversePref = isSelf
      ? null
      : await ChatPreference.findOne({ ownerId: targetUserId, targetUserId: ownerId }).lean();

    return res.json({
      muted: Boolean(pref?.muted),
      nickname: pref?.nickname || '',
      isBlockedByMe: isSelf ? false : Boolean(pref?.blocked),
      hasBlockedMe: isSelf ? false : Boolean(reversePref?.blocked),
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi cập nhật tùy chọn trò chuyện:', error);
    return res.status(500).json({ message: 'Không thể cập nhật tùy chọn trò chuyện' });
  }
};

// Báo cáo người dùng trong cuộc trò chuyện 1-1
export const reportChatUser = async (req, res) => {
  try {
    const reporterId = validId(String(req.user._id));
    const reportedUserId = validId(req.params.targetUserId);
    if (reporterId === reportedUserId) {
      return res.status(400).json({ message: 'Không thể báo cáo chính mình' });
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    const details = typeof req.body?.details === 'string' ? req.body.details.trim() : '';
    if (!reason || reason.length > 200) {
      return res.status(400).json({ message: 'Vui lòng chọn lý do báo cáo hợp lệ' });
    }
    const report = await ChatReport.create({
      reporterId,
      reportedUserId,
      reason,
      details: details.slice(0, 1000),
    });
    return res.status(201).json({
      ok: true,
      reportId: String(report._id),
      message: 'Cảm ơn bạn đã báo cáo. Chúng tôi sẽ xem xét.',
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi báo cáo người dùng:', error);
    return res.status(500).json({ message: 'Không thể gửi báo cáo' });
  }
};

// Xóa đoạn chat ở phía người dùng hiện tại (soft-delete qua deletedFor, không xóa phía người kia)
export const clearDirectConversation = async (req, res) => {
  try {
    const ownerId = validId(String(req.user._id));
    const targetUserId = validId(req.params.targetUserId);
    const now = new Date();

    await Promise.all([
      Message.updateMany(
        {
          $or: [
            { senderId: ownerId, receiverId: targetUserId },
            { senderId: targetUserId, receiverId: ownerId },
          ],
          deletedFor: { $ne: req.user._id },
        },
        { $addToSet: { deletedFor: req.user._id } }
      ),
      ChatPreference.findOneAndUpdate(
        { ownerId, targetUserId },
        { $set: { clearedBefore: now } },
        { upsert: true, new: true }
      ),
    ]);

    return res.json({ ok: true, message: 'Đã xóa đoạn chat ở phía bạn' });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi xóa đoạn chat:', error);
    return res.status(500).json({ message: 'Không thể xóa đoạn chat' });
  }
};

// Thu hồi tin nhắn 1-1 ở phía mọi người (chỉ người gửi mới thu hồi được)
export const recallDirectMessage = async (req, res) => {
  try {
    const userId = validId(String(req.user._id));
    const messageId = validId(req.params.messageId);
    const msg = await Message.findById(messageId);
    if (!msg) return res.status(404).json({ message: 'Không tìm thấy tin nhắn' });
    if (String(msg.senderId) !== userId) {
      return res.status(403).json({ message: 'Bạn chỉ có thể thu hồi tin nhắn của chính mình' });
    }
    const recalledAt = new Date();
    msg.isRecalled = true;
    msg.recalledAt = recalledAt;
    msg.message = '';
    msg.mediaUrl = null;
    msg.mediaType = null;
    msg.mediaProvider = null;
    msg.mediaStorageKey = null;
    await msg.save();

    try {
      const io = getIO();
      const payload = {
        messageId: String(msg._id),
        senderId: String(msg.senderId),
        receiverId: String(msg.receiverId),
        recalledAt: recalledAt.toISOString(),
      };
      io.to(String(msg.senderId)).emit('messageRecalled', payload);
      if (String(msg.receiverId) !== String(msg.senderId)) {
        io.to(String(msg.receiverId)).emit('messageRecalled', payload);
      }
    } catch {
      // socket optional
    }

    return res.json({
      ok: true,
      messageId: String(msg._id),
      recalledAt: recalledAt.toISOString(),
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi thu hồi tin nhắn:', error);
    return res.status(500).json({ message: 'Không thể thu hồi tin nhắn' });
  }
};

// Xóa tin nhắn 1-1 chỉ ở phía bạn (deletedFor)
export const deleteDirectMessageForMe = async (req, res) => {
  try {
    const userId = validId(String(req.user._id));
    const messageId = validId(req.params.messageId);
    const updated = await Message.updateOne(
      {
        _id: messageId,
        $or: [{ senderId: userId }, { receiverId: userId }],
      },
      { $addToSet: { deletedFor: req.user._id } }
    );
    if (!updated.matchedCount) {
      return res.status(404).json({ message: 'Không tìm thấy tin nhắn' });
    }
    return res.json({ ok: true, messageId });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ message: error.message });
    console.error('Lỗi xóa tin nhắn ở phía bạn:', error);
    return res.status(500).json({ message: 'Không thể xóa tin nhắn' });
  }
};
