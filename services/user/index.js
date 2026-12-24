export { createRouter } from './user.routes.js';
export { searchUsers, setVirtualMessengerSeeder } from './user.controller.js';
export {
  seedVirtualUsers,
  collectVirtualCreators,
  ensureVirtualUserDoc,
  resolveVirtualMessageReceiverId,
} from './virtualMessengerSeed.js';
export { recordUserClientContext } from './clientContext.js';
export { awardEngagementPoints, ensureEngagementScoresSynced } from './userRanking.js';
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
} from './user.service.js';

// User service has no inbound socket events; exported for the uniform service contract.
export function registerSocket() {}
