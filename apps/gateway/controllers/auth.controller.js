import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';
import RefreshToken from '../models/refreshToken.model.js';
import { OAuth2Client } from 'google-auth-library';
import { getIO } from '../middlewares/socket.middleware.js';
import { getAllowedOrigins } from '../middlewares/cors.middleware.js';
import { getBuffedFollowersForUsername } from '../helper/realisticEngagement.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_MS,
  consumeOneTimeOAuthCode,
  createOneTimeOAuthCode,
  generateOpaqueToken,
  hashToken,
  signAccessToken,
} from '../utils/cryptoToken.js';
import { recordUserClientContext } from '../utils/clientContext.js';

const REFRESH_COOKIE_NAME = 'ig_rt';
const REFRESH_VAULT_COOKIE_NAME = 'ig_rt_vault';
const SESSION_HINT_COOKIE_NAME = 'ig_session_hint';
const MAX_VAULT_ACCOUNTS = 2;

const readRefreshVault = (req) => {
  try {
    const raw = req?.cookies?.[REFRESH_VAULT_COOKIE_NAME];
    if (!raw || typeof raw !== 'string') return [];
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const clean = [];
    for (const entry of parsed) {
      const u = typeof entry?.u === 'string' ? entry.u.trim() : '';
      const t = typeof entry?.t === 'string' ? entry.t.trim() : '';
      if (!u || !t || seen.has(u)) continue;
      seen.add(u);
      clean.push({ u, t });
      if (clean.length >= MAX_VAULT_ACCOUNTS) break;
    }
    return clean;
  } catch {
    return [];
  }
};

const writeRefreshVault = (res, req, entries) => {
  if (!entries || entries.length === 0) {
    res.clearCookie(REFRESH_VAULT_COOKIE_NAME, getRefreshCookieOptions(false, req));
    return;
  }
  const encoded = Buffer.from(
    JSON.stringify(entries.slice(0, MAX_VAULT_ACCOUNTS)),
    'utf8'
  ).toString('base64url');
  res.cookie(REFRESH_VAULT_COOKIE_NAME, encoded, getRefreshCookieOptions(true, req));
};

const upsertRefreshVault = async (req, res, userId, rawRefreshToken) => {
  const uid = String(userId);
  const existing = readRefreshVault(req).filter((entry) => entry.u !== uid);

  // Preserve the outgoing active ig_rt cookie in the vault whenever it belongs to
  // another valid account (covers legacy sessions without ig_rt_vault and ensures
  // the most recently rotated token of the previous account is never overwritten).
  const prevActiveRt = req.cookies?.[REFRESH_COOKIE_NAME];
  let preserved = existing;
  if (
    prevActiveRt &&
    typeof prevActiveRt === 'string' &&
    prevActiveRt !== rawRefreshToken
  ) {
    try {
      const prevStored = await RefreshToken.findOne({
        tokenHash: hashToken(prevActiveRt),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
        .select('user')
        .lean();
      if (prevStored) {
        const prevUid = String(prevStored.user);
        if (prevUid !== uid) {
          preserved = [
            { u: prevUid, t: prevActiveRt },
            ...existing.filter((entry) => entry.u !== prevUid),
          ];
        }
      }
    } catch {
      // Keep existing vault entries on lookup failure
    }
  }

  const next = [{ u: uid, t: rawRefreshToken }, ...preserved].slice(
    0,
    MAX_VAULT_ACCOUNTS
  );
  writeRefreshVault(res, req, next);
  return next;
};

const getValidVaultUserIds = async (req) => {
  const candidates = [];
  const activeRt = req.cookies?.[REFRESH_COOKIE_NAME];
  if (activeRt && typeof activeRt === 'string') {
    candidates.push(activeRt);
  }
  for (const entry of readRefreshVault(req)) {
    if (entry.t && !candidates.includes(entry.t)) {
      candidates.push(entry.t);
    }
  }
  if (candidates.length === 0) return [];
  const hashes = candidates.map((t) => hashToken(t));
  const stored = await RefreshToken.find({
    tokenHash: { $in: hashes },
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .select('user')
    .lean();
  return Array.from(new Set(stored.map((row) => String(row.user))));
};

const isSecureRequest = (req) => {
  if (!req) return process.env.NODE_ENV === 'production';
  const forwarded = req.headers?.['x-forwarded-proto'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().toLowerCase() === 'https';
  }
  if (req.secure || req.protocol === 'https') return true;
  const host = String(req.get?.('host') || '').toLowerCase();
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
    return false;
  }
  return process.env.NODE_ENV === 'production';
};

const getRefreshCookieOptions = (withMaxAge = true, req = null) => {
  const secure = isSecureRequest(req);
  return {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    ...(withMaxAge ? { maxAge: REFRESH_TOKEN_TTL_MS } : {}),
    path: '/',
  };
};

const getSessionHintCookieOptions = (withMaxAge = true, req = null) => {
  const secure = isSecureRequest(req);
  return {
    httpOnly: false,
    secure,
    sameSite: 'Lax',
    ...(withMaxAge ? { maxAge: REFRESH_TOKEN_TTL_MS } : {}),
    path: '/',
  };
};

const clearAllSessionCookies = (res, req = null) => {
  const secure = isSecureRequest(req);
  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false, req));
  res.clearCookie(SESSION_HINT_COOKIE_NAME, getSessionHintCookieOptions(false, req));
  res.clearCookie('token', {
    httpOnly: true,
    secure,
    sameSite: secure ? 'None' : 'Lax',
    path: '/',
  });
};

const sanitizeAuthUser = (user) => {
  const realFollowers = Array.isArray(user.followers) ? user.followers : [];
  const realFollowing = Array.isArray(user.following) ? user.following : [];
  const buffedFollowers = getBuffedFollowersForUsername(user.username);
  return {
    _id: user._id,
    id: String(user._id),
    username: user.username,
    fullName: user.fullName || '',
    email: user.email || '',
    phoneNumber: user.phoneNumber || '',
    profilePicture: user.profilePicture || '',
    bio: user.bio || '',
    website: user.website || '',
    gender: user.gender || '',
    followers: realFollowers,
    following: realFollowing,
    followersCount: realFollowers.length + buffedFollowers,
    followingCount: realFollowing.length,
    posts: user.posts || [],
    savedPosts: Array.isArray(user.savedPosts) ? user.savedPosts : [],
    checkMark: Boolean(user.checkMark),
    isPrivate: Boolean(user.isPrivate),
    showThreadsBadge: Boolean(user.showThreadsBadge),
    showActivityStatus: user.showActivityStatus !== false,
    notificationPreferences: user.notificationPreferences,
    language: user.language || 'vi',
    authType: user.authType || 'local',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastActive: user.lastActive,
  };
};

async function issueAuthSession(req, res, user, existingFamilyId = null) {
  const accessToken = signAccessToken(user._id);
  const rawRefreshToken = generateOpaqueToken(48);
  const tokenHash = hashToken(rawRefreshToken);
  const familyId = existingFamilyId || generateOpaqueToken(18);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await RefreshToken.create({
    user: user._id,
    tokenHash,
    familyId,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 160),
    ipAddress: String(req.ip || req.socket?.remoteAddress || '').slice(0, 64),
    expiresAt,
  });

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  const secure = isSecureRequest(req);
  res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions(true, req));
  res.cookie(SESSION_HINT_COOKIE_NAME, '1', getSessionHintCookieOptions(true, req));
  await upsertRefreshVault(req, res, user._id, rawRefreshToken);
  // Remove legacy 30-day token cookie once upgraded to rotated refresh cookie
  res.clearCookie('token', {
    httpOnly: true,
    secure,
    sameSite: secure ? 'None' : 'Lax',
    path: '/',
  });

  // Record real client IP geolocation & device info asynchronously
  void recordUserClientContext(user._id, req, { force: true });

  return {
    accessToken,
    tokenHash,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: sanitizeAuthUser(user),
  };
}

export const login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp đầy đủ thông tin',
      });
    }

    const user = await User.findOne({
      $or: [
        { username: identifier },
        { email: identifier },
        { phoneNumber: identifier },
      ],
    });

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu không chính xác',
      });
    }

    user.lastActive = new Date();
    await user.save();

    const io = getIO();
    if (io && io.onlineUsers) {
      const userSockets = io.onlineUsers.get(user._id.toString()) || new Set();
      io.onlineUsers.set(user._id.toString(), userSockets);

      io.emit('userStatusChange', {
        userId: user._id.toString(),
        status: 'online',
      });
    }

    const session = await issueAuthSession(req, res, user);

    return res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công',
      accessToken: session.accessToken,
      token: session.accessToken,
      expiresIn: session.expiresIn,
      cookieSet: true,
      user: session.user,
    });
  } catch (error) {
    console.error('Lỗi đăng nhập:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi server',
    });
  }
};

export const register = async (req, res) => {
  try {
    const { username, fullName, email, phoneNumber, password } = req.body;

    if (!username || !fullName || !password || (!email && !phoneNumber)) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng điền đầy đủ thông tin bắt buộc',
      });
    }

    const existingUsername = await User.findOne({ username });
    if (existingUsername) {
      return res.status(400).json({
        success: false,
        message: 'Tên người dùng này đã được sử dụng',
      });
    }

    if (email) {
      const existingEmail = await User.findOne({ email });
      if (existingEmail) {
        return res.status(400).json({
          success: false,
          message: 'Email này đã được sử dụng',
        });
      }
    }

    if (phoneNumber) {
      const existingPhone = await User.findOne({ phoneNumber });
      if (existingPhone) {
        return res.status(400).json({
          success: false,
          message: 'Số điện thoại này đã được sử dụng',
        });
      }
    }

    const newUser = new User({
      username,
      fullName,
      email,
      phoneNumber,
      password,
      authType: 'local',
    });

    await newUser.save();

    const session = await issueAuthSession(req, res, newUser);

    return res.status(201).json({
      success: true,
      message: 'Đăng ký thành công',
      accessToken: session.accessToken,
      token: session.accessToken,
      expiresIn: session.expiresIn,
      cookieSet: true,
      user: session.user,
    });
  } catch (error) {
    console.error('Lỗi đăng ký:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ',
    });
  }
};

const REFRESH_ROTATION_GRACE_MS = 15_000;
const REFRESH_INFLIGHT_GRACE_MS = 3_000;

// Rotate HttpOnly refresh token -> mint fresh 1h access token + new 90d refresh token (race-safe reuse detection)
export const refreshSession = async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    const rawRt = req.cookies?.[REFRESH_COOKIE_NAME];

    // Seamless one-time migration from legacy `token` cookie if user was logged in before upgrade
    if (!rawRt && req.cookies?.token) {
      try {
        const decoded = jwt.verify(req.cookies.token, process.env.JWT_SECRET);
        const legacyUser = await User.findById(decoded.id).select('-password');
        if (legacyUser) {
          const session = await issueAuthSession(req, res, legacyUser);
          return res.status(200).json({
            success: true,
            accessToken: session.accessToken,
            token: session.accessToken,
            expiresIn: session.expiresIn,
            cookieSet: true,
            user: session.user,
          });
        }
      } catch {
        // Legacy cookie invalid; fall through to 401
      }
    }

    if (!rawRt) {
      clearAllSessionCookies(res, req);
      return res.status(401).json({
        success: false,
        code: 'NO_REFRESH_TOKEN',
        message: 'Phiên đăng nhập đã hết hạn',
      });
    }

    const now = new Date();
    const presentedHash = hashToken(rawRt);

    // Atomically claim the active token so concurrent tabs cannot both rotate the same RT
    const claimedToken = await RefreshToken.findOneAndUpdate(
      { tokenHash: presentedHash, revokedAt: null, expiresAt: { $gt: now } },
      { $set: { revokedAt: now } },
      { new: false }
    );

    if (!claimedToken) {
      const existingToken = await RefreshToken.findOne({ tokenHash: presentedHash });

      if (!existingToken) {
        clearAllSessionCookies(res, req);
        return res.status(401).json({
          success: false,
          code: 'INVALID_REFRESH_TOKEN',
          message: 'Phiên đăng nhập không hợp lệ',
        });
      }

      if (existingToken.revokedAt) {
        const revokedAgeMs = now.getTime() - new Date(existingToken.revokedAt).getTime();
        if (revokedAgeMs >= 0 && revokedAgeMs <= REFRESH_ROTATION_GRACE_MS) {
          const hasActiveReplacement = existingToken.replacedByHash
            ? await RefreshToken.exists({
                tokenHash: existingToken.replacedByHash,
                revokedAt: null,
                expiresAt: { $gt: now },
              })
            : revokedAgeMs <= REFRESH_INFLIGHT_GRACE_MS;

          if (hasActiveReplacement) {
            return res.status(409).json({
              success: false,
              code: 'REFRESH_RACE_RETRY',
              message: 'Phiên đăng nhập đang được làm mới, vui lòng thử lại',
            });
          }
        }

        // True reuse outside grace window or with revoked replacement: revoke entire token family
        await RefreshToken.updateMany(
          { familyId: existingToken.familyId, revokedAt: null },
          { $set: { revokedAt: now } }
        );
        clearAllSessionCookies(res, req);
        return res.status(401).json({
          success: false,
          code: 'SESSION_REVOKED',
          message: 'Phát hiện phiên đăng nhập bất thường, vui lòng đăng nhập lại',
        });
      }

      existingToken.revokedAt = now;
      await existingToken.save();
      clearAllSessionCookies(res, req);
      return res.status(401).json({
        success: false,
        code: 'REFRESH_EXPIRED',
        message: 'Phiên đăng nhập đã hết hạn',
      });
    }

    const user = await User.findById(claimedToken.user).select('-password');
    if (!user) {
      clearAllSessionCookies(res, req);
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Không tìm thấy tài khoản',
      });
    }

    // Rotate refresh token inside the same family
    const nextSession = await issueAuthSession(
      req,
      res,
      user,
      claimedToken.familyId
    );
    await RefreshToken.updateOne(
      { _id: claimedToken._id },
      { $set: { replacedByHash: nextSession.tokenHash } }
    );

    return res.status(200).json({
      success: true,
      accessToken: nextSession.accessToken,
      token: nextSession.accessToken,
      expiresIn: nextSession.expiresIn,
      cookieSet: true,
      user: nextSession.user,
    });
  } catch (error) {
    console.error('Lỗi làm mới phiên đăng nhập:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ',
    });
  }
};

// Exchange short-lived single-use OAuth code for first-party HttpOnly refresh cookie + RAM access token
export const exchangeOAuthCode = async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const userId = consumeOneTimeOAuthCode(code);
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Mã xác thực OAuth không hợp lệ hoặc đã hết hạn',
      });
    }

    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Không tìm thấy tài khoản',
      });
    }

    const session = await issueAuthSession(req, res, user);
    return res.status(200).json({
      success: true,
      message: 'Đăng nhập Google thành công',
      accessToken: session.accessToken,
      token: session.accessToken,
      expiresIn: session.expiresIn,
      cookieSet: true,
      user: session.user,
    });
  } catch (error) {
    console.error('Lỗi đổi mã OAuth:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ',
    });
  }
};

export const logout = async (req, res) => {
  try {
    let userId = req.user?.id || null;

    // Revoke refresh token family even if access token is already expired
    const rawRt = req.cookies?.[REFRESH_COOKIE_NAME];
    if (rawRt) {
      const tokenHash = hashToken(rawRt);
      const stored = await RefreshToken.findOne({ tokenHash });
      if (stored) {
        if (!userId) userId = stored.user?.toString() || null;
        await RefreshToken.updateMany(
          { familyId: stored.familyId, revokedAt: null },
          { $set: { revokedAt: new Date() } }
        );
      }
    }

    if (userId) {
      await User.findByIdAndUpdate(userId, {
        lastActive: new Date(),
      });

      const io = getIO();
      if (io && io.onlineUsers) {
        io.onlineUsers.delete(userId.toString());

        io.emit('userStatusChange', {
          userId: userId.toString(),
          status: 'offline',
        });
      }
    }

    clearAllSessionCookies(res, req);
    if (userId) {
      const remainingVault = readRefreshVault(req).filter(
        (entry) => entry.u !== String(userId)
      );
      writeRefreshVault(res, req, remainingVault);
    }

    return res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch {
    clearAllSessionCookies(res);
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

export const checkAuth = async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Không tìm thấy tài khoản',
      });
    }

    // Throttled non-blocking IP geolocation & device capture on active sessions
    void recordUserClientContext(user._id, req);

    return res.status(200).json({
      success: true,
      user: sanitizeAuthUser(user),
      cookieSet: true,
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: 'Server error',
    });
  }
};

const client = new OAuth2Client(process.env.GOOGLE_APP_ID);

const getGoogleRedirectUri = (req) => {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return configured;

  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string' && forwardedProto.trim()
      ? forwardedProto.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.get('host');
  return `${proto}://${host}/api/auth/google/callback`;
};

const getSafeFrontendUrl = (candidate) => {
  const allowed = getAllowedOrigins();
  const envFallback = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  const fallback = envFallback || allowed[0] || '';
  if (!candidate || typeof candidate !== 'string') return fallback;
  const normalized = candidate.trim().replace(/\/+$/, '');
  if (allowed.includes(normalized)) return normalized;
  if (process.env.NODE_ENV !== 'production' && /^https?:\/\/[^/\s]+$/i.test(normalized)) {
    return normalized;
  }
  return fallback;
};

const findOrCreateGoogleUser = async ({ googleId, email, name, picture }) => {
  let user = await User.findOne({ $or: [{ googleId }, { email }] });

  if (!user) {
    const usernameBase = email.split('@')[0].replace(/[^a-zA-Z0-9._]/g, '') || 'user';
    let username = usernameBase;
    let counter = 1;

    let existingUsername = await User.findOne({ username });
    while (existingUsername) {
      username = `${usernameBase}${counter}`;
      counter++;
      existingUsername = await User.findOne({ username });
    }

    const password =
      crypto.randomBytes(12).toString('hex') + crypto.randomBytes(8).toString('hex');

    user = new User({
      googleId,
      username,
      fullName: name || username,
      email,
      password,
      profilePicture: picture || undefined,
      authType: 'google',
      lastActive: new Date(),
    });

    await user.save();
  } else {
    let changed = false;
    if (!user.googleId) {
      user.googleId = googleId;
      user.authType = 'google';
      changed = true;
    }
    if (
      picture &&
      (!user.profilePicture ||
        user.profilePicture ===
          'https://thumbs.dreamstime.com/b/default-avatar-profile-icon-vector-social-media-user-portrait-176256935.jpg')
    ) {
      user.profilePicture = picture;
      changed = true;
    }
    user.lastActive = new Date();
    if (changed) {
      await user.save();
    } else {
      await User.findByIdAndUpdate(user._id, { lastActive: user.lastActive });
    }
  }

  return user;
};

// Full-page Google OAuth 2.0 Redirect start
export const googleAuthStart = async (req, res) => {
  try {
    const clientId = process.env.GOOGLE_APP_ID;
    const clientSecret = process.env.GOOGLE_APP_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(500).json({
        success: false,
        message: 'Chưa cấu hình GOOGLE_APP_ID hoặc GOOGLE_APP_SECRET trên server',
      });
    }

    const redirectUri = getGoogleRedirectUri(req);
    const frontendOrigin = getSafeFrontendUrl(req.query.frontendOrigin);
    const mode = req.query.mode === 'add_account' ? 'add_account' : 'login';

    if (mode === 'add_account') {
      const existingIds = await getValidVaultUserIds(req);
      if (existingIds.length >= MAX_VAULT_ACCOUNTS) {
        return res.redirect(`${frontendOrigin}/?oauthError=max_accounts`);
      }
    }
    const nonce = crypto.randomBytes(24).toString('hex');
    const statePayload = Buffer.from(
      JSON.stringify({ nonce, origin: frontendOrigin, mode })
    ).toString('base64url');

    const secure = isSecureRequest(req);
    res.cookie('oauth_google_state', nonce, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
    });

    const oauthClient = new OAuth2Client(clientId, clientSecret, redirectUri);
    const authUrl = oauthClient.generateAuthUrl({
      access_type: 'online',
      prompt: 'select_account',
      scope: ['openid', 'email', 'profile'],
      state: statePayload,
    });

    return res.redirect(authUrl);
  } catch (error) {
    console.error('Lỗi khởi tạo Google OAuth redirect:', error);
    const fallbackUrl = getSafeFrontendUrl(req.query.frontendOrigin);
    return res.redirect(`${fallbackUrl}/accounts/login?oauthError=init_failed`);
  }
};

// Full-page Google OAuth 2.0 Callback
export const googleAuthCallback = async (req, res) => {
  let frontendUrl = getSafeFrontendUrl();

  try {
    const { code, state, error: oauthError } = req.query;

    let parsedState = null;
    if (typeof state === 'string' && state) {
      try {
        parsedState = JSON.parse(Buffer.from(state, 'base64url').toString('utf8'));
        if (parsedState?.origin) {
          frontendUrl = getSafeFrontendUrl(parsedState.origin);
        }
      } catch {
        parsedState = null;
      }
    }

    const storedNonce = req.cookies?.oauth_google_state;
    res.clearCookie('oauth_google_state', { path: '/' });
    const isAddAccountMode = parsedState?.mode === 'add_account';
    const errorRedirectBase = isAddAccountMode
      ? `${frontendUrl}/`
      : `${frontendUrl}/accounts/login`;

    if (oauthError) {
      return res.redirect(
        `${errorRedirectBase}?oauthError=${encodeURIComponent(String(oauthError))}`
      );
    }

    if (!code || !parsedState?.nonce || !storedNonce || parsedState.nonce !== storedNonce) {
      return res.redirect(`${errorRedirectBase}?oauthError=invalid_state`);
    }

    const clientId = process.env.GOOGLE_APP_ID;
    const clientSecret = process.env.GOOGLE_APP_SECRET;
    const redirectUri = getGoogleRedirectUri(req);
    const oauthClient = new OAuth2Client(clientId, clientSecret, redirectUri);

    const { tokens } = await oauthClient.getToken(String(code));
    if (!tokens?.id_token) {
      return res.redirect(`${errorRedirectBase}?oauthError=missing_token`);
    }

    const ticket = await oauthClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: clientId,
    });

    const { email_verified, name, email, picture, sub: googleId } = ticket.getPayload();
    if (!email_verified || !email) {
      return res.redirect(`${errorRedirectBase}?oauthError=email_unverified`);
    }

    const user = await findOrCreateGoogleUser({ googleId, email, name, picture });

    // Issue short-lived single-use OAuth exchange code (never put JWT in browser URL/history!)
    const oauthCode = createOneTimeOAuthCode(user._id);
    const redirectParams = new URLSearchParams({ oauthCode });

    return res.redirect(`${frontendUrl}/?${redirectParams.toString()}`);
  } catch (error) {
    console.error('Lỗi callback Google OAuth:', error);
    return res.redirect(`${frontendUrl}/accounts/login?oauthError=callback_failed`);
  }
};

// Xử lý đăng nhập/đăng ký bằng Google (ID token popup flow — kept for backward compatibility)
export const googleAuth = async (req, res) => {
  try {
    const { tokenId } = req.body;

    if (!tokenId) {
      return res.status(400).json({
        success: false,
        message: 'Token không hợp lệ'
      });
    }

    // Xác thực token với Google
    const ticket = await client.verifyIdToken({
      idToken: tokenId,
      audience: process.env.GOOGLE_APP_ID
    });

    const { email_verified, name, email, picture, sub: googleId } = ticket.getPayload();

    // Kiểm tra email đã được xác thực chưa
    if (!email_verified) {
      return res.status(400).json({
        success: false,
        message: 'Email của bạn chưa được xác thực với Google'
      });
    }

    const user = await findOrCreateGoogleUser({ googleId, email, name, picture });

    const session = await issueAuthSession(req, res, user);

    return res.status(200).json({
      success: true,
      message: 'Đăng nhập Google thành công',
      accessToken: session.accessToken,
      token: session.accessToken,
      expiresIn: session.expiresIn,
      cookieSet: true,
      user: session.user,
    });
  } catch (error) {
    console.error('Lỗi xác thực Google:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi xác thực với Google'
    });
  }
};

// Return all currently valid accounts stored in the HttpOnly refresh vault for quick switching
export const getSavedAccounts = async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const activeUserId = req.user?.id ? String(req.user.id) : null;
    const rawVault = readRefreshVault(req);

    // Always prioritize the live active ig_rt token for activeUserId so a stale
    // vault slot for the current user never drops the active account from the vault.
    const activeRt = req.cookies?.[REFRESH_COOKIE_NAME];
    const candidateEntries = [];
    if (activeUserId && activeRt) {
      candidateEntries.push({ u: activeUserId, t: activeRt });
    }
    for (const entry of rawVault) {
      if (activeUserId && activeRt && entry.u === activeUserId) {
        continue;
      }
      candidateEntries.push(entry);
    }

    const now = new Date();
    const validEntries = [];
    const userIds = [];

    for (const entry of candidateEntries) {
      const stored = await RefreshToken.findOne({
        tokenHash: hashToken(entry.t),
        revokedAt: null,
        expiresAt: { $gt: now },
      })
        .select('user')
        .lean();
      if (!stored) continue;
      const uid = String(stored.user);
      if (userIds.includes(uid)) continue;
      validEntries.push({ u: uid, t: entry.t });
      userIds.push(uid);
    }

    const vaultChanged =
      validEntries.length !== rawVault.length ||
      validEntries.some(
        (v, idx) => !rawVault[idx] || rawVault[idx].u !== v.u || rawVault[idx].t !== v.t
      );
    if (vaultChanged) {
      writeRefreshVault(res, req, validEntries);
    }

    const users =
      userIds.length > 0
        ? await User.find({ _id: { $in: userIds } })
            .select('_id username fullName profilePicture checkMark')
            .lean()
        : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const accounts = [];
    for (const uid of userIds) {
      const u = userMap.get(uid);
      if (!u) continue;
      accounts.push({
        _id: String(u._id),
        username: u.username,
        fullName: u.fullName || '',
        profilePicture: u.profilePicture || '',
        checkMark: Boolean(u.checkMark),
        isActive: Boolean(activeUserId && uid === activeUserId),
      });
    }

    // Active account always first
    accounts.sort((a, b) => Number(b.isActive) - Number(a.isActive));

    return res.status(200).json({
      success: true,
      activeUserId,
      maxAccounts: MAX_VAULT_ACCOUNTS,
      accounts,
    });
  } catch (error) {
    console.error('Lỗi khi lấy danh sách tài khoản đã lưu:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách tài khoản',
    });
  }
};

// Add & immediately sign into an additional account while keeping previous accounts in HttpOnly vault
export const addAccountSession = async (req, res) => {
  try {
    const { identifier, password } = req.body || {};
    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu',
      });
    }

    const user = await User.findOne({
      $or: [
        { username: String(identifier).trim() },
        { email: String(identifier).trim().toLowerCase() },
        { phoneNumber: String(identifier).trim() },
      ],
    });

    if (!user || !(await user.comparePassword(String(password)))) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu không chính xác',
      });
    }

    const existingIds = await getValidVaultUserIds(req);
    const alreadyInVault = existingIds.includes(String(user._id));
    if (!alreadyInVault && existingIds.length >= MAX_VAULT_ACCOUNTS) {
      return res.status(400).json({
        success: false,
        message: `Mỗi thiết bị chỉ lưu tối đa ${MAX_VAULT_ACCOUNTS} tài khoản. Hãy gỡ bớt 1 tài khoản trước khi thêm.`,
      });
    }

    user.lastActive = new Date();
    await user.save();

    const session = await issueAuthSession(req, res, user);

    return res.status(200).json({
      success: true,
      message: 'Đã thêm và chuyển sang tài khoản mới',
      accessToken: session.accessToken,
      token: session.accessToken,
      expiresIn: session.expiresIn,
      user: session.user,
    });
  } catch (error) {
    console.error('Lỗi thêm tài khoản:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể đăng nhập tài khoản mới',
    });
  }
};

// Switch active session instantaneously to another account stored in the HttpOnly vault
export const switchAccount = async (req, res) => {
  try {
    const targetUserId = String(req.body?.targetUserId || '').trim();
    if (!targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu mã tài khoản cần chuyển',
      });
    }

    const vault = readRefreshVault(req);
    const entry = vault.find((item) => item.u === targetUserId);
    if (!entry) {
      return res.status(401).json({
        success: false,
        message: 'Phiên đăng nhập của tài khoản này đã hết hạn, vui lòng đăng nhập lại',
      });
    }

    const tokenHash = hashToken(entry.t);
    const storedToken = await RefreshToken.findOne({
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!storedToken) {
      writeRefreshVault(
        res,
        req,
        vault.filter((item) => item.u !== targetUserId)
      );
      return res.status(401).json({
        success: false,
        message: 'Phiên đăng nhập của tài khoản này đã hết hạn, vui lòng đăng nhập lại',
      });
    }

    const targetUser = await User.findById(storedToken.user);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy tài khoản',
      });
    }

    targetUser.lastActive = new Date();
    await targetUser.save();

    // Keep outgoing active ig_rt intact in DB and preserve it in ig_rt_vault via issueAuthSession
    const session = await issueAuthSession(req, res, targetUser, storedToken.familyId);

    storedToken.revokedAt = new Date();
    storedToken.replacedByHash = session.tokenHash;
    await storedToken.save();

    return res.status(200).json({
      success: true,
      message: `Đã chuyển sang @${targetUser.username}`,
      accessToken: session.accessToken,
      token: session.accessToken,
      expiresIn: session.expiresIn,
      user: session.user,
    });
  } catch (error) {
    console.error('Lỗi chuyển tài khoản:', error);
    return res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi chuyển tài khoản',
    });
  }
};

// Remove an account from the quick-switch vault and revoke its refresh token family
export const removeSavedAccount = async (req, res) => {
  try {
    const targetUserId = String(req.body?.targetUserId || '').trim();
    if (!targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'Thiếu mã tài khoản cần gỡ',
      });
    }

    const vault = readRefreshVault(req);
    const entry = vault.find((item) => item.u === targetUserId);
    if (entry) {
      const stored = await RefreshToken.findOne({ tokenHash: hashToken(entry.t) });
      if (stored) {
        await RefreshToken.updateMany(
          { familyId: stored.familyId, revokedAt: null },
          { $set: { revokedAt: new Date() } }
        );
      }
    }

    const nextVault = vault.filter((item) => item.u !== targetUserId);
    writeRefreshVault(res, req, nextVault);

    return res.status(200).json({
      success: true,
      removedUserId: targetUserId,
    });
  } catch (error) {
    console.error('Lỗi gỡ tài khoản khỏi danh sách chuyển nhanh:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể gỡ tài khoản',
    });
  }
};

const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000; // 10 minutes

const maskEmail = (email) => {
  const str = String(email || '').trim();
  const at = str.indexOf('@');
  if (at <= 1) return str;
  const local = str.slice(0, at);
  const domain = str.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
};

export const requestPasswordReset = async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || '').trim();
    if (!identifier) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập email hoặc tên người dùng',
      });
    }

    const user = await User.findOne({
      $or: [{ email: identifier }, { username: identifier }],
    }).select('_id email username authType');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy tài khoản khớp với thông tin đã nhập',
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = hashToken(code);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

    await User.findByIdAndUpdate(user._id, {
      $set: {
        passwordResetCodeHash: codeHash,
        passwordResetExpiresAt: expiresAt,
      },
    });

    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) {
      console.log(`[PasswordReset] Code for ${user.username} (${user.email}): ${code}`);
    }

    return res.status(200).json({
      success: true,
      maskedEmail: maskEmail(user.email),
      expiresInMinutes: 10,
      message: isProd
        ? `Mã xác nhận đặt lại mật khẩu đã được tạo cho ${maskEmail(user.email)}.`
        : `Đã tạo mã đặt lại mật khẩu cho ${maskEmail(user.email)} (hiệu lực 10 phút).`,
      // Exposed only in non-production when no SMTP mailer is configured
      ...(!isProd ? { devResetCode: code } : {}),
    });
  } catch (error) {
    console.error('Lỗi tạo mã quên mật khẩu:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể tạo yêu cầu đặt lại mật khẩu lúc này',
    });
  }
};

export const resetPasswordWithCode = async (req, res) => {
  try {
    const identifier = String(req.body?.identifier || '').trim();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!identifier || !code || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập đầy đủ tài khoản, mã xác nhận và mật khẩu mới',
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Mật khẩu mới phải có ít nhất 6 ký tự',
      });
    }

    const user = await User.findOne({
      $or: [{ email: identifier }, { username: identifier }],
    }).select('+password +passwordResetCodeHash +passwordResetExpiresAt');

    if (
      !user ||
      !user.passwordResetCodeHash ||
      !user.passwordResetExpiresAt ||
      user.passwordResetExpiresAt.getTime() < Date.now()
    ) {
      return res.status(400).json({
        success: false,
        message: 'Mã xác nhận không hợp lệ hoặc đã hết hạn',
      });
    }

    const incomingHash = hashToken(code);
    if (incomingHash !== user.passwordResetCodeHash) {
      return res.status(400).json({
        success: false,
        message: 'Mã xác nhận không chính xác',
      });
    }

    user.password = newPassword;
    user.passwordResetCodeHash = null;
    user.passwordResetExpiresAt = null;
    await user.save();

    // Revoke existing refresh tokens after password reset
    await RefreshToken.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    return res.status(200).json({
      success: true,
      message: 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.',
    });
  } catch (error) {
    console.error('Lỗi đặt lại mật khẩu:', error);
    return res.status(500).json({
      success: false,
      message: 'Không thể đặt lại mật khẩu lúc này',
    });
  }
};