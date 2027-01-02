import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIRTUAL_HOME_FEED,
  VIRTUAL_REELS_FEED,
  normalizeCaptionKey,
  extractContentContext,
  buildContextualComment,
  buildContextualReply,
  getSeedCommentsForPost,
  getSeedCommentsSliceForPost,
} from '@imagelyfe/common';
import { runOfflineContentAudit } from '../../scripts/auditVirtualContent.js';

// ExpectedSource: specs/02-01-2027/contextual-unique-content/spec.md
test('virtual feed captions are globally unique and free of inverted time phrases or lowercase starts', () => {
  const uniquePosts = new Map();
  for (const p of [...VIRTUAL_HOME_FEED, ...VIRTUAL_REELS_FEED]) {
    uniquePosts.set(p._id, p);
  }
  const seen = new Set();
  for (const p of uniquePosts.values()) {
    const caption = p.caption || '';
    const key = normalizeCaptionKey(caption);
    assert.ok(key.length > 0, `empty caption on ${p._id}`);
    assert.ok(!seen.has(key), `duplicate caption detected on ${p._id}: ${caption}`);
    seen.add(key);
    assert.doesNotMatch(caption, /thứ\s+(hai|ba|tư|năm|sáu|bảy)\s+(sáng|trưa|chiều|tối)/i);
    assert.doesNotMatch(caption, /[.!?]\s+\p{Ll}/u);
  }
});

test('extractContentContext keeps specific same-topic anchors and detects hiring/place cues', () => {
  const coffee = extractContentContext(
    'Sáng sớm uống ly cà phê sữa đá ngắm mưa rơi bên cửa sổ ở Đà Lạt',
    'lifestyle',
    'image'
  );
  assert.equal(coffee.topic, 'coffee');
  assert.equal(coffee.place, 'Đà Lạt');
  assert.deepEqual(coffee.topicAnchors, ['ly cà phê sữa đá']);

  const hiring = extractContentContext(
    'Team đang tuyển dụng lập trình viên React, gửi CV qua email nhé',
    'general',
    'image'
  );
  assert.equal(hiring.topic, 'work');
  assert.equal(hiring.isHiring, true);

  const fashion = extractContentContext(
    'Cuối tuần lên đồ dạo phố một chút ở Hà Nội',
    'lifestyle',
    'image'
  );
  assert.equal(fashion.topic, 'fashion');
  assert.deepEqual(fashion.topicAnchors, ['set đồ']);
});

test('contextual comments and replies respect intent, topic anchors, hygiene and gender safety', () => {
  const usedC = new Set();
  const cmt = buildContextualComment({
    postId: '1234567890abcdef12345678',
    index: 0,
    postText: 'Sáng sớm uống ly cà phê sữa đá ngắm mưa rơi bên cửa sổ ở Đà Lạt',
    topic: 'lifestyle',
    postType: 'image',
    usedKeys: usedC,
  });
  assert.equal(cmt.topic, 'coffee');
  assert.doesNotMatch(cmt.text, /uống\s+cơn\s+mưa|uống\s+ánh\s+nắng|\{\{|\(\d+\)$|[?!]\s*(nha|nhé|ạ|đó|ghê)\b/i);

  const locReply = buildContextualReply({
    postId: '1234567890abcdef12345678',
    index: 0,
    replyIndex: 0,
    postText: 'Quán cà phê sữa đá ở Đà Lạt',
    parentIntent: 'ask_location',
    isAuthorReply: true,
    parentGender: 'men',
  });
  assert.doesNotMatch(locReply.text, /người đẹp/i);
  assert.match(locReply.text, /(đoạn|chỗ|khu|vị trí|mở|đường|gần|đáng ghé)/i);

  const hiringReply = buildContextualReply({
    postId: '1234567890abcdef12345679',
    index: 1,
    replyIndex: 0,
    postText: 'Team mình đang tuyển dụng lập trình viên',
    parentIntent: 'ask_apply',
    isAuthorReply: true,
    parentGender: 'men',
  });
  assert.match(hiringReply.text, /(hồ sơ|quy trình|vị trí|tinh thần|nhận|ứng)/i);
});

test('standard persisted posts and buffed real-post slices have zero duplicate comments or replies', () => {
  const standardPostId = 'abcdef1234567890abcdef12';
  const standard = getSeedCommentsForPost(standardPostId, {
    author: { _id: 'u1', username: 'real_creator' },
    caption: 'Cuối tuần tự nấu tô phở nóng cho cả nhà cùng ăn',
    type: 'image',
  });
  assert.ok(standard.seedComments.length > 0);
  const stdC = new Set();
  const stdR = new Set();
  for (const c of standard.seedComments) {
    assert.doesNotMatch(c.text, /\(\d+\)$|\{\{/);
    const ck = normalizeCaptionKey(c.text);
    assert.ok(!stdC.has(ck), `duplicate comment in standard post: ${c.text}`);
    stdC.add(ck);
    for (const r of c.replies || []) {
      const clean = r.text.replace(/^@\S+\s+/, '');
      const rk = normalizeCaptionKey(clean);
      assert.ok(!stdR.has(rk), `duplicate reply in standard post: ${clean}`);
      stdR.add(rk);
    }
  }

  const buffedSlice = getSeedCommentsSliceForPost(
    'fedcba0987654321fedcba09',
    {
      author: { _id: 'u2', username: 'vanloc19_6' },
      caption: 'Sáng sớm uống ly cà phê sữa đá ngắm mưa rơi bên cửa sổ',
      type: 'image',
      buffedCommentCount: 500,
      buffedReplyCount: 200,
    },
    0,
    100
  );
  assert.equal(buffedSlice.length, 100);
  const bufC = new Set(buffedSlice.map((c) => normalizeCaptionKey(c.text)));
  assert.equal(bufC.size, 100);
  const bufReplies = buffedSlice.flatMap((c) =>
    (c.replies || []).map((r) => normalizeCaptionKey(r.text.replace(/^@\S+\s+/, '')))
  );
  assert.equal(new Set(bufReplies).size, bufReplies.length);
});

test('offline virtual content audit passes strict checks with zero failures', () => {
  const report = runOfflineContentAudit();
  assert.deepEqual(report.failures, []);
  assert.equal(report.captions.dupGroups, 0);
  assert.equal(report.comments.postsWithDuplicateComment, 0);
  assert.equal(report.replies.postsWithDuplicateReply, 0);
});
