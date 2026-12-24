import express from 'express';
import { getPostHome, suggestUsers, getStoryHome } from '../controllers/home.controller.js';
import { verifyToken } from '@imagelyfe/common';

const router = express.Router();

router.get('/getPostHome', verifyToken, getPostHome);
router.get('/suggestUsers', verifyToken, suggestUsers);
router.get('/getStoryHome', verifyToken, getStoryHome);

export default router;