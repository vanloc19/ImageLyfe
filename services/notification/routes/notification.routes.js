import express from 'express';
import { getNotifications, markAsRead } from '../controllers/notification.controller.js';
import { verifyToken } from '@imagelyfe/common';
import { setNotificationIO } from '../services/notification.service.js';

export function createRouter({ io } = {}) {
  if (!io) {
    throw new Error('Notification service requires an injected io instance');
  }
  setNotificationIO(io);

  const router = express.Router();

  // Lấy danh sách thông báo
  router.get('/', verifyToken, getNotifications);

  // Đánh dấu đã đọc
  router.post('/mark-as-read', verifyToken, markAsRead);

  return router;
}
