import express from 'express';
import { verifyToken } from '../middlewares/auth.middleware.js';
import { getNotes, upsertNote, deleteNote } from '../controllers/note.controller.js';

const router = express.Router();

router.get('/', verifyToken, getNotes);
router.post('/', verifyToken, upsertNote);
router.delete('/', verifyToken, deleteNote);

export default router;
