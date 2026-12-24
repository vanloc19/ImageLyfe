import express from 'express';
import { getArchivedStories, getStoriesByUser, createStory, getMusicStory, markStoryViewed } from '../controllers/story.controller.js';
import { verifyToken, optionalVerifyToken } from '../middlewares/auth.middleware.js';
import upload from '../helper/upload.js';

const router = express.Router();

router.get('/archived-stories', verifyToken, getArchivedStories);
router.get('/getStoryId/:userId', optionalVerifyToken, getStoriesByUser);
router.post('/view/:storyId', verifyToken, markStoryViewed);
router.get('/music', getMusicStory);

// Cập nhật route createStory để hỗ trợ upload nhiều file
router.post('/createStory',
  verifyToken,
  upload.fields([
    { name: 'media', maxCount: 1 },    // File media chính (ảnh hoặc video)
    { name: 'audio', maxCount: 1 }     // File audio tùy chọn
  ]),
  createStory
);

export default router;