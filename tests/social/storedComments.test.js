import test from 'node:test';
import assert from 'node:assert/strict';
import { Post, Comment, VirtualInteraction } from '@imagelyfe/db';
import { getSeedCommentsForPost, getSeedCommentSummaryForPost, getSeedCommentsSliceForPost } from '@imagelyfe/common';
import { getCommentsListForItem } from '@imagelyfe/social';

// Restored behavior per user request: keep buffed/seed comments active on persisted posts while preserving stored comments and replies.
const postId = '1234567890abcdef12345678';
const context = { author: { _id: '234567890abcdef1234567890', username: 'vanloc19_6' }, caption: 'Original caption', buffedCommentCount: 100, buffedReplyCount: 40 };
const ordinaryContext = { author: { _id: '34567890abcdef12345678901', username: 'ordinary_user' }, caption: 'Original caption' };

test('persisted posts retain buffed and seed comments normally', () => {
  assert.deepEqual(getSeedCommentSummaryForPost(postId, context), { seedTopCount: 100, seedReplyCount: 40, isViral: true });
  const buffedSlice = getSeedCommentsSliceForPost(postId, context, 0, 5);
  assert.equal(buffedSlice.length, 5);
  assert.equal(buffedSlice[0]._id, `vcmt_${postId}_0`);

  const ordinarySummary = getSeedCommentSummaryForPost(postId, ordinaryContext);
  assert.equal(ordinarySummary.isViral, false);
  assert.ok(ordinarySummary.seedTopCount > 0);
  const ordinaryResult = getSeedCommentsForPost(postId, ordinaryContext);
  assert.equal(ordinaryResult.seedTopCount, ordinarySummary.seedTopCount);
  assert.ok(ordinaryResult.seedComments.length > 0);
});

test('stored comment text and reply links survive alongside generated threads', async t => {
  const author = { _id: '234567890abcdef1234567890', username: 'account' };
  const rows = [
    { _id: 'a'.repeat(24), author, text: 'Original comment', likes: [], parentId: null, createdAt: '2027-01-01T00:00:00Z' },
    { _id: 'b'.repeat(24), author, text: 'Original reply', likes: [], parentId: 'a'.repeat(24), createdAt: '2027-01-01T00:01:00Z' },
    { _id: 'c'.repeat(24), author, text: 'Reply to generated thread', likes: [], parentId: `vcmt_${postId}_0`, createdAt: '2027-01-01T00:02:00Z' },
  ];
  const query = value => ({ populate() { return this; }, lean: async () => structuredClone(value) });
  t.mock.method(Post, 'findById', () => query(context));
  t.mock.method(Comment, 'find', () => query(rows));
  t.mock.method(VirtualInteraction, 'find', () => ({ lean: async () => [] }));
  const result = await getCommentsListForItem(postId, 'post');
  assert.equal(result.metrics.totalTopLevel, 101);
  assert.equal(result.metrics.totalReplies, 42);
  assert.equal(result.metrics.totalComments, 143);
  assert.equal(result.metrics.hasMore, true);
  const parent = result.comments.find(c => c._id === 'a'.repeat(24));
  assert.equal(parent.text, 'Original comment');
  assert.equal(parent.replies[0].text, 'Original reply');
  const seedParent = result.comments.find(c => c._id === `vcmt_${postId}_0`);
  assert.ok(seedParent);
  assert.ok(seedParent.replies.some(r => r.text === 'Reply to generated thread'));
});
