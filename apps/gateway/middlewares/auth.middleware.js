import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';

function extractAccessToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && bearer !== 'null' && bearer !== 'undefined') {
      return bearer;
    }
  }
  // Legacy cookie fallback for seamless upgrade from older sessions
  if (req.cookies?.token) {
    return req.cookies.token;
  }
  return null;
}

export const verifyToken = async (req, res, next) => {
  try {
    const token = extractAccessToken(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        code: 'NO_TOKEN',
        message: 'Phiên đăng nhập chưa được xác thực',
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Verify user still exists in database
    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Không tìm thấy tài khoản',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    const isExpired = error?.name === 'TokenExpiredError';
    // Never clear HttpOnly refresh cookie (`ig_rt`) on short-lived access token expiry
    return res.status(401).json({
      success: false,
      code: isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      message: isExpired ? 'Access token đã hết hạn' : 'Token không hợp lệ',
    });
  }
};

export const optionalVerifyToken = async (req, res, next) => {
  try {
    const token = extractAccessToken(req);
    if (!token) return next();

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (user) {
      req.user = user;
    }
  } catch {
    // Ignore invalid/expired token on optional auth routes
  }
  next();
};
