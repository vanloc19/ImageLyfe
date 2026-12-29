import { getInbox } from '../controllers/inbox.controller.js';
import express from 'express';
import {
  sendMessage,
  getMessages,
  getUserMessages,
  getUnreadCount,
  checkUserStatus,
  getRecentChats,
  markMessagesAsRead,
  getMessagesWithPagination,
  deleteMessagesBetweenUsers,
  searchMessenger,
  getChatPreferences,
  updateChatPreferences,
  reportChatUser,
  clearDirectConversation,
  recallDirectMessage,
  deleteDirectMessageForMe,
} from '../controllers/messenger.controller.js';
import { verifyToken } from '@imagelyfe/common';
import { upload, acceptLegacy } from '@imagelyfe/media';
import groupRoutes from './group.routes.js';
import noteRoutes from './note.routes.js';

const router = express.Router();
router.use('/groups', groupRoutes);
router.use('/notes', noteRoutes);

// Tìm kiếm hội thoại nhóm và tài khoản người dùng
router.get('/search', verifyToken, searchMessenger);

// Tùy chọn chi tiết cuộc trò chuyện 1-1 (tắt thông báo, biệt danh, chặn, báo cáo, xóa đoạn chat)
router.get('/preferences/:targetUserId', verifyToken, getChatPreferences);
router.patch('/preferences/:targetUserId', verifyToken, updateChatPreferences);
router.post('/report/:targetUserId', verifyToken, reportChatUser);
router.delete('/conversations/:targetUserId', verifyToken, clearDirectConversation);

// Thu hồi & xóa tin nhắn 1-1
router.post('/messages/:messageId/recall', verifyToken, recallDirectMessage);
router.delete('/messages/:messageId/me', verifyToken, deleteDirectMessageForMe);

// Gửi tin nhắn (hỗ trợ gửi media)
router.post('/sendMessage', verifyToken, acceptLegacy, upload.single('file'), sendMessage);

// Lấy tin nhắn giữa 2 người dùng
router.get('/messages/:userId', verifyToken, getMessages);
router.get('/getMessagesWithPagination/:userId', verifyToken, getMessagesWithPagination);

// Lấy danh sách người dùng để nhắn tin
router.get('/users', verifyToken, getUserMessages);

// Lấy số lượng tin nhắn chưa đọc
router.get('/unread-count/:senderId', verifyToken, getUnreadCount);

// trạng thái online/ offline
router.get('/status/:identifier', checkUserStatus);

router.get('/inbox', verifyToken, getInbox);
router.get('/recent-chats', verifyToken, getRecentChats);

router.post('/mark-as-read', verifyToken, markMessagesAsRead);

// Xóa toàn bộ tin nhắn giữa 2 user (bao gồm cả media)
router.delete('/messages/:userId', verifyToken, deleteMessagesBetweenUsers);

export default router;