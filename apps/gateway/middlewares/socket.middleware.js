import { Server as SocketIOServer } from 'socket.io';
import { COMPOSER_TRANSPORT_LIMIT } from '../server/composer.service.js';
import { handleMessages } from '../server/message.service.js';
import { handleCall, deliverPendingDirectCall } from '../server/call.service.js';
import { createCommentForPost, createCommentForReel, emitCommentsListForItem } from '../server/comment.service.js';
import { viewStory } from '../server/story.service.js';
import User from '../models/user.model.js';
import { installGroupAuth, protectGroupSocket } from '../server/groupAuth.js';
import { handleGroupCalls } from '../server/groupCall.service.js';
import { getAllowedOrigins } from './cors.middleware.js';

let io;
const onlineUsers = new Map();
const visibleOnlineUsers = new Set();
const offlineTimers = new Map();
const OFFLINE_GRACE_MS = 3000;

export const initSocket = (server) => {
  io = new SocketIOServer(server, {
    // 10MB decoded composer attachment plus base64 and JSON overhead.
    maxHttpBufferSize: COMPOSER_TRANSPORT_LIMIT,
    cors: {
      origin: function (origin, callback) {
        const allowedOrigins = getAllowedOrigins();
        const normalizedOrigin = typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
        if (!origin || allowedOrigins.includes(normalizedOrigin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
      exposedHeaders: ['Set-Cookie', 'Authorization'],
    },
  });

  io.onlineUsers = onlineUsers;
  io.visibleOnlineUsers = visibleOnlineUsers;
  io.isUserVisiblyOnline = (uid) => visibleOnlineUsers.has(String(uid));
  io.getVisibleOnlineIds = () => Array.from(visibleOnlineUsers);
  installGroupAuth(io);

  io.on('connection', (socket) => {
    protectGroupSocket(socket);
    handleGroupCalls(socket, io);

    socket.on('requestOnlineSnapshot', () => {
      socket.emit('onlineUsersSnapshot', {
        userIds: Array.from(visibleOnlineUsers),
      });
    });

    socket.on('userOnline', async (userId) => {
      if (!userId || !/^[a-f\d]{24}$/i.test(String(userId))) return;
      try {
        const uid = String(userId);
        const pendingTimer = offlineTimers.get(uid);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          offlineTimers.delete(uid);
        }

        const userSockets = onlineUsers.get(uid) || new Set();
        userSockets.add(socket.id);
        onlineUsers.set(uid, userSockets);
        socket.join(uid);

        const now = new Date();
        const userDoc = await User.findByIdAndUpdate(
          uid,
          { isOnline: true, lastActive: now, lastOnline: now },
          { new: true }
        ).select('showActivityStatus').lean();

        const isVisible = userDoc ? userDoc.showActivityStatus !== false : true;
        const wasVisible = visibleOnlineUsers.has(uid);

        if (isVisible) {
          visibleOnlineUsers.add(uid);
        } else {
          visibleOnlineUsers.delete(uid);
        }

        // Immediately sync current online snapshot to this newly registered socket
        socket.emit('onlineUsersSnapshot', {
          userIds: Array.from(visibleOnlineUsers),
        });
        deliverPendingDirectCall(socket, uid);

        if (isVisible && !wasVisible) {
          io.emit('userStatusChange', {
            userId: uid,
            status: 'online',
            lastActive: now,
            lastOnline: now,
          });
        } else if (!isVisible && wasVisible) {
          io.emit('userStatusChange', {
            userId: uid,
            status: 'offline',
            lastActive: now,
            lastOnline: now,
          });
        }
      } catch (err) {
        console.error('userOnline error:', err?.message || err);
      }
    });

    socket.on('presence:heartbeat', async (userId) => {
      if (!userId || !/^[a-f\d]{24}$/i.test(String(userId))) return;
      try {
        const uid = String(userId);
        const now = new Date();
        const userSockets = onlineUsers.get(uid) || new Set();
        userSockets.add(socket.id);
        onlineUsers.set(uid, userSockets);
        const userDoc = await User.findByIdAndUpdate(
          uid,
          { isOnline: true, lastActive: now, lastOnline: now },
          { new: true }
        ).select('showActivityStatus').lean();
        const isVisible = userDoc ? userDoc.showActivityStatus !== false : true;
        if (isVisible && !visibleOnlineUsers.has(uid)) {
          visibleOnlineUsers.add(uid);
          io.emit('userStatusChange', {
            userId: uid,
            status: 'online',
            lastActive: now,
            lastOnline: now,
          });
        } else if (!isVisible && visibleOnlineUsers.has(uid)) {
          visibleOnlineUsers.delete(uid);
          io.emit('userStatusChange', {
            userId: uid,
            status: 'offline',
            lastActive: now,
            lastOnline: now,
          });
        }
      } catch {
        // non-fatal heartbeat error
      }
    });
    // Bổ sung xử lý comment realtime
    socket.on('comment:typing', ({ itemId, itemType, user }) => {
      const roomName = `${itemType}_${itemId}`;
      socket.to(roomName).emit('comment:typing', {
        itemId,
        user: {
          id: user.id,
          username: user.username,
          profilePicture: user.profilePicture
        }
      });
    });

    socket.on('comment:stopTyping', ({ itemId, itemType, userId }) => {
      const roomName = `${itemType}_${itemId}`;
      socket.to(roomName).emit('comment:stopTyping', {
        itemId,
        userId
      });
    });

    // Xử lý reaction cho comment
    socket.on('comment:react', ({ commentId, reaction, user }) => {
      // Phát sự kiện tới tất cả client trong room của post/reel chứa comment
      socket.broadcast.emit('comment:reacted', {
        commentId,
        reaction,
        user: {
          id: user.id,
          username: user.username,
          profilePicture: user.profilePicture
        }
      });
    });

    // Xử lý xóa comment
    socket.on('comment:delete', async ({ commentId, itemId, itemType }) => {
      const roomName = `${itemType}_${itemId}`;
      io.in(roomName).emit('comment:deleted', {
        commentId,
        itemId
      });
      // Emit lại danh sách comment mới nhất
      await emitCommentsListForItem(itemId, itemType, 10);
    });

    // Xử lý edit comment
    socket.on('comment:edit', async ({ commentId, newText, itemId, itemType }) => {
      const roomName = `${itemType}_${itemId}`;
      io.in(roomName).emit('comment:edited', {
        commentId,
        newText,
        itemId
      });
      // Emit lại danh sách comment mới nhất
      await emitCommentsListForItem(itemId, itemType, 10);
    });

    // Thêm xử lý tạo comment mới
    socket.on('comment:create', async ({ authorId, itemId, itemType, text, parentId }) => {
      try {
        if (!authorId || !itemId || !text?.trim()) return;
        const normalizedType = itemType === 'reel' ? 'reel' : 'post';

        if (parentId) {
          const { createReplyForComment } = await import('../server/comment.service.js');
          await createReplyForComment(authorId, parentId, text, itemId, normalizedType);
        } else if (normalizedType === 'post') {
          await createCommentForPost(authorId, itemId, text);
        } else {
          await createCommentForReel(authorId, itemId, text);
        }
      } catch (error) {
        console.error('Lỗi tạo bình luận qua socket:', error);
        socket.emit('comments:error', { message: 'Không thể tạo bình luận' });
      }
    });

    // XỬ LÝ REALTIME LIKE COMMENT
    socket.on('comment:like', async ({ commentId, userId, itemId, itemType = 'post' }) => {
      try {
        if (!commentId || !userId) return;
        const { toggleCommentLike } = await import('../controllers/post.controller.js');
        const req = { params: { commentId }, user: { id: userId } };
        let resultData = null;
        const res = {
          status: () => res,
          json: (data) => {
            resultData = data;
          }
        };
        await toggleCommentLike(req, res);
        if (resultData && resultData.success) {
          const roomName = `${itemType === 'reel' ? 'reel' : 'post'}_${itemId}`;
          io.to(roomName).emit('comment:liked', {
            commentId,
            itemId,
            userId,
            isLiked: resultData.isLiked,
            likeCount: resultData.likeCount
          });
        }
      } catch (error) {
        console.error('Lỗi like bình luận qua socket:', error);
      }
    });

    // XỬ LÝ REALTIME LIKE BÀI VIẾT
    socket.on('post:like', async ({ postId, userId }) => {
      try {
        if (!postId || !userId) return;
        const { likePost } = await import('../controllers/post.controller.js');
        const req = { params: { postId }, user: { id: userId } };
        let isLike = false;
        let totalLikes = 0;
        let succeeded = false;
        const res = {
          status: () => res,
          json: (data) => {
            if (data && data.success) {
              succeeded = true;
              isLike = data.isLike;
              totalLikes = data.totalLikes || 0;
            }
          }
        };
        await likePost(req, res);
        if (succeeded) {
          const roomName = `post_${postId}`;
          io.to(roomName).emit('post:liked', {
            postId,
            userId,
            isLike,
            totalLikes
          });
        }
      } catch (error) {
        console.error('Lỗi like bài viết qua socket:', error);
      }
    });

    // Lấy danh sách comment qua socket (realtime)
    socket.on('comments:get', async ({ itemId, itemType, limit = 10, userId, skip = 0 }) => {
      try {
        const { getCommentsListForItem } = await import('../server/comment.service.js');
        const { comments, metrics } = await getCommentsListForItem(itemId, itemType, limit, userId, skip);
        const roomName = `${itemType}_${itemId}`;
        // Emit realtime cho tất cả client trong room (không chỉ socket.emit)
        io.in(roomName).emit('comments:updated', { comments, metrics, itemId, itemType, skip, limit });
      } catch (error) {
        socket.emit('comments:error', { message: 'Không thể lấy danh sách bình luận' });
      }
    });

    // XỬ LÝ REALTIME VIEW STORY
    socket.on('story:view', async ({ storyId, userId }) => {
      try {
        if (!storyId || !userId) return;
        // Join room story_<storyId> để nhận realtime
        const roomName = `story_${storyId}`;
        socket.join(roomName);
        // Cập nhật view
        const viewers = await viewStory(storyId, userId);
        // Emit tới tất cả client trong room story
        io.in(roomName).emit('story:viewed', {
          storyId,
          viewers
        });
      } catch (error) {
        socket.emit('story:error', { message: 'Không thể cập nhật view story' });
      }
    });

    handleMessages(socket, io, onlineUsers);
    handleCall(socket, io, onlineUsers);

    socket.on('disconnect', () => {
      for (const [userId, socketSet] of onlineUsers.entries()) {
        if (socketSet.has(socket.id)) {
          socketSet.delete(socket.id);
          if (socketSet.size === 0) {
            onlineUsers.delete(userId);
            const existingTimer = offlineTimers.get(userId);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(async () => {
              offlineTimers.delete(userId);
              if (onlineUsers.has(userId) && onlineUsers.get(userId).size > 0) return;
              const wasVisible = visibleOnlineUsers.delete(userId);
              const now = new Date();
              try {
                await User.findByIdAndUpdate(userId, {
                  isOnline: false,
                  lastActive: now,
                  lastOnline: now,
                });
              } catch (err) {
                console.error('disconnect update error:', err?.message || err);
              }
              if (wasVisible) {
                io.emit('userStatusChange', {
                  userId,
                  status: 'offline',
                  lastActive: now,
                  lastOnline: now,
                });
              }
            }, OFFLINE_GRACE_MS);
            timer.unref?.();
            offlineTimers.set(userId, timer);
          } else {
            onlineUsers.set(userId, socketSet);
          }
          break;
        }
      }
    });

    // BỔ SUNG PHẦN QUẢN LÝ ROOM CHO COMMENT REAL-TIME
    socket.on('joinPostRoom', (postId) => {
      if (postId) {
        const roomName = `post_${postId}`;
        socket.join(roomName);
      }
    });

    socket.on('leavePostRoom', (postId) => {
      if (postId) {
        const roomName = `post_${postId}`;
        socket.leave(roomName);
      }
    });

    socket.on('joinReelRoom', (reelId) => {
      if (reelId) {
        const roomName = `reel_${reelId}`;
        socket.join(roomName);
      }
    });

    socket.on('leaveReelRoom', (reelId) => {
      if (reelId) {
        const roomName = `reel_${reelId}`;
        socket.leave(roomName);
      }
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error('Socket.io chưa được khởi tạo!');
  }
  return io;
};