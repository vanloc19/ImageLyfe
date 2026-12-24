// Virtual content realism audit + DB profile sync script.
//
//   node scripts/auditVirtualContent.js            # DRY RUN (default): report only, no DB writes
//   node scripts/auditVirtualContent.js --apply    # write persona bios to DB virtual user docs
//   node scripts/auditVirtualContent.js --json     # machine-readable summary
//
// Scope:
// - Virtual code-generated content (@imagelyfe/common): VIRTUAL_USERS / EXTENDED_USERS bios,
//   VIRTUAL_HOME_FEED + VIRTUAL_REELS_FEED captions, per-post seed comments.
// - DB: only users whose email ends with @virtual.ig.local (or isFake/isVirtual true).
//   Real users, real posts and real comments are never read for writes and never modified.
// Idempotent: compares normalized values and skips rows already matching.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import {
  VIRTUAL_USERS,
  EXTENDED_USERS,
  VIRTUAL_HOME_FEED,
  VIRTUAL_REELS_FEED,
  getSeedCommentsForPost,
  normalizeCaptionKey,
} from '@imagelyfe/common';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(repoRoot, 'apps/gateway/.env'), quiet: true });

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const JSON_OUT = args.includes('--json');
const LOG_DIR = path.join(repoRoot, 'temp', 'seo-quality', 'logs');

function dupReport(values, { minCount = 2, threshold = 1 } = {}) {
  const counts = new Map();
  for (const raw of values) {
    const key = normalizeCaptionKey(raw);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const groups = [...counts.entries()].filter(([, n]) => n >= minCount);
  return {
    total: values.length,
    unique: counts.size,
    dupGroups: groups.length,
    maxRepeat: counts.size ? Math.max(...counts.values()) : 0,
    duplicateShare: values.length
      ? Number(
          (
            ([...counts.values()].filter((n) => n > threshold).reduce((a, n) => a + n, 0) /
              values.length) *
            100
          ).toFixed(2)
        )
      : 0,
  };
}

function openingReport(captions) {
  const counts = new Map();
  for (const c of captions) {
    const words = normalizeCaptionKey(c).split(' ').slice(0, 3).join(' ');
    if (!words) continue;
    counts.set(words, (counts.get(words) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return {
    uniqueOpenings: counts.size,
    topOpenings: top.map(([opening, count]) => ({ opening, count })),
    maxOpeningRepeat: top.length ? top[0][1] : 0,
  };
}

async function connectDb() {
  if (mongoose.connection.readyState === 1) return mongoose.connection.db;
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  return mongoose.connection.db;
}

async function run() {
  // ---- Code-generated virtual users/posts/comments ----
  const virtualUsers = [...VIRTUAL_USERS, ...EXTENDED_USERS];
  const usersWithDbDoc = VIRTUAL_USERS;
  const feedPosts = new Map();
  for (const p of [...VIRTUAL_HOME_FEED, ...VIRTUAL_REELS_FEED]) feedPosts.set(p._id, p);
  const posts = [...feedPosts.values()];

  const captions = posts.map((p) => p.caption || '');
  const captionStats = dupReport(captions);
  const openings = openingReport(captions);
  const bioStats = dupReport(virtualUsers.map((u) => u.bio || ''));
  const bioLengths = virtualUsers.map((u) => (u.bio || '').length);
  const bioLengthDistribution = {
    min: Math.min(...bioLengths),
    max: Math.max(...bioLengths),
    distinctLengths: new Set(bioLengths).size,
  };

  const commentTexts = [];
  const perPostCommentCounts = [];
  let postsWithDuplicateComment = 0;
  for (const post of posts) {
    const { seedComments } = getSeedCommentsForPost(post._id, post);
    perPostCommentCounts.push(seedComments.length);
    const seen = new Set();
    let hasDup = false;
    for (const c of seedComments) {
      commentTexts.push(c.text || '');
      const key = normalizeCaptionKey(c.text);
      if (seen.has(key)) hasDup = true;
      seen.add(key);
    }
    if (hasDup) postsWithDuplicateComment++;
  }
  const commentStats = dupReport(commentTexts);
  commentStats.postsWithDuplicateComment = postsWithDuplicateComment;
  commentStats.countPerPost = {
    min: Math.min(...perPostCommentCounts),
    max: Math.max(...perPostCommentCounts),
    avg: Number((perPostCommentCounts.reduce((a, b) => a + b, 0) / Math.max(1, perPostCommentCounts.length)).toFixed(2)),
    distinctCounts: new Set(perPostCommentCounts).size,
  };

  // Comment/like correlation: average comment count by like bucket.
  const buckets = { low: [], mid: [], high: [], viral: [] };
  for (const post of posts) {
    const likes = post.baseLikes || 0;
    const count = perPostCommentCounts[posts.indexOf(post)];
    if (likes < 100) buckets.low.push(count);
    else if (likes < 350) buckets.mid.push(count);
    else if (likes < 1200) buckets.high.push(count);
    else buckets.viral.push(count);
  }
  const avg = (arr) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0);
  const likeCorrelation = {
    lowLikesAvgComments: avg(buckets.low),
    midLikesAvgComments: avg(buckets.mid),
    highLikesAvgComments: avg(buckets.high),
    viralLikesAvgComments: avg(buckets.viral),
  };

  const postHours = new Map();
  for (const p of posts) {
    const hour = new Date(new Date(p.createdAt).getTime() + 7 * 3600000).getUTCHours();
    postHours.set(hour, (postHours.get(hour) || 0) + 1);
  }
  const hourBuckets = {
    night_0_5: 0,
    morning_6_11: 0,
    afternoon_12_17: 0,
    evening_18_23: 0,
  };
  for (const [h, n] of postHours.entries()) {
    if (h <= 5) hourBuckets.night_0_5 += n;
    else if (h <= 11) hourBuckets.morning_6_11 += n;
    else if (h <= 17) hourBuckets.afternoon_12_17 += n;
    else hourBuckets.evening_18_23 += n;
  }
  const roundLikes = posts.filter((p) => p.baseLikes >= 20 && p.baseLikes % 10 === 0).length;

  // Weak personas (no media/video/caption quality) — candidates to exclude from sitemap.
  const weakPersonas = virtualUsers
    .filter((u) => !(u.bio || '').trim() || (u.bio || '').trim().length < 18)
    .map((u) => u.username);

  // ---- DB sync plan (virtual docs only) ----
  const db = await connectDb();
  const usersCol = db.collection('users');
  const virtualFilter = {
    $or: [
      { email: /@virtual\.ig\.local$/i },
      { isFake: true },
      { isVirtual: true },
    ],
  };
  const dbVirtualUsers = await usersCol
    .find(virtualFilter)
    .project({ _id: 1, username: 1, fullName: 1, bio: 1 })
    .toArray();
  const codeName = new Map(virtualUsers.map((u) => [u.username, u]));

  const changes = [];
  for (const doc of dbVirtualUsers) {
    const codeUser = codeName.get(doc.username);
    if (!codeUser) continue;
    const nextBio = String(codeUser.bio || '').trim();
    if (!nextBio || nextBio === String(doc.bio || '').trim()) continue;
    changes.push({
      _id: doc._id,
      username: doc.username,
      field: 'bio',
      from: doc.bio || '',
      to: nextBio,
    });
  }

  const summary = {
    mode: APPLY ? 'APPLY' : 'DRY_RUN',
    codeContent: {
      virtualUsers: virtualUsers.length,
      extendedUsers: EXTENDED_USERS.length,
      feedPosts: posts.length,
      videoReels: posts.filter((p) => p.type === 'video').length,
      captions: captionStats,
      captionOpenings: openings,
      bios: bioStats,
      bioLengthDistribution,
      comments: commentStats,
      likeCorrelation,
      postHoursVn: hourBuckets,
      roundLikeValues: roundLikes,
      weakPersonas: weakPersonas.length,
    },
    db: {
      virtualUserDocs: dbVirtualUsers.length,
      profilesToUpdate: changes.length,
      alreadyUpToDate: dbVirtualUsers.length - changes.length,
      changesSample: changes.slice(0, 5).map((c) => ({
        username: c.username,
        from: c.from.slice(0, 60),
        to: c.to.slice(0, 60),
      })),
    },
  };

  if (APPLY && changes.length > 0) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const logPath = path.join(LOG_DIR, `virtual-content-apply-${stamp}.json`);
    fs.writeFileSync(logPath, JSON.stringify({ createdAt: new Date().toISOString(), changes }, null, 2));
    let updated = 0;
    for (const change of changes) {
      const res = await usersCol.updateOne(
        { _id: change._id, $or: [{ email: /@virtual\.ig\.local$/i }, { isFake: true }, { isVirtual: true }] },
        { $set: { bio: change.to } }
      );
      updated += res.modifiedCount;
    }
    summary.applied = { updated, logPath: path.relative(repoRoot, logPath) };
  }

  if (JSON_OUT) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Virtual content audit (${summary.mode})`);
    console.log(`Users: ${summary.codeContent.virtualUsers} curated + ${summary.codeContent.extendedUsers} extended`);
    console.log(`Feed posts: ${summary.codeContent.feedPosts} (video reels: ${summary.codeContent.videoReels})`);
    console.log(`Captions: unique ${captionStats.unique}/${captionStats.total}, duplicate groups ${captionStats.dupGroups}, max repeat ${captionStats.maxRepeat}`);
    console.log(`Caption openings: unique ${openings.uniqueOpenings}, max repeat ${openings.maxOpeningRepeat}`);
    console.log(`Bios: unique ${bioStats.unique}/${bioStats.total}, duplicate groups ${bioStats.dupGroups}, length ${bioLengthDistribution.min}-${bioLengthDistribution.max} (${bioLengthDistribution.distinctLengths} distinct)`);
    console.log(`Comments: unique ${commentStats.unique}/${commentStats.total}, dup groups ${commentStats.dupGroups}, max repeat ${commentStats.maxRepeat}, per-post ${JSON.stringify(commentStats.countPerPost)}`);
    console.log(`Like/comment correlation: ${JSON.stringify(likeCorrelation)}`);
    console.log(`Post hours (VN) buckets: ${JSON.stringify(hourBuckets)}, round like values: ${roundLikes}`);
    console.log(`Weak personas flagged: ${weakPersonas.length}`);
    console.log(`DB virtual user docs: ${summary.db.virtualUserDocs}, bio updates ${summary.mode === 'APPLY' ? summary.applied?.updated ?? 0 : summary.db.profilesToUpdate} planned, ${summary.db.alreadyUpToDate} already up to date`);
    if (summary.db.changesSample.length) {
      console.log('Sample changes:');
      for (const c of summary.db.changesSample) console.log(`  @${c.username}: "${c.from}" -> "${c.to}"`);
    }
    if (summary.applied) console.log(`Applied log: ${summary.applied.logPath}`);
    if (!APPLY) console.log('\nDry-run only. Re-run with --apply to write persona bios to virtual user docs.');
  }

  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('Audit failed:', err);
  process.exit(1);
});
