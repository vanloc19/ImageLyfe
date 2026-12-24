import crypto from "crypto";
import jwt from "jsonwebtoken";

const ACCESS_TOKEN_TTL = "1h";
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

// Strict hostname allowlist for the encrypted media proxy (prevents SSRF)
const ALLOWED_MEDIA_HOSTS = new Set([
  "res.cloudinary.com",
  "ik.imagekit.io",
  "images.unsplash.com",
  "images.pexels.com",
  "i.pinimg.com",
  "cdn.pixabay.com",
  "randomuser.me",
  "thumbs.dreamstime.com",
  "www.shutterstock.com",
  "lh3.googleusercontent.com",
  "platform-lookaside.fbsbx.com",
  "firebasestorage.googleapis.com",
  "cdn.discordapp.com",
  "avatars.githubusercontent.com",
  "www.gravatar.com",
  "api.dicebear.com",
  "ui-avatars.com",
  "www.gstatic.com",
]);

function getMasterSecret() {
  return (
    process.env.MEDIA_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    "fallback-dev-secret-change-in-prod"
  );
}

let cachedAesKey = null;
let cachedIvKey = null;
let cachedSecretSnapshot = "";

function getDerivedKeys() {
  const master = getMasterSecret();
  if (cachedAesKey && cachedIvKey && cachedSecretSnapshot === master) {
    return { aesKey: cachedAesKey, ivKey: cachedIvKey };
  }
  cachedAesKey = crypto
    .createHash("sha256")
    .update(`ig:media-aes256gcm:v1:${master}`)
    .digest();
  cachedIvKey = crypto
    .createHash("sha256")
    .update(`ig:media-siv-iv:v1:${master}`)
    .digest();
  cachedSecretSnapshot = master;
  return { aesKey: cachedAesKey, ivKey: cachedIvKey };
}

export function isAllowlistedMediaUrl(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_MEDIA_HOSTS.has(host)) return true;
    // Cloudflare R2 public buckets: *.r2.dev and optional custom media hosts (R2_PUBLIC_URL / R2_PUBLIC_URL_N)
    if (host.endsWith(".r2.dev")) return true;
    for (const name of ["R2_PUBLIC_URL", "R2_PUBLIC_URL_2", "R2_PUBLIC_URL_3"]) {
      const base = (process.env[name] || "").trim();
      if (!base) continue;
      try {
        if (new URL(base).hostname.toLowerCase() === host) return true;
      } catch { /* ignore invalid env */ }
    }
    return false;
  } catch {
    return false;
  }
}

// Deterministic AES-256-GCM authenticated encryption (SIV-style):
// hides upstream CDN domains completely while producing stable opaque URLs so browser/CDN
// caches and Range prefetching achieve 100% cache hit rates.
export function encryptMediaUrl(rawUrl) {
  if (!isAllowlistedMediaUrl(rawUrl)) return null;
  const normalized = rawUrl.trim();
  const { aesKey, ivKey } = getDerivedKeys();
  const iv = crypto
    .createHmac("sha256", ivKey)
    .update(normalized)
    .digest()
    .subarray(0, 12);

  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
  const encrypted = Buffer.concat([
    cipher.update(normalized, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString("base64url");
}

export function decryptMediaUrl(token) {
  if (typeof token !== "string" || token.length < 40 || token.length > 1500) {
    return null;
  }
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length <= 28) return null;
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const { aesKey } = getDerivedKeys();

    const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");

    if (!isAllowlistedMediaUrl(decrypted)) return null;
    return decrypted;
  } catch {
    return null;
  }
}

export function toOpaqueMediaPath(rawUrl) {
  const token = encryptMediaUrl(rawUrl);
  if (!token) return rawUrl;
  return `/api/v1/media/asset/${token}`;
}

export function generateOpaqueToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
}

export function signAccessToken(userId) {
  return jwt.sign(
    { id: String(userId), typ: "access" },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

// Short-lived (60s) single-use OAuth exchange code store so JWTs never appear in URL query params
const oauthCodeStore = new Map();
const OAUTH_CODE_TTL_MS = 60_000;

export function createOneTimeOAuthCode(userId) {
  const now = Date.now();
  for (const [k, v] of oauthCodeStore.entries()) {
    if (v.expiresAt <= now) oauthCodeStore.delete(k);
  }
  const code = crypto.randomBytes(32).toString("base64url");
  oauthCodeStore.set(code, {
    userId: String(userId),
    expiresAt: now + OAUTH_CODE_TTL_MS,
  });
  return code;
}

export function consumeOneTimeOAuthCode(code) {
  if (typeof code !== "string" || !code) return null;
  const entry = oauthCodeStore.get(code);
  oauthCodeStore.delete(code);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.userId;
}
