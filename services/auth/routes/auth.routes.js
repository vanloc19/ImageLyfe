import express from 'express';
import {
  login,
  logout,
  checkAuth,
  refreshSession,
  exchangeOAuthCode,
  register,
  googleAuth,
  googleAuthStart,
  googleAuthCallback,
  getSavedAccounts,
  addAccountSession,
  switchAccount,
  removeSavedAccount,
  requestPasswordReset,
  resetPasswordWithCode,
} from '../controllers/auth.controller.js';
import { setAuthIO } from '../controllers/auth.controller.js';
import { verifyToken, createRateLimiter } from '@imagelyfe/common';

export function createRouter({ io } = {}) {
  if (!io) {
    throw new Error('Auth service requires an injected io instance');
  }
  setAuthIO(io);

  const router = express.Router();

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Bạn đã thử đăng nhập quá nhiều lần, vui lòng đợi ít phút',
});

const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Quá nhiều yêu cầu đăng ký, vui lòng thử lại sau ít phút',
});

const refreshLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 90,
});

router.post('/login', loginLimiter, login);
router.post('/register', registerLimiter, register);
router.post('/refresh', refreshLimiter, refreshSession);
router.post('/oauth/exchange', refreshLimiter, exchangeOAuthCode);
router.post('/logout', logout);
router.get('/check', verifyToken, checkAuth);
router.get('/accounts', verifyToken, getSavedAccounts);
router.post('/add-account', loginLimiter, addAccountSession);
router.post('/switch-account', refreshLimiter, switchAccount);
router.post('/remove-account', verifyToken, removeSavedAccount);
router.post('/google', loginLimiter, googleAuth);
router.get('/google/start', googleAuthStart);
router.get('/google/callback', googleAuthCallback);
router.post('/forgot-password', loginLimiter, requestPasswordReset);
router.post('/reset-password', loginLimiter, resetPasswordWithCode);

  return router;
}