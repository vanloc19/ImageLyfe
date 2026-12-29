import express from 'express';
import { verifyToken, optionalVerifyToken } from '@imagelyfe/common';
import { upload, acceptLegacy } from '@imagelyfe/media';
import {
  getUserHighlights,
  createHighlight,
  updateHighlight,
  deleteHighlight,
} from '../controllers/highlight.controller.js';

const router = express.Router();

router.get('/user/:identifier', optionalVerifyToken, getUserHighlights);
router.post('/', verifyToken, acceptLegacy, upload.array('files', 12), createHighlight);
router.patch('/:id', verifyToken, acceptLegacy, upload.array('files', 12), updateHighlight);
router.delete('/:id', verifyToken, deleteHighlight);

export default router;
