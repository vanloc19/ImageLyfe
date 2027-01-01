// Replace the music catalogue with a local library (folders of audio.*, cover.*, info.json).
//   node scripts/importMusicLibrary.js [dir] [--dry-run] [--replace]
// Re-runnable: tracks already imported are skipped. --replace also repoints posts and stories, then removes every track not in _index.json.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { StoryMusic, Story, ArchivedStorie, Post } from '@imagelyfe/db';
import { uploadAudio, deleteMedia } from '@imagelyfe/media';

const LIBRARY = 'music-library';
const DEFAULT_COVER = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=300&q=80';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, 'env/backend/.env'), quiet: true });

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const replace = args.includes('--replace');
const dir = args.find((a) => !a.startsWith('--')) || path.join(os.homedir(), 'music');

const { tracks } = JSON.parse(fs.readFileSync(path.join(dir, '_index.json'), 'utf8'));
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
await StoryMusic.init();

// uploadAudio removes its input file, so always hand it a temporary copy.
async function upload(relative, folder) {
  const tmp = path.join(os.tmpdir(), `music-${process.pid}-${relative.replace(/\//g, '-')}`);
  fs.copyFileSync(path.join(dir, relative), tmp);
  return uploadAudio(tmp, folder);
}

const done = new Set(
  (await StoryMusic.find({ uploader: LIBRARY }).select('clientRequestId').lean()).map((m) => m.clientRequestId),
);
const queue = tracks.filter((t) => t.audio && !done.has(`lib:${t.id}`));
console.log(`library ${tracks.length}, imported ${done.size}, pending ${queue.length}`);

let ok = 0;
let failed = 0;
if (!dryRun) {
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < queue.length) {
      const t = queue[next++];
      try {
        const audio = await upload(t.audio, 'story-music');
        const cover = t.cover ? await upload(t.cover, 'story-music/covers') : null;
        await StoryMusic.create({
          uploader: LIBRARY,
          clientRequestId: `lib:${t.id}`,
          author: t.author || t.artist || 'Không rõ',
          nameMusic: t.title || 'Âm thanh gốc',
          image: cover?.secure_url || DEFAULT_COVER,
          imageProvider: cover?.provider || null,
          imageStorageKey: cover?.storageKey || null,
          media: audio.secure_url,
          mediaPublicId: audio.publicId,
          mediaProvider: audio.provider,
          mediaStorageKey: audio.storageKey,
          duration: t.durationSec || Math.round((t.durationMs || 0) / 1000) || null,
        });
        ok += 1;
        if (ok % 100 === 0) console.log(`imported ${ok}/${queue.length}`);
      } catch (error) {
        failed += 1;
        console.error(`failed ${t.id}: ${error.message}`);
      }
    }
  }));
  console.log(`imported ${ok}, failed ${failed}`);
}

if (replace && failed === 0 && !dryRun) {
  // The new catalogue is exactly what _index.json lists; everything else is old, including earlier imports.
  const newIds = new Set(tracks.map((t) => `lib:${t.id}`));
  const all = await StoryMusic.find().sort({ clientRequestId: 1 }).lean();
  const isNew = (m) => m.uploader === LIBRARY && newIds.has(m.clientRequestId);
  const fresh = all.filter(isNew);
  const old = all.filter((m) => !isNew(m));
  if (!fresh.length) throw new Error('New library is empty, keeping the old catalogue.');
  const oldUrls = old.map((m) => m.media);
  const staleKeys = new Set(old.flatMap((m) => [m.mediaStorageKey, m.imageStorageKey]).filter(Boolean));

  // Same title and author if the new library has it, otherwise a stable pick that is long enough.
  const same = (m) => `${m.nameMusic}|${m.author}`.toLowerCase();
  const byName = new Map(fresh.map((m) => [same(m), m]));
  const replacementFor = (id, current, need) => {
    const match = current && byName.get(same(current));
    if (match) return match;
    const pool = fresh.filter((m) => (m.duration || 0) >= need);
    const list = pool.length ? pool : fresh;
    return list[parseInt(String(id).slice(-6), 16) % list.length];
  };

  // Keep what is about to change, outside the repo, before touching anything.
  const posts = await Post.find({ 'music.url': { $in: oldUrls } }).select('music').lean();
  const backup = path.join(os.homedir(), `music-backup-${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify({
    tracks: old,
    posts,
    stories: await Story.find({ audio: { $in: oldUrls } }).lean(),
    archived: await ArchivedStorie.find({ audio: { $in: oldUrls } }).lean(),
  }));
  console.log(`backup written to ${backup}`);

  for (const post of posts) {
    const track = replacementFor(post._id, post.music, 0);
    await Post.updateOne({ _id: post._id }, {
      $set: { music: { nameMusic: track.nameMusic, author: track.author, image: track.image, url: track.media, duration: track.duration } },
    });
  }
  console.log(`Post: ${posts.length} posts repointed`);

  for (const Model of [Story, ArchivedStorie]) {
    const stories = await Model.find({ audio: { $in: oldUrls } }).lean();
    let updated = 0;
    for (const story of stories) {
      const track = replacementFor(story._id, story.musicInfo, Number(story.audioDuration) || 0);
      if (!dryRun) {
        await Model.updateOne({ _id: story._id }, {
          $set: {
            audio: track.media,
            audioPublicId: track.mediaPublicId,
            audioProvider: track.mediaProvider,
            audioStorageKey: track.mediaStorageKey,
            audioStart: 0,
            musicInfo: { nameMusic: track.nameMusic, author: track.author, image: track.image },
          },
        });
      }
      updated += 1;
    }
    console.log(`${Model.modelName}: ${updated} stories repointed`);
  }

  console.log(`removing ${old.length} old tracks`);
  if (!dryRun) {
    await StoryMusic.deleteMany({ _id: { $in: old.map((m) => m._id) } });
    let removed = 0;
    for (const key of staleKeys) {
      const url = old.find((m) => m.mediaStorageKey === key)?.media;
      const used = (url && (await Post.exists({ 'music.url': url })))
        || (await Story.exists({ audioStorageKey: key }))
        || (await ArchivedStorie.exists({ audioStorageKey: key }))
        || (await StoryMusic.exists({ $or: [{ mediaStorageKey: key }, { imageStorageKey: key }] }));
      if (used) continue;
      try {
        await deleteMedia({ storageKey: key });
        removed += 1;
      } catch (error) {
        console.error(`could not delete ${key}: ${error.message}`);
      }
    }
    console.log(`deleted ${removed} old files`);
  }
}

await mongoose.disconnect();
