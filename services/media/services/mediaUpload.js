// Media storage: images -> ImageKit (3 sequential pools), video/audio -> Cloudflare R2 (3 sequential pools).
// Replaces utils/cloudinaryUpload.js with the same function names/return shape:
//   uploadImage/uploadVideo/uploadAudio/uploadMultipleFiles -> { secure_url, publicId, provider, storageKey }
// Pools are filled in order (1 -> 2 -> 3). A pool is skipped once its free-tier budget is nearly used so we
// never go over quota / get billed. Old objects are never copied between pools.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { MediaUsage } from '@imagelyfe/db';

const GB = 1_000_000_000;
const IMAGEKIT_HOST = 'upload.imagekit.io';
const IMAGEKIT_API = 'https://api.imagekit.io';

// Free-tier ceilings. Limits keep a safety margin under the real quota; env can override.
export function limits(kind) {
  if (kind === 'imagekit') {
    return {
      storage: Number(process.env.IMAGEKIT_STORAGE_LIMIT_BYTES) || 2.7 * GB, // free 3GB
      bandwidth: Number(process.env.IMAGEKIT_BANDWIDTH_LIMIT_BYTES) || 18 * GB, // free 20GB/month
      classA: Infinity,
      classB: Infinity,
    };
  }
  return {
    storage: Number(process.env.R2_STORAGE_LIMIT_BYTES) || 9.5 * GB, // free 10GB, stop at 9.5GB
    bandwidth: Infinity,
    classA: Number(process.env.R2_CLASS_A_LIMIT) || 950_000, // free 1M/month
    classB: Number(process.env.R2_CLASS_B_LIMIT) || 9_500_000, // free 10M/month
  };
}

// ImageKit pools are always suffixed (_1.._3); R2 pool 1 is unsuffixed (R2_ACCESS_KEY_ID...), 2-3 suffixed.
function env(name, n, provider) {
  if (provider === 'imagekit') {
    return process.env[`${name}_${n}`] || (n === 1 ? process.env[name] : '') || '';
  }
  return (n === 1 ? process.env[name] || process.env[`${name}_1`] : process.env[`${name}_${n}`]) || '';
}

export function getPools() {
  const imagekit = [];
  const r2 = [];
  for (let n = 1; n <= 3; n += 1) {
    const endpoint = env('IMAGEKIT_URL_ENDPOINT', n, 'imagekit').replace(/\/+$/, '');
    const publicKey = env('IMAGEKIT_PUBLIC_KEY', n, 'imagekit');
    const privateKey = env('IMAGEKIT_PRIVATE_KEY', n, 'imagekit');
    if (endpoint && privateKey) imagekit.push({ provider: 'imagekit', n, endpoint, publicKey, privateKey });
    const accountId = env('R2_ACCESS_KEY_ID', n, 'r2');
    const secret = env('R2_SECRET_ACCESS_KEY', n, 'r2');
    const r2Endpoint = env('R2_ENDPOINT', n, 'r2').replace(/\/+$/, '');
    const bucket = env('R2_BUCKET', n, 'r2');
    const publicUrl = env('R2_PUBLIC_URL', n, 'r2').replace(/\/+$/, '');
    if (accountId && secret && r2Endpoint && bucket) {
      r2.push({ provider: 'r2', n, accountId, secret, endpoint: r2Endpoint, bucket, publicUrl });
    }
  }
  return { imagekit, r2 };
}

export function poolKey(pool) {
  return `${pool.provider}:${pool.n}`;
}

// ---- usage state (per pool, resets each UTC month) ----
const state = new Map(); // poolKey -> { month, storageBytes, bandwidthBytes, classA, classB, pendingBytes, apiStorage, apiBandwidth, apiFetchedAt, loaded }
const API_REFRESH_MS = 30 * 60 * 1000;

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function getState(key) {
  const month = currentMonth();
  let s = state.get(key);
  if (!s || s.month !== month) {
    s = {
      month, storageBytes: s?.storageBytes || 0, bandwidthBytes: 0, classA: 0, classB: 0, pendingBytes: s?.pendingBytes || 0,
      apiStorage: 0, apiBandwidth: 0, apiFetchedAt: 0, loaded: false,
    };
    state.set(key, s);
  }
  return s;
}

function dbReady() {
  return mongoose.connection?.readyState === 1;
}

async function loadState(key) {
  const s = getState(key);
  if (s.loaded || !dbReady()) return s;
  s.loaded = true;
  try {
    const doc = await MediaUsage.findOne({ poolKey: key }).lean();
    if (doc) s.storageBytes = doc.storageBytes || 0;
    if (doc && doc.month === s.month) {
      s.bandwidthBytes = doc.bandwidthBytes || 0;
      s.classA = doc.classA || 0;
      s.classB = doc.classB || 0;
      s.apiFetchedAt = doc.apiFetchedAt ? new Date(doc.apiFetchedAt).getTime() : 0;
    }
  } catch {
    // DB optional (tests / cold start) — in-memory counters still guard quota
  }
  return s;
}

// Never overwrite concurrent reservations or settlements with a legacy RAM snapshot.
function persistState(key, size) {
  if (!dbReady()) return;
  const month = currentMonth();
  const monthly = field => ({ $cond: [{ $eq: ['$month', month] }, { $ifNull: ['$' + field, 0] }, 0] });
  MediaUsage.updateOne({ poolKey: key }, [{ $set: {
    month, storageBytes: { $add: [{ $ifNull: ['$storageBytes', 0] }, size] },
    classA: { $add: [monthly('classA'), 1] }, classB: monthly('classB'), bandwidthBytes: monthly('bandwidthBytes'),
  } }], { upsert: true }).catch(() => console.warn('Chưa ghi được dung lượng tải lên.'));
}

export async function refreshImagekitUsage(pool) {
  const s = getState(poolKey(pool));
  if (Date.now() - s.apiFetchedAt < API_REFRESH_MS) return s;
  const now = new Date();
  const startDate = `${currentMonth()}-01`;
  const endDate = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  try {
    const res = await fetch(`${IMAGEKIT_API}/v1/accounts/usage?startDate=${startDate}&endDate=${endDate}`, {
      headers: { Accept: 'application/json', Authorization: basicAuth(pool.privateKey) },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`usage HTTP ${res.status}`);
    const data = await res.json();
    s.apiStorage = Number(data.mediaLibraryStorageBytes) || 0;
    s.apiBandwidth = Number(data.bandwidthBytes) || 0;
    s.apiFetchedAt = Date.now();
  } catch {
    console.warn(`[mediaUpload] ImageKit pool ${pool.n} usage unavailable, using local counters`);
  }
  return s;
}

export function isPoolFull(pool, s, incomingBytes = 0) {
  const lim = limits(pool.provider);
  const storage = Math.max(s.storageBytes, s.apiStorage || 0) + s.pendingBytes + incomingBytes;
  const bandwidth = Math.max(s.bandwidthBytes, s.apiBandwidth || 0);
  if (storage > lim.storage) return 'storage';
  if (bandwidth > lim.bandwidth) return 'bandwidth';
  if (s.classA >= lim.classA) return 'classA';
  if (s.classB >= lim.classB) return 'classB';
  return null;
}

const failedPools = new Map(); // poolKey -> { reason, at } ; broken credentials are skipped until they change

function poolsFor(kind) {
  const all = getPools()[kind];
  const usable = all.filter((pool) => {
    const bad = failedPools.get(poolKey(pool));
    if (!bad) return true;
    if (bad.credentialSig !== credentialSig(pool)) { failedPools.delete(poolKey(pool)); return true; }
    return false;
  });
  if (usable.length === 0 && all.length > 0) {
    // All pools previously failed auth — return all so the caller surfaces the real error
    return all;
  }
  return usable;
}

function credentialSig(pool) {
  return crypto.createHash('sha256').update(`${pool.endpoint || ''}:${pool.bucket || ''}:${pool.accountId || ''}:${pool.privateKey || ''}:${pool.secret || ''}`).digest('hex');
}

async function pickPool(kind, size) {
  const pools = poolsFor(kind);
  if (pools.length === 0) {
    const err = new Error(`Chưa cấu hình kho ${kind === 'imagekit' ? 'ImageKit' : 'R2'} nào trong biến môi trường`);
    err.code = 'MEDIA_NOT_CONFIGURED';
    throw err;
  }
  for (const pool of pools) {
    const s = await loadState(poolKey(pool));
    if (pool.provider === 'imagekit') await refreshImagekitUsage(pool);
    const reason = isPoolFull(pool, s, size);
    if (!reason) {
      s.pendingBytes += size;
      return pool;
    }
    if (pool !== pools[pools.length - 1]) {
      console.warn(`[mediaUpload] kho ${poolKey(pool)} đã chạm ngưỡng (${reason}), chuyển sang kho kế tiếp`);
    }
  }
  console.error(`[mediaUpload] Tất cả kho ${kind} đã đầy ngưỡng miễn phí — từ chối upload ${size} bytes`);
  const err = new Error('Đã hết dung lượng lưu trữ media miễn phí của tất cả các kho');
  err.code = 'MEDIA_QUOTA_EXCEEDED';
  throw err;
}

function settleUpload(pool, size, ok) {
  const s = getState(poolKey(pool));
  s.pendingBytes = Math.max(0, s.pendingBytes - size);
  if (ok) {
    s.storageBytes += size;
    s.apiStorage = Math.max(s.apiStorage, 0) + size; // keep API-cached total monotonic until next refresh
    s.classA += 1;
    persistState(poolKey(pool), size);
  }
}

function basicAuth(key) {
  return `Basic ${Buffer.from(`${key}:`).toString('base64')}`;
}

function uniqueName(originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  const base = path.basename(originalName || 'media', ext).slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '_') || 'media';
  return `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${base}${ext}`;
}

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.aac': 'audio/aac',
};

function mimeFor(filePath, override) {
  return override || MIME_BY_EXT[path.extname(filePath || '').toLowerCase()] || 'application/octet-stream';
}

// ---- Cloudflare R2 (S3-compatible SigV4 via node:crypto) ----
function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeKeyPath(key) {
  return key.split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

function signR2(pool, { method, key, bodyHash, extraHeaders = {} }) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = new URL(pool.endpoint).host;
  const canonicalUri = `/${pool.bucket}/${encodeKeyPath(key)}`;
  const allHeaders = { host, 'x-amz-content-sha256': bodyHash, 'x-amz-date': amzDate, ...extraHeaders };
  const headerNames = Object.keys(allHeaders).map((h) => h.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(allHeaders).map(([k, v]) => [k.toLowerCase(), v]));
  const canonicalHeaders = headerNames.map((h) => `${h}:${String(lower[h]).trim()}\n`).join('');
  const signedHeaders = headerNames.join(';');
  const canonicalRequest = `${method}\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${bodyHash}`;
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${pool.secret}`, dateStamp), 'auto'), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  return {
    url: `${pool.endpoint}/${pool.bucket}/${encodeKeyPath(key)}`,
    headers: {
      'x-amz-date': amzDate,
      'x-amz-content-sha256': bodyHash,
      ...extraHeaders,
      Authorization: `AWS4-HMAC-SHA256 Credential=${pool.accountId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

// Public delivery base for an R2 object:
// - R2_PUBLIC_URL[_N] / custom domain if configured (public bucket)
// - otherwise the API media proxy (works for private buckets via signed backend streaming)
export function r2PublicUrl(pool, key) {
  if (pool.publicUrl) return `${pool.publicUrl}/${encodeKeyPath(key)}`;
  return `/api/media/r2/${pool.n}/${encodeKeyPath(key)}`;
}

// Signed GET for streaming a private R2 object through the API (supports Range requests).
export async function fetchR2Object({ poolNumber, key, range }) {
  const pool = getPools().r2.find((p) => p.n === Number(poolNumber));
  if (!pool) return null;
  const extraHeaders = range ? { range } : {};
  const { url, headers } = signR2(pool, { method: 'GET', key, bodyHash: sha256Hex(''), extraHeaders });
  const res = await fetch(url, { method: 'GET', headers });
  return res;
}

async function putR2(pool, buffer, key, contentType) {
  const bodyHash = sha256Hex(buffer);
  // R2 requires the payload hash to match bytes sent; fetch streams Buffer with content-length automatically.
  const { url, headers } = signR2(pool, { method: 'PUT', key, bodyHash });
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': contentType },
    body: buffer,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`R2 PUT ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function deleteR2(pool, key) {
  const { url, headers } = signR2(pool, { method: 'DELETE', key, bodyHash: sha256Hex('') });
  const res = await fetch(url, { method: 'DELETE', headers });
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => '');
    throw new Error(`R2 DELETE ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function uploadToR2(filePath, folder, resourceType) {
  const buffer = fs.readFileSync(filePath);
  const cleanFolder = String(folder || resourceType).replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9/_-]/g, '_');
  let pool;
  let key;
  for (let attempt = 0; ; attempt += 1) {
    pool = await pickPool('r2', buffer.length);
    key = `${cleanFolder}/${uniqueName(filePath)}`;
    let ok = false;
    try {
      await putR2(pool, buffer, key, mimeFor(filePath));
      ok = true;
      break;
    } catch (err) {
      if (isAuthFailure(err) && attempt < 2) {
        failedPools.set(poolKey(pool), { reason: err.message, at: Date.now(), credentialSig: credentialSig(pool) });
        console.warn(`[mediaUpload] kho ${poolKey(pool)} từ chối xác thực (${err.message.slice(0, 60)}), bỏ qua và thử kho kế tiếp`);
        continue;
      }
      throw err;
    } finally {
      settleUpload(pool, buffer.length, ok);
    }
  }
  const storageKey = `r2:${pool.n}:${key}`;
  return {
    secure_url: r2PublicUrl(pool, key),
    url: r2PublicUrl(pool, key),
    publicId: storageKey,
    provider: 'r2',
    storageKey,
    resource_type: resourceType,
    duration: null,
  };
}

// ---- ImageKit ----
export async function imagekitUploadOnce(buffer, mime, cleanFolder, fileName) {
  for (let attempt = 0; ; attempt += 1) {
    const pool = await pickPool('imagekit', buffer.length);
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mime }), fileName);
    form.append('fileName', fileName);
    form.append('folder', cleanFolder);
    form.append('useUniqueFileName', 'true');
    let ok = false;
    try {
      const res = await fetch(`https://${IMAGEKIT_HOST}/api/v1/files/upload`, {
        method: 'POST',
        headers: { Authorization: basicAuth(pool.privateKey) },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url || !data.fileId) {
        const error = new Error(`ImageKit upload ${res.status}: ${data.message || 'no url/fileId'}`);
        error.status = res.status;
        throw error;
      }
      ok = true;
      settleUpload(pool, buffer.length, true);
      const storageKey = `ik:${pool.n}:${data.fileId}`;
      return {
        secure_url: data.url,
        url: data.url,
        publicId: storageKey,
        provider: 'imagekit',
        storageKey,
        fileId: data.fileId,
        width: data.width,
        height: data.height,
        resource_type: 'image',
      };
    } catch (err) {
      settleUpload(pool, buffer.length, ok);
      if (isAuthFailure(err) && attempt < 2) {
        failedPools.set(poolKey(pool), { reason: err.message, at: Date.now(), credentialSig: credentialSig(pool) });
        console.warn(`[mediaUpload] kho ${poolKey(pool)} từ chối xác thực (${err.message.slice(0, 60)}), bỏ qua và thử kho kế tiếp`);
        continue;
      }
      throw err;
    }
  }
}

async function uploadToImagekit(filePath, folder) {
  const buffer = fs.readFileSync(filePath);
  const cleanFolder = `/${String(folder || 'images').replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9/_-]/g, '_')}`;
  return imagekitUploadOnce(buffer, mimeFor(filePath), cleanFolder, uniqueName(filePath));
}

async function uploadDataUrlToImagekit(dataUrl, folder) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new Error('Ảnh data URL không hợp lệ');
  const buffer = Buffer.from(match[2], 'base64');
  return uploadImageBufferToImagekit(buffer, match[1], folder);
}

async function uploadImageBufferToImagekit(buffer, mime, folder) {
  const ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : mime === 'image/gif' ? '.gif' : '.jpg';
  const cleanFolder = `/${String(folder || 'images').replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9/_-]/g, '_')}`;
  return imagekitUploadOnce(buffer, mime, cleanFolder, uniqueName(`cover${ext}`));
}

function isAuthFailure(err) {
  return err && (err.status === 401 || err.status === 403 || /\b(401|403)\b|Unauthorized|Forbidden|InvalidAccessKeyId|SignatureDoesNotMatch/i.test(String(err.message || '')));
}

// ---- public API (same names as cloudinaryUpload.js) ----
function cleanup(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup errors
  }
}

export const uploadImage = async (filePath, folder = 'images') => {
  try {
    // Data-URL covers arrive from controllers as "data:image/...;base64,..." (client poster/custom cover).
    if (typeof filePath === 'string' && filePath.startsWith('data:image/')) {
      return await uploadDataUrlToImagekit(filePath, folder);
    }
    return await uploadToImagekit(filePath, folder);
  } finally {
    if (typeof filePath === 'string' && !filePath.startsWith('data:')) cleanup(filePath);
  }
};

// options.posterBuffer / options.posterMime: client-captured poster (kept as a separate ImageKit image).
export const uploadVideo = async (filePath, folder = 'videos', options = {}) => {
  try {
    const result = await uploadToR2(filePath, folder, 'video');
    if (options?.posterBuffer?.length) {
      const poster = await uploadImageBufferToImagekit(options.posterBuffer, options.posterMime || 'image/jpeg', `${folder}/posters`);
      result.posterUrl = poster.secure_url;
      result.posterPublicId = poster.publicId;
      result.posterStorageKey = poster.storageKey;
    }
    return result;
  } finally {
    cleanup(filePath);
  }
};

export const uploadAudio = async (filePath, folder = 'audios') => {
  try {
    return await uploadToR2(filePath, folder, 'audio');
  } finally {
    cleanup(filePath);
  }
};

export const uploadMultipleFiles = async (files, folders = {}) => {
  const results = {};
  try {
    for (const [fieldName, file] of Object.entries(files)) {
      const folder = folders[fieldName] || fieldName;
      if (file.mimetype.startsWith('image/')) {
        results[fieldName] = await uploadImage(file.path, folder);
      } else if (file.mimetype.startsWith('video/')) {
        results[fieldName] = await uploadVideo(file.path, folder);
      } else if (file.mimetype.startsWith('audio/')) {
        results[fieldName] = await uploadAudio(file.path, folder);
      }
    }
    return results;
  } catch (err) {
    for (const file of Object.values(files)) cleanup(file.path);
    throw err;
  }
};

// ---- delete by provider / storageKey ----
function parseStorageKey(storageKey) {
  const m = /^(ik|r2):([123]):(.+)$/.exec(storageKey || '');
  if (!m) return null;
  return { provider: m[1] === 'ik' ? 'imagekit' : 'r2', n: Number(m[2]), key: m[3] };
}

function inferProvider(target) {
  const { provider, storageKey } = target;
  const parsed = parseStorageKey(storageKey);
  if (parsed) return parsed;
  if (provider === 'imagekit' || provider === 'ik') {
    const n = Number(target.pool) || 1;
    const fileId = storageKey || target.publicId || '';
    return { provider: 'imagekit', n, key: fileId };
  }
  if (provider === 'r2') {
    return { provider: 'r2', n: Number(target.pool) || 1, key: storageKey || target.publicId || '' };
  }
  const url = String(target.url || '');
  const pools = getPools();
  if (/ik\.imagekit\.io/i.test(url)) {
    const pool = pools.imagekit.find((p) => url.startsWith(p.endpoint));
    return pool ? { provider: 'imagekit', n: pool.n, key: target.storageKey || target.publicId || '', fromUrl: true } : null;
  }
  for (const pool of pools.r2) {
    if (pool.publicUrl && url.startsWith(pool.publicUrl)) {
      const key = decodeURIComponent(url.slice(pool.publicUrl.length + 1).split('?')[0]);
      return { provider: 'r2', n: pool.n, key };
    }
  }
  return null;
}

async function deleteLegacyCloudinary(target) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const publicId = target.publicId;
  if (!cloudName || !apiKey || !apiSecret || !publicId) {
    console.warn('[mediaUpload] bỏ qua xóa Cloudinary cũ (thiếu env hoặc publicId):', publicId);
    return false;
  }
  const resourceType = target.resourceType === 'video' ? 'video' : 'image';
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/resources/${resourceType}/upload?public_id=${encodeURIComponent(publicId)}&invalidate=true`,
    { method: 'DELETE', headers: { Authorization: basicAuth(`${apiKey}:${apiSecret}`) } }
  );
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => '');
    throw new Error(`Cloudinary destroy ${res.status}: ${text.slice(0, 200)}`);
  }
  return true;
}

export async function deleteMedia(target) {
  if (!target) return false;
  if (target.storageKey && dbReady()) {
    const {deleteUploaded}=await import('./direct.js');
    if (await deleteUploaded(target.storageKey)) return true;
  }
  const url = String(target.url || '');
  if (!target.provider && !parseStorageKey(target.storageKey) && /res\.cloudinary\.com/i.test(url)) {
    return deleteLegacyCloudinary(target);
  }
  const ref = inferProvider(target);
  if (!ref) {
    console.warn('[mediaUpload] không xác định được provider để xóa:', target.storageKey || url);
    return false;
  }
  const pools = getPools();
  if (ref.provider === 'imagekit') {
    const pool = pools.imagekit.find((p) => p.n === ref.n);
    if (!pool) throw new Error(`ImageKit pool ${ref.n} chưa cấu hình`);
    const fileId = ref.key.includes(':') ? ref.key.split(':').pop() : ref.key;
    if (!fileId) return false;
    const res = await fetch(`${IMAGEKIT_API}/v1/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: basicAuth(pool.privateKey) },
    });
    if (!res.ok && res.status !== 404) {
      const text = await res.text().catch(() => '');
      throw new Error(`ImageKit delete ${res.status}: ${text.slice(0, 200)}`);
    }
    return true;
  }
  const pool = pools.r2.find((p) => p.n === ref.n);
  if (!pool) throw new Error(`R2 pool ${ref.n} chưa cấu hình`);
  if (!ref.key) return false;
  await deleteR2(pool, ref.key);
  return true;
}

// Test/local helper: current in-memory counters snapshot.
export function getUsageSnapshot() {
  return Object.fromEntries([...state.entries()].map(([k, v]) => [k, { ...v }]));
}

export function __resetMediaUploadForTests() {
  state.clear();
}
