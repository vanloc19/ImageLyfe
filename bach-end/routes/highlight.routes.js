import express from 'express';
import { verifyToken, optionalVerifyToken } from '../middlewares/auth.middleware.js';
import upload from '../helper/upload.js';
import {
  getUserHighlights,
  createHighlight,
  updateHighlight,
  deleteHighlight,
} from '../controllers/highlight.controller.js';

const router = express.Router();

router.get('/user/:identifier', optionalVerifyToken, getUserHighlights);
router.post('/', verifyToken, upload.array('files', 12), createHighlight);
router.patch('/:id', verifyToken, upload.array('files', 12), updateHighlight);
router.delete('/:id', verifyToken, deleteHighlight);

export default router;
