import express from 'express';
import messengerRoutes from './messenger.routes.js';
import iceTokenRoute from './ice-token.routes.js';
import { createRouter as createAuthRouter } from '@imagelyfe/auth';
import { createRouter as createSocialRouter } from '@imagelyfe/social';
import { createRouter as createUserRouter } from '@imagelyfe/user';
import { createRouter as createNotificationRouter } from '@imagelyfe/notification';
import { router as mediaRoutes } from '@imagelyfe/media';
import { ensureVirtualMessengerSeeded } from '../helper/virtualMessengerSeed.js';

export function createRoutes({ io }) {
  const router = express.Router();

  router.use('/api/auth', createAuthRouter({ io }));
  router.use('/api/user', createUserRouter({ ensureVirtualMessengerSeeded }));
  router.use('/api', createSocialRouter({ io, ensureVirtualMessengerSeeded }));
  router.use('/api/messenger', messengerRoutes);
  router.use('/api/ice-token', iceTokenRoute);
  router.use('/api/notification', createNotificationRouter({ io }));
  router.use('/api/media', mediaRoutes);

  return router;
}
