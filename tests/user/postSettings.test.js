import test from 'node:test';
import assert from 'node:assert/strict';
import { Post, ChatPreference } from '@imagelyfe/db';
import { updatePostSettings, createCommentForPost, getBlockedAuthorIds } from '@imagelyfe/social';

const postId = 'a'.repeat(24);
const call = async (body) => {
  const res = {
    code: 0,
    status(code) { this.code = code; return this; },
    json(data) { this.body = data; return this; },
  };
  await updatePostSettings({ params: { postId }, user: { id: 'b'.repeat(24) }, body }, res);
  return res;
};

test('post settings are written only for the author', async (t) => {
  const update = t.mock.method(Post, 'findOneAndUpdate', () => ({ lean: async () => null }));
  assert.equal((await call({ hideLikes: true })).code, 403);
  assert.deepEqual(update.mock.calls[0].arguments[0], { _id: postId, author: 'b'.repeat(24) });
  assert.deepEqual(update.mock.calls[0].arguments[1], { $set: { hideLikes: true } });
});

test('post settings reject empty or unknown changes', async () => {
  assert.equal((await call({ author: 'x' })).code, 400);
  assert.equal((await call({ caption: 'x'.repeat(2201) })).code, 400);
});

test('a post with comments off refuses new comments', async (t) => {
  t.mock.method(Post, 'exists', async () => ({ _id: postId }));
  t.mock.method(console, 'error', () => {});
  await assert.rejects(createCommentForPost('b'.repeat(24), postId, 'hi'), /tắt tính năng bình luận/);
});

test('blocked authors are listed for the viewer only', async (t) => {
  t.mock.method(ChatPreference, 'find', () => ({ select: () => ({ lean: async () => [{ targetUserId: 'u1' }] }) }));
  assert.deepEqual([...(await getBlockedAuthorIds('me'))], ['u1']);
  assert.equal((await getBlockedAuthorIds(null)).size, 0);
});
