// Migrate legacy virtual post IDs (`vpost_*`) stored in MongoDB to the public 24-hex IDs.
// Default is DRY RUN. Pass --apply to write. Idempotent: already-migrated rows are skipped.
//
//   node scripts/migrateVirtualPostIds.js            # dry-run, prints counts + mapping sample
//   node scripts/migrateVirtualPostIds.js --apply    # write backup mapping then update DB refs
//
// Backup mapping is written to temp/seo-quality/backups/vpost-id-migration-<timestamp>.json
// (plus a stable latest copy). Only references to virtual post IDs are touched:
//   - comments.post (string legacy ID)
//   - comments.parentId (seed comment IDs `vcmt_<vpost...>_<n>[_r<k>]`)
//   - virtualinteractions.targetId (targetType "post")
//   - virtualinteractions.targetId (targetType "comment" whose seed ID embeds a vpost)
//   - users.savedPosts entries that are legacy vpost IDs
// Likes/comments/media/other collections are untouched (nothing is deleted).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import {
  LEGACY_VIRTUAL_POST_PREFIX,
  toVirtualPostPublicId,
} from '../packages/common/helper/virtualPostIds.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(repoRoot, 'apps/gateway/.env'), quiet: true });

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');

const BACKUP_DIR = path.join(repoRoot, 'temp', 'seo-quality', 'backups');

export function mapStoredId(id) {
  if (typeof id !== 'string') return id;
  if (id.startsWith(LEGACY_VIRTUAL_POST_PREFIX)) {
    return toVirtualPostPublicId(id);
  }
  // Seed comment id: vcmt_<postId>_<index>[_r<reply>]
  if (id.startsWith('vcmt_')) {
    const m = /^vcmt_(vpost_.+?)_(\d+)(_r\d+)?$/.exec(id);
    if (m) {
      return `vcmt_${toVirtualPostPublicId(m[1])}_${m[2]}${m[3] || ''}`;
    }
  }
  return id;
}

async function run() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;

  const commentsCol = db.collection('comments');
  const viCol = db.collection('virtualinteractions');
  const usersCol = db.collection('users');

  // ---- comments: post (string) ----
  const legacyPostComments = await commentsCol
    .find({ post: { $type: 'string', $regex: `^${LEGACY_VIRTUAL_POST_PREFIX}` } })
    .project({ _id: 1, post: 1 })
    .toArray();

  // ---- comments: parentId seed vcmt_vpost_* ----
  const legacyParentComments = await commentsCol
    .find({ parentId: { $type: 'string', $regex: `^vcmt_${LEGACY_VIRTUAL_POST_PREFIX}` } })
    .project({ _id: 1, parentId: 1 })
    .toArray();

  // ---- virtualinteractions: post / comment ----
  const legacyViPost = await viCol
    .find({ targetType: 'post', targetId: { $type: 'string', $regex: `^${LEGACY_VIRTUAL_POST_PREFIX}` } })
    .project({ _id: 1, targetType: 1, targetId: 1 })
    .toArray();
  const legacyViComment = await viCol
    .find({ targetType: 'comment', targetId: { $type: 'string', $regex: `^vcmt_${LEGACY_VIRTUAL_POST_PREFIX}` } })
    .project({ _id: 1, targetType: 1, targetId: 1 })
    .toArray();

  // ---- users.savedPosts ----
  const usersWithLegacySaved = await usersCol
    .find({ savedPosts: { $elemMatch: { $regex: `^${LEGACY_VIRTUAL_POST_PREFIX}` } } })
    .project({ _id: 1, username: 1, savedPosts: 1 })
    .toArray();

  const mapping = new Map();
  const record = (oldId) => {
    if (!mapping.has(oldId)) mapping.set(oldId, mapStoredId(oldId));
  };
  for (const c of legacyPostComments) record(c.post);
  for (const c of legacyParentComments) record(c.parentId);
  for (const v of legacyViPost) record(v.targetId);
  for (const v of legacyViComment) record(v.targetId);
  for (const u of usersWithLegacySaved) {
    for (const id of u.savedPosts || []) {
      if (typeof id === 'string' && id.startsWith(LEGACY_VIRTUAL_POST_PREFIX)) record(id);
    }
  }

  const summary = {
    mode: APPLY ? 'APPLY' : 'DRY_RUN',
    db: db.databaseName,
    commentsPost: legacyPostComments.length,
    commentsParentId: legacyParentComments.length,
    virtualInteractionsPost: legacyViPost.length,
    virtualInteractionsComment: legacyViComment.length,
    usersSavedPosts: usersWithLegacySaved.reduce(
      (acc, u) => acc + (u.savedPosts || []).filter((x) => typeof x === 'string' && x.startsWith(LEGACY_VIRTUAL_POST_PREFIX)).length,
      0
    ),
    uniqueLegacyIds: mapping.size,
    mappingSample: [...mapping.entries()].slice(0, 5).map(([oldId, newId]) => ({
      oldId,
      newId,
    })),
  };
  console.log(JSON.stringify(summary, null, 2));

  if (!APPLY) {
    console.log('\nDry-run only. Re-run with --apply to write the migration.');
    await mongoose.disconnect();
    return;
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(BACKUP_DIR, `vpost-id-migration-${stamp}.json`);
  fs.writeFileSync(
    backupPath,
    JSON.stringify({ createdAt: new Date().toISOString(), summary, mapping: Object.fromEntries(mapping) }, null, 2)
  );
  fs.writeFileSync(path.join(BACKUP_DIR, 'vpost-id-migration-latest.json'), JSON.stringify(Object.fromEntries(mapping), null, 2));

  let updatedCommentsPost = 0;
  for (const c of legacyPostComments) {
    const res = await commentsCol.updateOne({ _id: c._id, post: c.post }, { $set: { post: mapStoredId(c.post) } });
    updatedCommentsPost += res.modifiedCount;
  }
  let updatedCommentsParent = 0;
  for (const c of legacyParentComments) {
    const res = await commentsCol.updateOne({ _id: c._id, parentId: c.parentId }, { $set: { parentId: mapStoredId(c.parentId) } });
    updatedCommentsParent += res.modifiedCount;
  }
  let updatedViPost = 0;
  for (const v of legacyViPost) {
    const newId = mapStoredId(v.targetId);
    const res = await viCol.updateOne({ _id: v._id }, { $set: { targetId: newId } });
    updatedViPost += res.modifiedCount;
  }
  let updatedViComment = 0;
  for (const v of legacyViComment) {
    const res = await viCol.updateOne({ _id: v._id }, { $set: { targetId: mapStoredId(v.targetId) } });
    updatedViComment += res.modifiedCount;
  }
  let updatedUsers = 0;
  for (const u of usersWithLegacySaved) {
    const next = (u.savedPosts || []).map((id) =>
      typeof id === 'string' && id.startsWith(LEGACY_VIRTUAL_POST_PREFIX) ? mapStoredId(id) : id
    );
    const deduped = [...new Set(next)];
    const res = await usersCol.updateOne({ _id: u._id }, { $set: { savedPosts: deduped } });
    updatedUsers += res.modifiedCount;
  }

  console.log('\nApplied updates:', JSON.stringify({
    backupPath: path.relative(repoRoot, backupPath),
    updatedCommentsPost,
    updatedCommentsParent,
    updatedViPost,
    updatedViComment,
    updatedUsers,
  }, null, 2));
  await mongoose.disconnect();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
