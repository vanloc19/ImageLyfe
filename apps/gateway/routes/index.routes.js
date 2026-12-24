import express from 'express';
import postRoutes from './post.routes.js';
import homeRoutes from './home.routes.js';
import messengerRoutes from './messenger.routes.js';
import storyRoutes from './story.routes.js';
import highlightRoutes from './highlight.routes.js';
import iceTokenRoute from './ice-token.routes.js';
import adminRoute from './admin.routes.js';
import { createRouter as createAuthRouter } from '@imagelyfe/auth';
import { createRouter as createUserRouter } from '@imagelyfe/user';
import { createRouter as createNotificationRouter } from '@imagelyfe/notification';
import { router as mediaRoutes } from '@imagelyfe/media';
import { ensureVirtualMessengerSeeded } from '../helper/virtualMessengerSeed.js';

export function createRoutes({ io }) {
  const router = express.Router();

  router.use('/api/auth', createAuthRouter({ io }));
  router.use('/api/user', createUserRouter({ ensureVirtualMessengerSeeded }));
  router.use('/api/posts', postRoutes);
  router.use('/api/home', homeRoutes);
  router.use('/api/messenger', messengerRoutes);
  router.use('/api/story', storyRoutes);
  router.use('/api/highlights', highlightRoutes);
  router.use('/api/ice-token', iceTokenRoute);
  router.use('/api/notification', createNotificationRouter({ io }));
  router.use('/api/admin', adminRoute);
  router.use('/api/media', mediaRoutes);

  return router;
}
