// Replace the music catalogue with a local library (folders of audio.*, cover.*, info.json).
//   node scripts/importMusicLibrary.js [dir] [--dry-run] [--replace]
// Re-runnable: tracks already imported are skipped. --replace also repoints stories and removes the old catalogue.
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
          author: t.author || 'Không rõ',
          nameMusic: t.title || 'Âm thanh gốc',
          image: cover?.secure_url || DEFAULT_COVER,
          imageProvider: cover?.provider || null,
          imageStorageKey: cover?.storageKey || null,
          media: audio.secure_url,
          mediaPublicId: audio.publicId,
          mediaProvider: audio.provider,
          mediaStorageKey: audio.storageKey,
          duration: t.durationSec || null,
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
  const fresh = await StoryMusic.find({ uploader: LIBRARY }).sort({ clientRequestId: 1 }).lean();
  const old = await StoryMusic.find({ uploader: { $ne: LIBRARY } }).lean();
  if (!fresh.length) throw new Error('New library is empty, keeping the old catalogue.');
  const freshUrls = new Set(fresh.map((m) => m.media));
  const staleKeys = new Set(old.map((m) => m.mediaStorageKey).filter(Boolean));

  for (const Model of [Story, ArchivedStorie]) {
    const stories = await Model.find({ 'musicInfo.nameMusic': { $ne: null } }).lean();
    let updated = 0;
    for (const story of stories) {
      if (freshUrls.has(story.audio)) continue;
      const need = Number(story.audioDuration) || 0;
      const pool = fresh.filter((m) => (m.duration || 0) >= need);
      const list = pool.length ? pool : fresh;
      const track = list[parseInt(String(story._id).slice(-6), 16) % list.length];
      if (story.audioStorageKey) staleKeys.add(story.audioStorageKey);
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
        || (await StoryMusic.exists({ mediaStorageKey: key }));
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
