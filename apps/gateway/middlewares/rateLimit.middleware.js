// Lightweight in-memory sliding-window rate limiter for sensitive auth endpoints (zero external deps).

export function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 30, message } = {}) {
  const buckets = new Map();
  let lastSweep = Date.now();

  return (req, res, next) => {
    const now = Date.now();

    // Periodic cleanup so memory stays bounded
    if (now - lastSweep > windowMs) {
      lastSweep = now;
      for (const [k, entry] of buckets.entries()) {
        if (entry.resetAt <= now) buckets.delete(k);
      }
    }

    const ip =
      (typeof req.ip === "string" && req.ip) ||
      req.socket?.remoteAddress ||
      "unknown";
    const key = `${req.baseUrl || ""}${req.path || ""}:${ip}`;

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(key, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, max - entry.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message: message || "Quá nhiều yêu cầu, vui lòng thử lại sau ít phút",
      });
    }

    next();
  };
}
