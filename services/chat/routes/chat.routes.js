import express from 'express';
import messengerRoutes from './messenger.routes.js';
import iceTokenRoute from './ice-token.routes.js';
import { setChatIO } from '../sockets/chatIO.js';

export function createRouter({ io } = {}) {
  if (!io) {
    throw new Error('Chat service requires an injected io instance');
  }
  setChatIO(io);

  const router = express.Router();
  router.use('/messenger', messengerRoutes);
  router.use('/ice-token', iceTokenRoute);
  return router;
}
