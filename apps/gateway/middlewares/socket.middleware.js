import { Server as SocketIOServer } from 'socket.io';
import { COMPOSER_TRANSPORT_LIMIT } from '../server/composer.service.js';
import { handleMessages } from '../server/message.service.js';
import { handleCall, deliverPendingDirectCall } from '../server/call.service.js';
import { registerSocket as registerSocialSocket } from '@imagelyfe/social';
import { getAllowedOrigins } from '@imagelyfe/common';
import { installGroupAuth, protectGroupSocket } from '../server/groupAuth.js';
import { syncOnlineState } from '@imagelyfe/user';
import { handleGroupCalls } from '../server/groupCall.service.js';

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
        const userDoc = await syncOnlineState(uid, { isOnline: true, now });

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
const userDoc = await syncOnlineState(uid, { isOnline: true, now });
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
    registerSocialSocket(socket, io);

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
                await syncOnlineState(userId, { isOnline: false, now });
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