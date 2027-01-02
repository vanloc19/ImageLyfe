import test from 'node:test';
import assert from 'node:assert/strict';
import { isObviousTestComment, planCommentCleanup } from '../../scripts/cleanTestComments.js';

test('isObviousTestComment matches dev spam while preserving real short replies and emojis', () => {
  for (const spam of ['', '   ', 'a', 'aa', 'aaaaaaaa', '1', '2', '123', '123123', '2222', 'test 12', 'đây là reply', 'bình luận mới của tôi', 'asdasd']) {
    assert.equal(isObviousTestComment(spam), true, `expected spam: ${JSON.stringify(spam)}`);
  }
  for (const keep of ['❤️', '😍🔥', 'ok', 'hi', 'haha', 'xin chào', 'alo', 'Quán này ở đâu vậy bạn?', 'Ảnh đẹp quá nha!', '@user ok', '@user 123']) {
    const expected = keep === '@user 123';
    assert.equal(isObviousTestComment(keep), expected, `unexpected classification for: ${JSON.stringify(keep)}`);
  }
});

test('planCommentCleanup never deletes parent test comments that have child replies', () => {
  const rows = [
    { _id: 'p1', text: 'a', parentId: null },
    { _id: 'r1', text: 'Đẹp quá bạn ơi', parentId: 'p1' },
    { _id: 's1', text: '123', parentId: null },
    { _id: 'e1', text: '❤️', parentId: null },
    { _id: 'ok1', text: 'ok', parentId: null },
  ];
  const plan = planCommentCleanup(rows);
  assert.deepEqual(plan.toDelete.map((r) => r._id), ['s1']);
  assert.deepEqual(plan.skippedWithChildren.map((r) => r._id), ['p1']);
  assert.equal(plan.keptCount, 3);
});
