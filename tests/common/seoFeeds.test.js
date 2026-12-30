import test from 'node:test';
import assert from 'node:assert/strict';
import { Post, User } from '@imagelyfe/db';
import { getPublicSitemapPosts } from '@imagelyfe/social';
import { getPublicSitemapUsers } from '@imagelyfe/user';

function query(rows) {
  return { sort() { return this; }, limit() { return this; }, select() { return this; }, populate() { return this; }, lean: async () => rows };
}
const response = { set() {}, status(code) { assert.equal(code, 200); return this; }, json(data) { return data; } };

test('discovery keeps new real posts but skips orphan posts and repeated demo galleries', async t => {
  const base = { type: 'image', caption: 'Mới', fileUrl: 'https://example.org/image.jpg', author: { username: 'fixture' } };
  t.mock.method(Post, 'find', () => query([{ ...base, _id: 'one' }, { ...base, _id: 'two' }, { ...base, _id: 'orphan', author: null }, { ...base, _id: 'private', author: { isPrivate: true } }]));
  const { posts } = await getPublicSitemapPosts({ query: { limit: '5000', type: 'image' } }, response);
  assert.deepEqual(posts.slice(0,2).map(p => p._id), ['one','two']);
  assert.ok(!posts.some(p => ['orphan','private'].includes(p._id)));
  const demo = posts.slice(2);
  assert.ok(demo.length > 0);
  assert.equal(new Set(demo.map(p => JSON.stringify(p.images))).size, demo.length);
});

test('profile discovery favors public posts or bios over empty and email handles', async t => {
  t.mock.method(User, 'find', () => query([{ username: 'empty' }, { username: 'test@example.org', bio: 'Test' }, { username: 'creator', _id: 'one' }, { username: 'author', bio: 'Một tác giả' }]));
  t.mock.method(Post, 'aggregate', async () => [{ _id: 'one', count: 1 }]);
  const { users } = await getPublicSitemapUsers({ query: { limit: '2' } }, response);
  assert.deepEqual(users.map(u => u.username), ['creator', 'author']);
});
