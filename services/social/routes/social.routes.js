import express from 'express';
import postRoutes from './post.routes.js';
import homeRoutes from './home.routes.js';
import storyRoutes from './story.routes.js';
import highlightRoutes from './highlight.routes.js';
import adminRoute from './admin.routes.js';
import { setSocialIO } from '../sockets/socialIO.js';
import { setVirtualMessengerSeeder } from '../controllers/home.controller.js';

export function createRouter({ io, ensureVirtualMessengerSeeded } = {}) {
  if (!io) {
    throw new Error('Social service requires an injected io instance');
  }
  if (typeof ensureVirtualMessengerSeeded !== 'function') {
    throw new Error('Social service requires an injected ensureVirtualMessengerSeeded function');
  }
  setSocialIO(io);
  setVirtualMessengerSeeder(ensureVirtualMessengerSeeded);

  const router = express.Router();
  router.use('/posts', postRoutes);
  router.use('/home', homeRoutes);
  router.use('/story', storyRoutes);
  router.use('/highlights', highlightRoutes);
  router.use('/admin', adminRoute);
  return router;
}
