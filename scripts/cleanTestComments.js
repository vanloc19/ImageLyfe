// Safe cleanup script for obvious dev/test spam comments stored in MongoDB.
//
//   node scripts/cleanTestComments.js            # DRY RUN (default): prints aggregate plan only, zero DB writes
//   node scripts/cleanTestComments.js --apply    # backs up affected rows to ~/comment-cleanup-backup-*.json, then deletes leaf test comments
//
// Safety rules:
// - Never deletes comments with child replies attached (keeps reply trees intact).
// - Never deletes emoji-only comments, normal short words ("ok", "hi", "haha", "xin chào", "alo"),
//   or genuine Vietnamese user comments.
// - Never prints emails, user IDs, tokens, or raw private content beyond normalized spam-pattern summaries.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { normalizeCaptionKey } from '@imagelyfe/common';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, 'env/backend/.env'), quiet: true });

const SAFE_SHORT_WORDS = new Set([
  'ok',
  'okay',
  'hi',
  'hey',
  'hello',
  'haha',
  'hehe',
  'hihi',
  'huhu',
  'wow',
  'nice',
  'cool',
  'xin chào',
  'alo',
  'hay',
  'đẹp',
  'chuẩn',
  'đỉnh',
  'ngon',
  'xinh',
  'yêu',
  'thích',
  'ổn',
  'tuyệt',
  'cảm ơn',
]);

const EXACT_DEV_TEST_PHRASES = new Set([
  'test',
  'testing',
  'demo',
  'asd',
  'asdf',
  'qwe',
  'qwert',
  'qwerty',
  'zxc',
  'abc',
  'abcd',
  'đây là reply',
  'bình luận mới của tôi',
  'trả lời bình luận mới của tôi 2 2 2 2',
  'comment test',
  'test comment',
  'reply test',
]);

export function isObviousTestComment(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return true; // strictly empty/whitespace only (keeps emoji-only comments!)

  const withoutMention = trimmed.replace(/^@\S+\s+/, '').trim();
  if (!withoutMention) return false; // keep mention-only or media/sticker comment

  const key = normalizeCaptionKey(withoutMention);
  if (!key) return false; // emoji-only or symbol-only comments are kept

  if (SAFE_SHORT_WORDS.has(key)) return false;
  if (EXACT_DEV_TEST_PHRASES.has(key)) return true;

  // Pure digit spam: "1", "2", "123", "123123", "2222", "111111111"
  if (/^[0-9\s]+$/.test(key)) return true;
  // Single bare Latin letter: "a", "s", "d", "x"
  if (/^[a-z]$/i.test(key)) return true;
  // Repeated single character: "aa", "aaa", "aaaaaaa", "ssss"
  if (/^(.)\1{1,}$/i.test(key)) return true;
  // Simple keyboard/number mash repeated patterns: "123123", "ababab", "asdasd"
  if (/^([a-z0-9]{2,4})\1+$/i.test(key)) return true;
  // Explicit dev-test suffix like "test 123"
  if (/^test\s*\d+$/i.test(key)) return true;

  return false;
}

export function planCommentCleanup(comments) {
  const hasChildren = new Set();
  for (const c of comments) {
    if (c?.parentId) hasChildren.add(String(c.parentId));
  }

  const toDelete = [];
  const skippedWithChildren = [];
  const keptReal = [];
  const patternCounts = new Map();

  for (const c of comments) {
    if (!isObviousTestComment(c?.text)) {
      keptReal.push(c);
      continue;
    }
    const idStr = String(c._id);
    if (hasChildren.has(idStr)) {
      skippedWithChildren.push(c);
      continue;
    }
    toDelete.push(c);
    const trimmed = String(c?.text || '').replace(/^@\S+\s+/, '').trim();
    const label = !trimmed ? '<empty>' : normalizeCaptionKey(trimmed) || '<symbols>';
    patternCounts.set(label, (patternCounts.get(label) || 0) + 1);
  }

  const topPatterns = [...patternCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([pattern, count]) => ({ pattern, count }));

  return {
    total: comments.length,
    toDelete,
    skippedWithChildren,
    keptCount: keptReal.length,
    topPatterns,
  };
}

async function run() {
  const apply = process.argv.includes('--apply');
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI is not configured in env/backend/.env');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const col = db.collection('comments');
  const comments = await col
    .find({}, { projection: { _id: 1, post: 1, video: 1, story: 1, parentId: 1, text: 1, createdAt: 1, author: 1 } })
    .toArray();

  const plan = planCommentCleanup(comments);
  console.log(
    JSON.stringify(
      {
        mode: apply ? 'APPLY' : 'DRY_RUN',
        totalStoredComments: plan.total,
        toDeleteLeafTestComments: plan.toDelete.length,
        skippedTestCommentsWithReplies: plan.skippedWithChildren.length,
        keptNormalComments: plan.keptCount,
        topDeletePatterns: plan.topPatterns,
      },
      null,
      2
    )
  );

  if (apply && plan.toDelete.length > 0) {
    const backupPath = path.join(os.homedir(), `comment-cleanup-backup-${Date.now()}.json`);
    fs.writeFileSync(backupPath, JSON.stringify(plan.toDelete, null, 2));
    console.log(`Backup written outside repo: ${backupPath}`);
    const ids = plan.toDelete.map((c) => c._id);
    const result = await col.deleteMany({ _id: { $in: ids } });
    console.log(`Deleted: ${result.deletedCount}`);
  } else if (!apply) {
    console.log('\nDry-run only. Re-run with --apply to back up and delete leaf test comments.');
  }

  await mongoose.disconnect();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run().catch((err) => {
    console.error('Cleanup failed:', err);
    process.exit(1);
  });
}
