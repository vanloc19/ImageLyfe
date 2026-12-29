// Lightweight response sanitizer: strips internal/sensitive fields (password, Cloudinary publicIds,
// refreshTokenHash, __v) before JSON leaves Express without rewriting CDN media URLs.

const STRIPPED_KEYS = new Set([
  "password",
  "filePublicId",
  "mediaPublicId",
  "profilePicturePublicId",
  "audioPublicId",
  "audioStorageKey",
  "publicId",
  "storageKey",
  "mediaStorageKey",
  "posterStorageKey",
  "posterPublicId",
  "profilePictureStorageKey",
  "coverStorageKey",
  "imageStorageKey",
  "refreshTokenHash",
  "__v",
]);

function stripSensitiveFields(value, depth, seen) {
  if (depth > 14 || value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (typeof value.toHexString === "function") return value;
  if (typeof value.toJSON === "function" && !Array.isArray(value)) {
    const plain = value.toJSON();
    if (plain !== value) {
      return stripSensitiveFields(plain, depth + 1, seen);
    }
  }
  if (seen.has(value)) return value;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveFields(item, depth + 1, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (STRIPPED_KEYS.has(k)) continue;
    out[k] = stripSensitiveFields(v, depth + 1, seen);
  }
  return out;
}

export function mediaMaskMiddleware(_req, res, next) {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    try {
      return originalJson(stripSensitiveFields(body, 0, new WeakSet()));
    } catch {
      return originalJson(body);
    }
  };
  next();
}
