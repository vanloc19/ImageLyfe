import express from 'express';
import {
  deleteUser,
  getUser,
  getPublicProfileSeo,
  getPublicSitemapUsers,
  getPublicProfileDirectory,
  uploadAvatar,
  deleteAvatar,
  updateBio,
  updateProfile,
  changePassword,
  toggleFollowUser,
  getFollowing,
  getFollowers,
  getUserActivity,
  reportProblem,
  syncClientContext,
  searchTagCandidates,
  searchUsers,
  setVirtualMessengerSeeder,
} from '../controllers/user.controller.js';
import { verifyToken, optionalVerifyToken } from '@imagelyfe/common';
import { upload, acceptLegacy } from '@imagelyfe/media';

export function createRouter({ ensureVirtualMessengerSeeded } = {}) {
  if (typeof ensureVirtualMessengerSeeded !== 'function') {
    throw new Error('User service requires an injected ensureVirtualMessengerSeeded function');
  }
  setVirtualMessengerSeeder(ensureVirtualMessengerSeeded);

  const router = express.Router();

  // Public read-only SEO routes
  router.get('/public/sitemap', getPublicSitemapUsers);
  router.get('/public/list', getPublicProfileDirectory);
  router.get('/public/seo/:identifier', getPublicProfileSeo);

  // Authenticated self activity, client context & problem report routes
  router.get('/activity', verifyToken, getUserActivity);
  router.post('/report-problem', verifyToken, reportProblem);
  router.post('/client-context', verifyToken, syncClientContext);
  router.get('/tag-candidates', verifyToken, searchTagCandidates);
  router.get('/search', verifyToken, searchUsers);

  router.get('/getUser/:identifier', optionalVerifyToken, getUser);
  router.delete('/deleteUser/:id', verifyToken, deleteUser);

  // Avatar & Profile settings routes
  router.post('/uploadAvatar', verifyToken, acceptLegacy, upload.single('file'), uploadAvatar);
  router.delete('/deleteAvatar', verifyToken, deleteAvatar);
  router.put('/updateBio', verifyToken, updateBio);
  router.put('/updateProfile', verifyToken, updateProfile);
  router.put('/changePassword', verifyToken, changePassword);


  // --- Routes for Follow / Unfollow / Get Lists ---
  // Route này giờ sẽ xử lý cả việc theo dõi và hủy theo dõi
  router.put('/follow/:id', verifyToken, toggleFollowUser);
  router.get('/following/:id', verifyToken, getFollowing);
  router.get('/followers/:id', verifyToken, getFollowers);

  return router;
}
