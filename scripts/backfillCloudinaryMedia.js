// Backfill Cloudinary-hosted media to ImageKit (images) + Cloudflare R2 (video/audio).
// Run from repo root (loads apps/gateway/.env and .env.local):
//   npm run backfill:media -- --dry-run [--only posts|stories|messages|users|highlights|music|virtual] [--limit N]
//   npm run backfill:media -- [--overwrite]
//   npm run backfill:media -- --verify      (exit 2 if Cloudinary URLs remain)
//   npm run backfill:media -- --rollback    (restore DB values from MediaMigrationBackup)
// Direct execution (loads apps/gateway/.env and .env.local):
//   node scripts/backfillCloudinaryMedia.js --dry-run [--only posts|stories|messages|users|highlights|music|virtual] [--limit N]
//   node scripts/backfillCloudinaryMedia.js [--overwrite]
//   node scripts/backfillCloudinaryMedia.js --verify      (exit 2 if Cloudinary URLs remain)
//   node scripts/backfillCloudinaryMedia.js --rollback    (restore DB values from MediaMigrationBackup)
// Resume-safe: rows already migrated are skipped. Originals are downloaded from res.cloudinary.com,
// so run before Cloudinary shutdown. Old URLs stay in MediaMigrationBackup for rollback.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Post, Story, ArchivedStorie, Message, GroupMessage, User, Highlight, StoryMusic, MediaMigrationBackup } from '@imagelyfe/db';
import { uploadImage, uploadVideo, uploadAudio, deleteMedia, getPools } from '@imagelyfe/media';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gatewayDir = path.join(repoRoot, 'apps/gateway');
dotenv.config({ path: path.join(gatewayDir, '.env') });

const execFileP = promisify(execFile);
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const argValue = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};
const DRY_RUN = has('--dry-run');
const VERIFY = has('--verify');
const ROLLBACK = has('--rollback');
const OVERWRITE = has('--overwrite');
const LIMIT = Number(argValue('--limit')) || Infinity;
const ONLY = argValue('--only');
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backfill-'));
let migrated = 0;
let failed = 0;
let skipped = 0;

// Cloudinary can transcode on download — used when a source codec (e.g. HEVC) cannot be decoded by local ffmpeg.
function cloudinaryH264Url(url) {
  const m = /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(.+)$/i.exec(url);
  if (!m || m[2].startsWith('f_mp4')) return null;
  return `${m[1]}f_mp4,vc_h264,ac_aac,q_auto/${m[2]}`;
}

const MODELS = {
  posts: Post,
  stories: Story,
  archivedStories: ArchivedStorie,
  messages: Message,
  groupMessages: GroupMessage,
  users: User,
  highlights: Highlight,
  storyMusic: StoryMusic,
};

export const isCloudinary = (url) => typeof url === 'string' && /res\.cloudinary\.com/i.test(url);

// Turn a Cloudinary delivery URL (possibly with transform segments / version) into the original asset URL.
export function cloudinaryOriginalUrl(url) {
  const m = /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/(image|video|raw)\/upload\/)(.+)$/i.exec(url);
  if (!m) return null;
  const [, prefix, resourceType, rest] = m;
  const segments = rest.split('/');
  let start = 0;
  if (segments.length > 1) {
    const first = segments[0];
    if (/^v\d+$/.test(first)) {
      start = 0; // version is not needed, keep it (harmless) and everything after
    } else if (first.includes(',') || first.includes('_')) {
      // transform chain (e.g. "w_720,h_1080,c_limit" or "f_mp4,vc_h264" or "so_1.0,w_480,c_limit")
      start = 1;
    }
  }
  return { url: `${prefix}${segments.slice(start).join('/')}`, resourceType };
}

async function download(url, destBase, { keepTransforms = false } = {}) {
  const info = keepTransforms ? { url, resourceType: 'video' } : cloudinaryOriginalUrl(url);
  if (!info) throw new Error(`not a Cloudinary URL: ${url}`);
  const res = await fetch(info.url);
  if (!res.ok) throw new Error(`download ${res.status} ${info.url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const extMatch = /\.([a-z0-9]+)(\?.*)?$/i.exec(info.url);
  const ext = extMatch ? extMatch[1].toLowerCase() : info.resourceType === 'image' ? 'jpg' : 'mp4';
  const filePath = `${destBase}.${ext}`;
  fs.writeFileSync(filePath, buf);
  return { filePath, resourceType: info.resourceType, ext, bytes: buf.length };
}

async function probeVideo(filePath) {
  try {
    const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height', '-of', 'json', filePath]);
    const stream = JSON.parse(stdout).streams?.[0];
    return stream ? { codec: stream.codec_name, width: stream.width, height: stream.height } : null;
  } catch {
    return null;
  }
}

let h264EncoderCache = null;
async function pickH264Encoder() {
  if (h264EncoderCache) return h264EncoderCache;
  try {
    const { stdout } = await execFileP('ffmpeg', ['-hide_banner', '-encoders']);
    h264EncoderCache = /libx264/.test(stdout) ? 'libx264' : /libopenh264/.test(stdout) ? 'libopenh264' : 'h264';
  } catch {
    h264EncoderCache = 'libx264';
  }
  return h264EncoderCache;
}

async function transcodeToH264(filePath, outPath) {
  // <=720p H.264/AAC MP4 with faststart so iOS can play the legacy HEVC/other-codec files
  const vf = "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2";
  const enc = await pickH264Encoder();
  const codecArgs = enc === 'libx264'
    ? ['-c:v', 'libx264', '-preset', 'fast', '-crf', '23']
    : enc === 'libopenh264'
      ? ['-c:v', 'libopenh264', '-b:v', '2500k', '-maxrate', '3000k', '-bufsize', '6000k']
      : ['-c:v', enc, '-b:v', '2500k'];
  await execFileP('ffmpeg', ['-y', '-i', filePath, '-vf', vf, ...codecArgs, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outPath]);
  return outPath;
}

async function extractPoster(videoPath, outPath, timeSec = 0.5) {
  try {
    await execFileP('ffmpeg', ['-y', '-ss', String(timeSec), '-i', videoPath, '-frames:v', '1', '-q:v', '3', outPath]);
    return fs.existsSync(outPath) && fs.statSync(outPath).size > 0 ? outPath : null;
  } catch {
    return null;
  }
}

async function uploadDownloaded(url, kind, collection, base) {
  const dl = await download(url, base);
  if (kind === 'image') return uploadImage(dl.filePath, `migrated/${collection}`);
  if (kind === 'audio') return uploadAudio(dl.filePath, `migrated/${collection}`);
  // kind === 'video'
  const codec = await probeVideo(dl.filePath);
  if (!codec) {
    // Cloudinary stores audio-only assets as "video" resources — send them to R2 as audio
    const audioPath = fs.existsSync(dl.filePath) ? dl.filePath : `${base}.mp3`;
    return uploadAudio(audioPath, `migrated/${collection}`);
  }
  let toUpload = dl.filePath;
  if (codec.codec !== 'h264' || codec.width > 1280 || codec.height > 720) {
    try {
      toUpload = await transcodeToH264(dl.filePath, `${base}-h264.mp4`);
    } catch (transcodeErr) {
      // Local ffmpeg may lack the source decoder (e.g. HEVC); let Cloudinary deliver H.264 instead.
      const h264Url = cloudinaryH264Url(url);
      if (!h264Url) throw transcodeErr;
      const h264Dl = await download(h264Url, `${base}-cdnh264`, { keepTransforms: true });
      const h264Codec = await probeVideo(h264Dl.filePath);
      if (!h264Codec || h264Codec.codec !== 'h264') throw transcodeErr;
      toUpload = h264Dl.filePath;
      console.log(`[backfill] local transcode unavailable (${transcodeErr.message.split('\n')[0].slice(0, 80)}), used Cloudinary H.264 delivery`);
      const posterOut = await extractPoster(toUpload, `${base}-poster.jpg`, 0.5);
      return uploadVideo(toUpload, `migrated/${collection}`, {
        posterBuffer: posterOut ? fs.readFileSync(posterOut) : undefined,
        posterMime: 'image/jpeg',
      });
    }
  }
  const posterPath = await extractPoster(toUpload, `${base}-poster.jpg`, 0.5);
  return uploadVideo(toUpload, `migrated/${collection}`, {
    posterBuffer: posterPath ? fs.readFileSync(posterPath) : undefined,
    posterMime: 'image/jpeg',
  });
}

// Migrate one stored URL and apply the returned Mongo update. makeUpdate(result) -> update doc or null.
async function migrateOne({ collection, docId, fieldPath, url, kind, makeUpdate }) {
  if (!isCloudinary(url)) { skipped += 1; return; }
  if (migrated >= LIMIT) return;
  const backupId = { collection, docId, path: fieldPath };
  const existing = await MediaMigrationBackup.findOne(backupId).lean();
  if (existing && !OVERWRITE) { skipped += 1; return; }
  console.log(`[backfill] ${collection} ${docId} ${fieldPath} (${kind}): ${url.slice(0, 100)}`);
  if (DRY_RUN) { migrated += 1; return; }
  const base = path.join(workDir, `${collection}-${docId}-${migrated}-${Date.now()}`);
  try {
    const result = await uploadDownloaded(url, kind, collection, base);
    const update = makeUpdate(result);
    if (update) await MODELS[collection].updateOne({ _id: docId }, update);
    await MediaMigrationBackup.updateOne(backupId, {
      $set: {
        ...backupId,
        oldUrl: url,
        newUrl: result.secure_url,
        newPublicId: result.publicId,
        newProvider: result.provider,
        newStorageKey: result.storageKey,
        newPosterUrl: result.posterUrl || null,
        newPosterPublicId: result.posterPublicId || null,
        newPosterStorageKey: result.posterStorageKey || null,
        migratedAt: new Date(),
      },
    }, { upsert: true });
    migrated += 1;
  } catch (err) {
    failed += 1;
    console.error(`[backfill] FAILED ${collection} ${docId} ${fieldPath}: ${err.message}`);
  } finally {
    const dir = path.dirname(base);
    const prefix = path.basename(base);
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith(prefix)) fs.rmSync(path.join(dir, f), { force: true });
    }
  }
}

async function runPosts() {
  const cursor = Post.find({ $or: [{ fileUrl: /cloudinary/ }, { 'media.url': /cloudinary/ }, { posterUrl: /cloudinary/ }] }).cursor();
  for await (const post of cursor) {
    if (isCloudinary(post.posterUrl)) {
      await migrateOne({
        collection: 'posts', docId: post._id, fieldPath: 'posterUrl', url: post.posterUrl, kind: 'image',
        makeUpdate: (r) => ({ $set: { posterUrl: r.secure_url, posterPublicId: r.publicId, posterStorageKey: r.storageKey } }),
      });
    }
    const media = Array.isArray(post.media) ? post.media : [];
    for (let i = 0; i < media.length; i += 1) {
      const item = media[i];
      if (!item) continue;
      if (isCloudinary(item.posterUrl)) {
        await migrateOne({
          collection: 'posts', docId: post._id, fieldPath: `media.${i}.posterUrl`, url: item.posterUrl, kind: 'image',
          makeUpdate: (r) => ({ $set: { [`media.${i}.posterUrl`]: r.secure_url, [`media.${i}.posterPublicId`]: r.publicId, [`media.${i}.posterStorageKey`]: r.storageKey } }),
        });
      }
      if (!isCloudinary(item.url)) continue;
      const isVideo = item.type === 'video';
      await migrateOne({
        collection: 'posts', docId: post._id, fieldPath: `media.${i}.url`, url: item.url, kind: isVideo ? 'video' : 'image',
        makeUpdate: (r) => {
          const set = {
            [`media.${i}.url`]: r.secure_url,
            [`media.${i}.publicId`]: r.publicId,
            [`media.${i}.provider`]: r.provider,
            [`media.${i}.storageKey`]: r.storageKey,
          };
          if (r.posterUrl) {
            set[`media.${i}.posterUrl`] = r.posterUrl;
            set[`media.${i}.posterPublicId`] = r.posterPublicId;
            set[`media.${i}.posterStorageKey`] = r.posterStorageKey;
          }
          if (post.fileUrl === item.url) {
            set.fileUrl = r.secure_url;
            set.filePublicId = r.publicId;
            set.provider = r.provider;
            set.storageKey = r.storageKey;
            if (post.type === 'video' && r.posterUrl) {
              set.posterUrl = r.posterUrl;
              set.posterPublicId = r.posterPublicId;
              set.posterStorageKey = r.posterStorageKey;
            }
          }
          return { $set: set };
        },
      });
    }
    if (media.length === 0 && isCloudinary(post.fileUrl)) {
      await migrateOne({
        collection: 'posts', docId: post._id, fieldPath: 'fileUrl', url: post.fileUrl, kind: post.type === 'video' ? 'video' : 'image',
        makeUpdate: (r) => ({
          $set: {
            fileUrl: r.secure_url, filePublicId: r.publicId, provider: r.provider, storageKey: r.storageKey,
            ...(r.posterUrl ? { posterUrl: r.posterUrl, posterPublicId: r.posterPublicId, posterStorageKey: r.posterStorageKey } : {}),
          },
        }),
      });
    }
  }
}

async function runStories() {
  for (const collection of ['stories', 'archivedStories']) {
    const cursor = MODELS[collection].find({ $or: [{ media: /cloudinary/ }, { audio: /cloudinary/ }] }).cursor();
    for await (const doc of cursor) {
      if (isCloudinary(doc.media)) {
        const isVideo = String(doc.mediaType || '').startsWith('video');
        await migrateOne({
          collection, docId: doc._id, fieldPath: 'media', url: doc.media, kind: isVideo ? 'video' : 'image',
          makeUpdate: (r) => ({
            $set: {
              media: r.secure_url, mediaPublicId: r.publicId, mediaProvider: r.provider, mediaStorageKey: r.storageKey,
              ...(r.posterUrl ? { posterUrl: r.posterUrl, posterStorageKey: r.posterStorageKey } : {}),
            },
          }),
        });
      }
      if (isCloudinary(doc.audio)) {
        await migrateOne({
          collection, docId: doc._id, fieldPath: 'audio', url: doc.audio, kind: 'audio',
          makeUpdate: (r) => ({ $set: { audio: r.secure_url, audioPublicId: r.publicId, audioProvider: r.provider, audioStorageKey: r.storageKey } }),
        });
      }
    }
  }
}

async function runMessages() {
  for (const collection of ['messages', 'groupMessages']) {
    const cursor = MODELS[collection].find({ $or: [{ mediaUrl: /cloudinary/ }, { posterUrl: /cloudinary/ }] }).cursor();
    for await (const doc of cursor) {
      if (!isCloudinary(doc.mediaUrl)) continue;
      const kind = doc.mediaType === 'video' ? 'video' : doc.mediaType === 'audio' ? 'audio' : 'image';
      await migrateOne({
        collection, docId: doc._id, fieldPath: 'mediaUrl', url: doc.mediaUrl, kind,
        makeUpdate: (r) => ({
          $set: {
            mediaUrl: r.secure_url, mediaProvider: r.provider, mediaStorageKey: r.storageKey,
            ...(r.posterUrl ? { posterUrl: r.posterUrl, posterStorageKey: r.posterStorageKey } : {}),
          },
        }),
      });
    }
  }
}

async function runUsers() {
  const cursor = User.find({ profilePicture: /cloudinary/ }).select('_id profilePicture').cursor();
  for await (const user of cursor) {
    await migrateOne({
      collection: 'users', docId: user._id, fieldPath: 'profilePicture', url: user.profilePicture, kind: 'image',
      makeUpdate: (r) => ({ $set: { profilePicture: r.secure_url, profilePicturePublicId: r.publicId, profilePictureProvider: r.provider, profilePictureStorageKey: r.storageKey } }),
    });
  }
}

async function runHighlights() {
  const cursor = Highlight.find({ $or: [{ coverUrl: /cloudinary/ }, { 'items.media': /cloudinary/ }] }).cursor();
  for await (const hl of cursor) {
    if (isCloudinary(hl.coverUrl)) {
      await migrateOne({
        collection: 'highlights', docId: hl._id, fieldPath: 'coverUrl', url: hl.coverUrl, kind: 'image',
        makeUpdate: (r) => ({ $set: { coverUrl: r.secure_url, coverProvider: r.provider, coverStorageKey: r.storageKey } }),
      });
    }
    for (let i = 0; i < (hl.items || []).length; i += 1) {
      const item = hl.items[i];
      if (!isCloudinary(item?.media)) continue;
      await migrateOne({
        collection: 'highlights', docId: hl._id, fieldPath: `items.${i}.media`, url: item.media, kind: item.mediaType === 'video' ? 'video' : 'image',
        makeUpdate: (r) => ({
          $set: {
            [`items.${i}.media`]: r.secure_url, [`items.${i}.provider`]: r.provider, [`items.${i}.storageKey`]: r.storageKey,
            ...(r.posterUrl ? { [`items.${i}.posterUrl`]: r.posterUrl, [`items.${i}.posterStorageKey`]: r.posterStorageKey } : {}),
          },
        }),
      });
    }
  }
}

async function runStoryMusic() {
  const cursor = StoryMusic.find({ $or: [{ media: /cloudinary/ }, { image: /cloudinary/ }] }).cursor();
  for await (const m of cursor) {
    if (isCloudinary(m.image)) {
      await migrateOne({
        collection: 'storyMusic', docId: m._id, fieldPath: 'image', url: m.image, kind: 'image',
        makeUpdate: (r) => ({ $set: { image: r.secure_url, imageProvider: r.provider, imageStorageKey: r.storageKey } }),
      });
    }
    if (isCloudinary(m.media)) {
      await migrateOne({
        collection: 'storyMusic', docId: m._id, fieldPath: 'media', url: m.media, kind: 'audio',
        makeUpdate: (r) => ({ $set: { media: r.secure_url, mediaPublicId: r.publicId, mediaProvider: r.provider, mediaStorageKey: r.storageKey } }),
      });
    }
  }
}

async function runVirtual() {
  const file = path.join(repoRoot, 'packages/common/helper/realVirtualVideos.js');
  let src = fs.readFileSync(file, 'utf8');
  const urls = [...new Set(src.match(/https:\/\/res\.cloudinary\.com[^"']+/g) || [])];
  console.log(`[backfill] virtual: ${urls.length} URLs in ${file}`);
  for (const url of urls) {
    if (migrated >= LIMIT) break;
    if (DRY_RUN) { migrated += 1; continue; }
    const base = path.join(workDir, `virtual-${migrated}-${Date.now()}`);
    try {
      const result = await uploadDownloaded(url, 'video', 'virtualReels', base);
      src = src.split(url).join(result.secure_url);
      migrated += 1;
    } catch (err) {
      failed += 1;
      console.error(`[backfill] FAILED virtual ${url}: ${err.message}`);
    } finally {
      const prefix = path.basename(base);
      for (const f of fs.readdirSync(workDir)) {
        if (f.startsWith(prefix)) fs.rmSync(path.join(workDir, f), { force: true });
      }
    }
  }
  if (!DRY_RUN && src !== fs.readFileSync(file, 'utf8')) fs.writeFileSync(file, src);
}

async function verifyRemaining() {
  let remaining = 0;
  const queries = {
    posts: { $or: [{ fileUrl: /cloudinary/ }, { 'media.url': /cloudinary/ }, { posterUrl: /cloudinary/ }] },
    stories: { $or: [{ media: /cloudinary/ }, { audio: /cloudinary/ }] },
    archivedStories: { $or: [{ media: /cloudinary/ }, { audio: /cloudinary/ }] },
    messages: { mediaUrl: /cloudinary/ },
    groupMessages: { mediaUrl: /cloudinary/ },
    users: { profilePicture: /cloudinary/ },
    highlights: { $or: [{ coverUrl: /cloudinary/ }, { 'items.media': /cloudinary/ }] },
    storyMusic: { $or: [{ media: /cloudinary/ }, { image: /cloudinary/ }] },
  };
  for (const [name, filter] of Object.entries(queries)) {
    const n = await MODELS[name].countDocuments(filter);
    if (n) { remaining += n; console.log(`  ${name}: ${n} docs still on Cloudinary`); }
  }
  const virt = (fs.readFileSync(path.join(repoRoot, 'packages/common/helper/realVirtualVideos.js'), 'utf8').match(/res\.cloudinary\.com/g) || []).length;
  if (virt) { remaining += virt; console.log(`  realVirtualVideos.js: ${virt} URLs`); }
  const backups = await MediaMigrationBackup.countDocuments();
  console.log(`[backfill] verify: ${remaining ? `STILL ${remaining} Cloudinary references` : 'no Cloudinary references found'}; backups=${backups}`);
  return remaining;
}

function restorePatch(b, oldUrl, oldPublicId) {
  const set = { [b.path]: oldUrl };
  const mediaMatch = /^media\.(\d+)\.url$/.exec(b.path);
  const itemMatch = /^items\.(\d+)\.media$/.exec(b.path);
  if (mediaMatch) {
    const p = `media.${mediaMatch[1]}`;
    Object.assign(set, { [`${p}.provider`]: null, [`${p}.storageKey`]: null, [`${p}.publicId`]: oldPublicId });
  } else if (itemMatch) {
    const p = `items.${itemMatch[1]}`;
    Object.assign(set, { [`${p}.provider`]: null, [`${p}.storageKey`]: null });
  } else if (b.path === 'fileUrl') {
    Object.assign(set, { provider: null, storageKey: null, filePublicId: oldPublicId });
  } else if (b.path === 'media') {
    Object.assign(set, { mediaProvider: null, mediaStorageKey: null, mediaPublicId: oldPublicId });
  } else if (b.path === 'audio') {
    Object.assign(set, { audioProvider: null, audioStorageKey: null, audioPublicId: oldPublicId });
  } else if (b.path === 'mediaUrl') {
    Object.assign(set, { mediaProvider: null, mediaStorageKey: null });
  } else if (b.path === 'profilePicture') {
    Object.assign(set, { profilePictureProvider: null, profilePictureStorageKey: null, profilePicturePublicId: oldPublicId });
  } else if (b.path === 'coverUrl') {
    Object.assign(set, { coverProvider: null, coverStorageKey: null });
  }
  return set;
}

async function rollback() {
  const backups = await MediaMigrationBackup.find({}).lean();
  console.log(`[backfill] rollback: ${backups.length} entries`);
  for (const b of backups) {
    const Model = MODELS[b.collection];
    if (!Model) continue;
    const doc = await Model.findById(b.docId).lean();
    if (!doc) continue;
    const current = b.path.split('.').reduce((o, k) => (o == null ? o : o[k]), doc);
    if (current !== b.newUrl) { console.log(`  skip ${b.collection} ${b.docId} ${b.path} (changed since migration)`); continue; }
    if (DRY_RUN) { console.log(`  would restore ${b.collection} ${b.docId} ${b.path}`); continue; }
    await Model.updateOne({ _id: b.docId }, { $set: restorePatch(b, b.oldUrl, b.oldPublicId) });
    if (b.newStorageKey) {
      try {
        await deleteMedia({ provider: b.newProvider, storageKey: b.newStorageKey, publicId: b.newPublicId, url: b.newUrl, resourceType: 'image' });
        if (b.newPosterStorageKey) await deleteMedia({ provider: 'imagekit', storageKey: b.newPosterStorageKey, url: b.newPosterUrl });
      } catch (err) { console.warn(`  rollback delete failed: ${err.message}`); }
    }
  }
  console.log('[backfill] rollback complete');
}

async function main() {
  if (!process.env.MONGODB_URI) {
    for (const f of ['.env.local', '.env']) {
      const p = path.join(gatewayDir, f);
      if (!fs.existsSync(p)) continue;
      for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
        const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
        if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  }
  if (!process.env.MONGODB_URI) throw new Error('Thiếu MONGODB_URI');
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    if (ROLLBACK) { await rollback(); return; }
    if (VERIFY) { const r = await verifyRemaining(); process.exitCode = r ? 2 : 0; return; }
    const pools = getPools();
    console.log(`[backfill] pools: imagekit=${pools.imagekit.length}, r2=${pools.r2.length}; dryRun=${DRY_RUN}; limit=${LIMIT}`);
    if (!DRY_RUN && pools.imagekit.length + pools.r2.length === 0) throw new Error('Chưa cấu hình kho ImageKit/R2 nào');
    const steps = {
      posts: runPosts, stories: runStories, messages: runMessages, users: runUsers,
      highlights: runHighlights, music: runStoryMusic, virtual: runVirtual,
    };
    for (const [name, fn] of Object.entries(steps)) {
      if (ONLY && ONLY !== name) continue;
      console.log(`[backfill] == ${name}`);
      await fn();
      if (migrated >= LIMIT) break;
    }
    console.log(`[backfill] finished: migrated=${migrated} skipped=${skipped} failed=${failed}`);
  } finally {
    await mongoose.disconnect();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  main().catch((err) => { console.error('[backfill] fatal:', err); process.exitCode = 1; });
}
