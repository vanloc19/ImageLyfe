export { createRouter } from './routes/user.routes.js';
export { getUser, getPublicProfileSeo, getPublicProfileDirectory, getFollowing, searchUsers, setVirtualMessengerSeeder, getPublicSitemapUsers } from './controllers/user.controller.js';
export {
  seedVirtualUsers,
  collectVirtualCreators,
  ensureVirtualUserDoc,
  resolveVirtualMessageReceiverId,
} from './services/virtualMessengerSeed.js';
export { recordUserClientContext } from './services/clientContext.js';
export { awardEngagementPoints, ensureEngagementScoresSynced } from './services/userRanking.js';
export {
  syncOnlineState,
  touchLastActive,
  setUserLastActive,
  createLocalUser,
  findOrCreateGoogleUser,
  setUserPasswordResetCode,
  resetUserPassword,
  attachPostToUser,
  detachPostFromUser,
  setUserLastOnline,
  toggleUserSavedPost,
} from './services/user.service.js';

// User service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}
