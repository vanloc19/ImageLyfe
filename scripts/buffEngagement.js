// Give every stored post large like, comment and reply counts (the feed generates the comments from these numbers).
//   node scripts/buffEngagement.js [--apply]
// Dry run by default. Never lowers an existing buffed value; old values are backed up outside the repo.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Post } from '@imagelyfe/db';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, 'env/backend/.env'), quiet: true });
const apply = process.argv.includes('--apply');

// Log-uniform, so 1k posts are as common as 10k ones and 100k stays rare.
const likesFor = () => Math.round(1000 * 100 ** Math.random());
const between = (low, high) => low + Math.random() * (high - low);

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
const posts = await Post.find().select('buffedLikes buffedCommentCount buffedReplyCount').lean();
const updates = posts.map((post) => {
  const likes = Math.max(likesFor(), post.buffedLikes || 0);
  const comments = Math.max(Math.round(likes * between(0.08, 0.15)), post.buffedCommentCount || 0);
  const replies = Math.max(Math.round(comments * between(0.4, 0.7)), post.buffedReplyCount || 0);
  return { _id: post._id, buffedLikes: likes, buffedCommentCount: comments, buffedReplyCount: replies };
});
console.log('posts', posts.length, updates.slice(0, 3));

if (apply && posts.length) {
  const backup = path.join(os.homedir(), `engagement-backup-${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify(posts));
  console.log(`backup written to ${backup}`);
  const result = await Post.bulkWrite(
    updates.map(({ _id, ...set }) => ({ updateOne: { filter: { _id }, update: { $set: set }, timestamps: false } })),
  );
  console.log('updated', result.modifiedCount);
}
await mongoose.disconnect();
