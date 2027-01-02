// Virtual content realism audit + DB profile sync script.
//
//   node scripts/auditVirtualContent.js                    # DRY RUN (default): report only, no DB writes
//   node scripts/auditVirtualContent.js --offline          # skip DB connection, audit generated content only
//   node scripts/auditVirtualContent.js --offline --strict # exit non-zero if any uniqueness/hygiene rule fails
//   node scripts/auditVirtualContent.js --apply            # write persona bios to explicitly flagged virtual user docs
//   node scripts/auditVirtualContent.js --json             # machine-readable summary
//
// Scope:
// - Code-generated virtual content (@imagelyfe/common): VIRTUAL_USERS / EXTENDED_USERS bios,
//   VIRTUAL_HOME_FEED + VIRTUAL_REELS_FEED captions, per-post seed comments and replies,
//   plus buffed real-post comment slices.
// - DB: only explicitly flagged demo users (isFake/isVirtual true), never selected by email.
//   Real users, real posts and real comments are never modified by this script.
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
  getSeedCommentsSliceForPost,
  normalizeCaptionKey,
} from '@imagelyfe/common';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(repoRoot, 'env/backend/.env'), quiet: true });

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const OFFLINE = args.includes('--offline');
const STRICT = args.includes('--strict');
const JSON_OUT = args.includes('--json');
const LOG_DIR = path.join(repoRoot, 'temp', 'seo-quality', 'logs');

const BAD_ORDER_RE = /thứ\s+(hai|ba|tư|năm|sáu|bảy)\s+(sáng|trưa|chiều|tối)/i;
const BAD_CASE_RE = /[.!?]\s+\p{Ll}/u;
const BAD_PUNCT_RE = /[?!]\s*(nha|nhé|ạ|đó|ghê|luôn|haha)\b|[.!?]{2,}|nhỉ ghê/i;
const NUM_SUFFIX_RE = /\(\d+\)$/;
const TPL_LEAK_RE = /\{\{/;
const MISMATCH_RE =
  /(uống\s+cơn\s+mưa|uống\s+ánh\s+nắng|trong\s+con\s+phố\s+ở\s+đâu.*phom|ghép\s+với\s+ánh\s+nắng)/i;

const BUFFED_REAL_POST_SAMPLES = [
  {
    name: 'coffee',
    postId: '111111111111111111111101',
    caption: 'Sáng sớm uống ly cà phê sữa đá ngắm mưa rơi bên cửa sổ',
    type: 'image',
  },
  {
    name: 'food',
    postId: '111111111111111111111102',
    caption: 'Cuối tuần tự nấu tô phở nóng cho cả nhà cùng ăn',
    type: 'image',
  },
  {
    name: 'travel',
    postId: '111111111111111111111103',
    caption: 'Chuyến đi Đà Lạt hai ngày săn mây và ngắm bình minh',
    type: 'image',
  },
  {
    name: 'work_hiring',
    postId: '111111111111111111111104',
    caption: 'Team mình đang tuyển dụng lập trình viên React và Nodejs, gửi CV nha',
    type: 'image',
  },
  {
    name: 'video',
    postId: '111111111111111111111105',
    caption: 'Quay nhanh đoạn clip dạo phố buổi chiều lúc trời mới tạnh mưa',
    type: 'video',
  },
  {
    name: 'general',
    postId: '111111111111111111111106',
    caption: 'Một ngày bình thường nhưng thấy khá thoải mái và nhẹ lòng',
    type: 'image',
  },
];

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

function checkTextHygiene(text, counters) {
  const s = String(text || '');
  if (TPL_LEAK_RE.test(s)) counters.templateLeaks++;
  if (NUM_SUFFIX_RE.test(s)) counters.numericSuffixes++;
  if (BAD_PUNCT_RE.test(s)) counters.badPunctuation++;
  if (BAD_CASE_RE.test(s)) counters.badCapitalization++;
  if (MISMATCH_RE.test(s)) counters.contextMismatches++;
}

export function runOfflineContentAudit() {
  const virtualUsers = [...VIRTUAL_USERS, ...EXTENDED_USERS];
  const feedPosts = new Map();
  for (const p of [...VIRTUAL_HOME_FEED, ...VIRTUAL_REELS_FEED]) feedPosts.set(p._id, p);
  const posts = [...feedPosts.values()];

  const captions = posts.map((p) => p.caption || '');
  const captionStats = dupReport(captions);
  const captionHygiene = {
    invertedTimeOrder: captions.filter((c) => BAD_ORDER_RE.test(c)).length,
    badCapitalization: captions.filter((c) => BAD_CASE_RE.test(c)).length,
  };
  const openings = openingReport(captions);
  const bioStats = dupReport(virtualUsers.map((u) => u.bio || ''));
  const bioLengths = virtualUsers.map((u) => (u.bio || '').length);
  const bioLengthDistribution = {
    min: Math.min(...bioLengths),
    max: Math.max(...bioLengths),
    distinctLengths: new Set(bioLengths).size,
  };

  const commentTexts = [];
  const replyTexts = [];
  const perPostCommentCounts = [];
  const hygiene = {
    templateLeaks: 0,
    numericSuffixes: 0,
    badPunctuation: 0,
    badCapitalization: 0,
    contextMismatches: 0,
  };
  let postsWithDuplicateComment = 0;
  let postsWithDuplicateReply = 0;

  for (const post of posts) {
    const { seedComments } = getSeedCommentsForPost(post._id, post);
    perPostCommentCounts.push(seedComments.length);
    const seenC = new Set();
    const seenR = new Set();
    let hasDupC = false;
    let hasDupR = false;
    for (const c of seedComments) {
      commentTexts.push(c.text || '');
      checkTextHygiene(c.text, hygiene);
      const ck = normalizeCaptionKey(c.text);
      if (seenC.has(ck)) hasDupC = true;
      seenC.add(ck);

      for (const r of c.replies || []) {
        const cleanReply = String(r.text || '').replace(/^@\S+\s+/, '');
        replyTexts.push(cleanReply);
        checkTextHygiene(cleanReply, hygiene);
        const rk = normalizeCaptionKey(cleanReply);
        if (seenR.has(rk)) hasDupR = true;
        seenR.add(rk);
      }
    }
    if (hasDupC) postsWithDuplicateComment++;
    if (hasDupR) postsWithDuplicateReply++;
  }

  const commentStats = dupReport(commentTexts);
  commentStats.postsWithDuplicateComment = postsWithDuplicateComment;
  commentStats.countPerPost = {
    min: Math.min(...perPostCommentCounts),
    max: Math.max(...perPostCommentCounts),
    avg: Number(
      (
        perPostCommentCounts.reduce((a, b) => a + b, 0) /
        Math.max(1, perPostCommentCounts.length)
      ).toFixed(2)
    ),
    distinctCounts: new Set(perPostCommentCounts).size,
  };

  const replyStats = dupReport(replyTexts);
  replyStats.postsWithDuplicateReply = postsWithDuplicateReply;

  // Audit buffed real-post paginated slices (100 comments each).
  const buffedSliceReport = [];
  for (const sample of BUFFED_REAL_POST_SAMPLES) {
    const slice = getSeedCommentsSliceForPost(
      sample.postId,
      {
        author: { _id: '234567890abcdef1234567890', username: 'sample_author' },
        caption: sample.caption,
        type: sample.type,
        buffedCommentCount: 250,
        buffedReplyCount: 120,
      },
      0,
      100
    );
    const seenC = new Set();
    const seenR = new Set();
    let replyTotal = 0;
    let sliceDupC = 0;
    let sliceDupR = 0;
    const sliceHygiene = {
      templateLeaks: 0,
      numericSuffixes: 0,
      badPunctuation: 0,
      badCapitalization: 0,
      contextMismatches: 0,
    };
    for (const c of slice) {
      checkTextHygiene(c.text, sliceHygiene);
      const ck = normalizeCaptionKey(c.text);
      if (seenC.has(ck)) sliceDupC++;
      seenC.add(ck);
      for (const r of c.replies || []) {
        replyTotal++;
        const cleanReply = String(r.text || '').replace(/^@\S+\s+/, '');
        checkTextHygiene(cleanReply, sliceHygiene);
        const rk = normalizeCaptionKey(cleanReply);
        if (seenR.has(rk)) sliceDupR++;
        seenR.add(rk);
      }
    }
    buffedSliceReport.push({
      name: sample.name,
      comments: slice.length,
      uniqueComments: seenC.size,
      dupComments: sliceDupC,
      replies: replyTotal,
      uniqueReplies: seenR.size,
      dupReplies: sliceDupR,
      hygiene: sliceHygiene,
    });
  }

  const buckets = { low: [], mid: [], high: [], viral: [] };
  for (let idx = 0; idx < posts.length; idx++) {
    const likes = posts[idx].baseLikes || 0;
    const count = perPostCommentCounts[idx];
    if (likes < 100) buckets.low.push(count);
    else if (likes < 350) buckets.mid.push(count);
    else if (likes < 1200) buckets.high.push(count);
    else buckets.viral.push(count);
  }
  const avg = (arr) =>
    arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0;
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
  const hourBuckets = { night_0_5: 0, morning_6_11: 0, afternoon_12_17: 0, evening_18_23: 0 };
  for (const [h, n] of postHours.entries()) {
    if (h <= 5) hourBuckets.night_0_5 += n;
    else if (h <= 11) hourBuckets.morning_6_11 += n;
    else if (h <= 17) hourBuckets.afternoon_12_17 += n;
    else hourBuckets.evening_18_23 += n;
  }
  const roundLikes = posts.filter((p) => p.baseLikes >= 20 && p.baseLikes % 10 === 0).length;
  const weakPersonas = virtualUsers
    .filter((u) => !(u.bio || '').trim() || (u.bio || '').trim().length < 18)
    .map((u) => u.username);

  const failures = [];
  if (captionStats.dupGroups > 0) failures.push(`duplicate captions: ${captionStats.dupGroups}`);
  if (captionHygiene.invertedTimeOrder > 0) {
    failures.push(`inverted caption time order: ${captionHygiene.invertedTimeOrder}`);
  }
  if (captionHygiene.badCapitalization > 0) {
    failures.push(`caption capitalization issues: ${captionHygiene.badCapitalization}`);
  }
  if (postsWithDuplicateComment > 0) {
    failures.push(`posts with duplicate comments: ${postsWithDuplicateComment}`);
  }
  if (postsWithDuplicateReply > 0) {
    failures.push(`posts with duplicate replies: ${postsWithDuplicateReply}`);
  }
  for (const [k, v] of Object.entries(hygiene)) {
    if (v > 0) failures.push(`comment/reply hygiene ${k}: ${v}`);
  }
  for (const b of buffedSliceReport) {
    if (b.dupComments > 0) failures.push(`buffed[${b.name}] duplicate comments: ${b.dupComments}`);
    if (b.dupReplies > 0) failures.push(`buffed[${b.name}] duplicate replies: ${b.dupReplies}`);
    for (const [k, v] of Object.entries(b.hygiene)) {
      if (v > 0) failures.push(`buffed[${b.name}] ${k}: ${v}`);
    }
  }

  return {
    virtualUsers: virtualUsers.length,
    extendedUsers: EXTENDED_USERS.length,
    feedPosts: posts.length,
    videoReels: posts.filter((p) => p.type === 'video').length,
    captions: captionStats,
    captionHygiene,
    captionOpenings: openings,
    bios: bioStats,
    bioLengthDistribution,
    comments: commentStats,
    replies: replyStats,
    hygiene,
    buffedRealPostSlices: buffedSliceReport,
    likeCorrelation,
    postHoursVn: hourBuckets,
    roundLikeValues: roundLikes,
    weakPersonas: weakPersonas.length,
    failures,
  };
}

async function connectDb() {
  if (mongoose.connection.readyState === 1) return mongoose.connection.db;
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  return mongoose.connection.db;
}

async function run() {
  const codeContent = runOfflineContentAudit();
  const virtualUsers = [...VIRTUAL_USERS, ...EXTENDED_USERS];
  const shouldConnectDb = !OFFLINE && Boolean(process.env.MONGODB_URI || APPLY);

  let dbSummary = { skipped: true, reason: OFFLINE ? 'offline_flag' : 'MONGODB_URI_unset' };
  let applied;

  if (shouldConnectDb) {
    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is required when running with --apply');
    }
    const db = await connectDb();
    const usersCol = db.collection('users');
    const virtualFilter = { $or: [{ isFake: true }, { isVirtual: true }] };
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

    dbSummary = {
      skipped: false,
      virtualUserDocs: dbVirtualUsers.length,
      profilesToUpdate: changes.length,
      alreadyUpToDate: dbVirtualUsers.length - changes.length,
      changesSample: changes.slice(0, 5).map((c) => ({
        username: c.username,
        from: c.from.slice(0, 60),
        to: c.to.slice(0, 60),
      })),
    };

    if (APPLY && changes.length > 0) {
      fs.mkdirSync(LOG_DIR, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const logPath = path.join(LOG_DIR, `virtual-content-apply-${stamp}.json`);
      fs.writeFileSync(
        logPath,
        JSON.stringify({ createdAt: new Date().toISOString(), changes }, null, 2)
      );
      let updated = 0;
      for (const change of changes) {
        const res = await usersCol.updateOne(
          { _id: change._id, ...virtualFilter },
          { $set: { bio: change.to } }
        );
        updated += res.modifiedCount;
      }
      applied = { updated, logPath: path.relative(repoRoot, logPath) };
    }
    await mongoose.disconnect();
  }

  const summary = {
    mode: APPLY ? 'APPLY' : OFFLINE ? 'OFFLINE_AUDIT' : 'DRY_RUN',
    codeContent,
    db: dbSummary,
    ...(applied ? { applied } : {}),
  };

  if (JSON_OUT) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Virtual content audit (${summary.mode})`);
    console.log(`Users: ${codeContent.virtualUsers} total (${codeContent.extendedUsers} extended)`);
    console.log(`Feed posts: ${codeContent.feedPosts} (video reels: ${codeContent.videoReels})`);
    console.log(
      `Captions: unique ${codeContent.captions.unique}/${codeContent.captions.total}, dup groups ${codeContent.captions.dupGroups}, max repeat ${codeContent.captions.maxRepeat}, hygiene ${JSON.stringify(codeContent.captionHygiene)}`
    );
    console.log(
      `Caption openings: unique ${codeContent.captionOpenings.uniqueOpenings}, max repeat ${codeContent.captionOpenings.maxOpeningRepeat}`
    );
    console.log(
      `Bios: unique ${codeContent.bios.unique}/${codeContent.bios.total}, dup groups ${codeContent.bios.dupGroups}, length ${codeContent.bioLengthDistribution.min}-${codeContent.bioLengthDistribution.max} (${codeContent.bioLengthDistribution.distinctLengths} distinct)`
    );
    console.log(
      `Comments: unique ${codeContent.comments.unique}/${codeContent.comments.total}, postsWithDup ${codeContent.comments.postsWithDuplicateComment}, max global repeat ${codeContent.comments.maxRepeat}, per-post ${JSON.stringify(codeContent.comments.countPerPost)}`
    );
    console.log(
      `Replies: unique ${codeContent.replies.unique}/${codeContent.replies.total}, postsWithDup ${codeContent.replies.postsWithDuplicateReply}, max global repeat ${codeContent.replies.maxRepeat}`
    );
    console.log(`Hygiene: ${JSON.stringify(codeContent.hygiene)}`);
    console.log('Buffed real-post slices (100 comments each):');
    for (const b of codeContent.buffedRealPostSlices) {
      console.log(
        `  [${b.name}] comments ${b.uniqueComments}/${b.comments} (dup ${b.dupComments}), replies ${b.uniqueReplies}/${b.replies} (dup ${b.dupReplies})`
      );
    }
    if (dbSummary.skipped) {
      console.log(`DB sync: skipped (${dbSummary.reason})`);
    } else {
      console.log(
        `DB virtual user docs: ${dbSummary.virtualUserDocs}, bio updates ${APPLY ? applied?.updated ?? 0 : dbSummary.profilesToUpdate} planned, ${dbSummary.alreadyUpToDate} already up to date`
      );
      if (applied) console.log(`Applied log: ${applied.logPath}`);
    }
    if (codeContent.failures.length) {
      console.log(`Strict failures (${codeContent.failures.length}):`);
      for (const f of codeContent.failures) console.log(`  - ${f}`);
    } else {
      console.log('Strict checks: PASS (0 failures)');
    }
    if (!APPLY && !OFFLINE) {
      console.log('\nDry-run only. Re-run with --apply to write persona bios to virtual user docs.');
    }
  }

  if (STRICT && codeContent.failures.length > 0) {
    process.exit(1);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run().catch((err) => {
    console.error('Audit failed:', err);
    process.exit(1);
  });
}
