import { Notification } from '@imagelyfe/db';
import { invalidateNotificationCaches } from '@imagelyfe/common';

let socketIO = null;

export function setNotificationIO(io) {
  socketIO = io;
}

function getNotificationIO() {
  if (!socketIO) {
    throw new Error('Socket.io chưa được khởi tạo!');
  }
  return socketIO;
}

async function emitPopulatedNotification(notification, user) {
  const io = getNotificationIO();
  if (!io || !notification) return;
  await notification.populate([
    { path: 'fromUser', select: 'username fullName profilePicture checkMark' },
    { path: 'post', select: '_id fileUrl type media caption' },
    { path: 'comment', select: '_id text parentId' },
  ]);
  io.to(user.toString()).emit('notification:new', { notification });
}

// Tạo thông báo (like, comment, reply)
export async function createNotification({ user, type, fromUser, post = null, comment = null, parentComment = null }) {
  if (user.toString() === fromUser.toString()) return; // Không gửi thông báo cho chính mình
  // Like: chỉ tạo nếu chưa có
  if (type === 'like') {
    const existed = await Notification.findOne({ user, type, fromUser, post });
    if (existed) return;
  }
  // Comment: chỉ tạo nếu chưa có comment notification cùng post, comment, fromUser
  if (type === 'comment') {
    // Nếu là reply thì type = 'reply', nếu là comment gốc thì type = 'comment'
    const notificationType = parentComment ? 'reply' : 'comment';
    const existed = await Notification.findOne({ user, type: notificationType, fromUser, post, comment });
    if (existed) return;
    const notification = await Notification.create({ user, type: notificationType, fromUser, post, comment });
    invalidateNotificationCaches(user);
    await emitPopulatedNotification(notification, user);
    return;
  }
  // Reply: type = 'reply' (nếu muốn tách riêng)
  if (type === 'reply') {
    const existed = await Notification.findOne({ user, type: 'reply', fromUser, post, comment });
    if (existed) return;
    const notification = await Notification.create({ user, type: 'reply', fromUser, post, comment });
    invalidateNotificationCaches(user);
    await emitPopulatedNotification(notification, user);
    return;
  }
  // Các loại khác (follow...)
  const notification = await Notification.create({ user, type, fromUser, post, comment });
  invalidateNotificationCaches(user);
  await emitPopulatedNotification(notification, user);
}

// Xóa notification like khi unlike
export async function removeLikeNotification({ user, fromUser, post }) {
  await Notification.deleteOne({ user, type: 'like', fromUser, post });
  invalidateNotificationCaches(user);
}

// Đổi export sang CommonJS cho notification service
export default {
  createNotification,
  removeLikeNotification
};
