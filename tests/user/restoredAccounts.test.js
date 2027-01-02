import test from 'node:test';
import assert from 'node:assert/strict';
import { User, Post, Story, Note } from '@imagelyfe/db';
import { isVirtualUserDoc, buildIsRealUserExpr, getVirtualUserByIdentifier, VIRTUAL_USERS } from '@imagelyfe/common';
import { getUser, getPublicProfileSeo, getPublicProfileDirectory, getFollowing } from '@imagelyfe/user';
import { seedVirtualUsers, resolveVirtualMessageReceiverId } from '@imagelyfe/user';
import mongoose from 'mongoose';
import { ensureVirtualMessengerSeeded } from '@imagelyfe/chat';

// ExpectedSource: specs/02-01-2027/restore-account-classification/spec.md
const accountId = '1234567890abcdef12345678';
const persona = getVirtualUserByIdentifier(VIRTUAL_USERS[0]._id);
const account = () => ({ _id: accountId, username: persona.username, email: 'recovered@virtual.ig.local', fullName: 'Recovered account', profilePicture: 'https://example.org/original.jpg', checkMark: false, bio: 'Original biography', followers: [], following: [], archivedStories: [] });
const query = (value) => ({ select() { return this; }, populate() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => structuredClone(value) });
const response = () => ({ set() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

function stubAccount(t) {
  t.mock.method(User, 'findById', () => query(account()));
  t.mock.method(User, 'findOne', ({ username }) => query(username === persona.username ? account() : null));
  t.mock.method(Post, 'find', () => query([]));
  t.mock.method(Post, 'countDocuments', async () => 0);
  t.mock.method(Post, 'aggregate', async () => []);
  t.mock.method(Story, 'find', () => query([]));
}

test('reserved email and matching persona do not classify a DB account as virtual', () => {
  assert.equal(isVirtualUserDoc(account()), false);
  assert.equal(isVirtualUserDoc({ ...account(), isVirtual: true }), true);
  assert.equal(isVirtualUserDoc({ ...account(), isFake: true }), true);
  assert.equal(isVirtualUserDoc(persona), true);
});

test('the User schema persists the demo flag so seeded accounts stay classified', () => {
  assert.equal(new User({ username: 'demo', isVirtual: true }).isVirtual, true);
  assert.equal(new User({ username: 'member' }).isVirtual, false);
});

test('Mongo classification no longer inspects email', () => {
  // The emitted Mongo contract must classify the same explicit flags as JS.
  assert.deepEqual(buildIsRealUserExpr('author'), { $cond: [{ $or: [{ $eq: ['$author.isVirtual', true] }, { $eq: ['$author.isFake', true] }] }, 0, 1] });
});

test('profile lookup keeps the stored ID, posts and classification even through a persona alias', async t => {
  stubAccount(t);
  for (const identifier of [accountId, persona._id]) {
    const res = response();
    await getUser({ params: { identifier }, user: { id: accountId } }, res);
    assert.equal(res.code, 200);
    assert.equal(String(res.body.user._id), accountId);
    assert.notEqual(res.body.user.isVirtual, true);
    assert.deepEqual(res.body.user.posts, []);
  }
});

test('SEO through a persona alias uses stored account content, not generated posts', async t => {
  stubAccount(t);
  const res = response();
  await getPublicProfileSeo({ params: { identifier: persona._id } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.profile._id, accountId);
  assert.equal(res.body.profile.postsCount, 0);
  assert.deepEqual(res.body.profile.recentPosts, []);
});

test('following of a recovered account is not filled with synthetic relationships', async t => {
  stubAccount(t);
  const res = response();
  await getFollowing({ params: { id: accountId } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.totalFollowingCount, 0);
  assert.deepEqual(res.body.following, []);
});

test('profile directory must not replace an empty persisted account with its persona', async t => {
  t.mock.method(User, 'find', () => query([account()]));
  t.mock.method(Post, 'aggregate', async () => []);
  const res = response();
  await getPublicProfileDirectory({ query: {} }, res);
  assert.equal(res.code, 200);
  assert.ok(!res.body.users.some(u => u.username === persona.username));
});

test('demo seeding never overwrites an existing ordinary account', async t => {
  const readyState = mongoose.connection._readyState;
  mongoose.connection._readyState = 1;
  t.after(() => { mongoose.connection._readyState = readyState; });
  t.mock.method(User, 'find', () => query([account()]));
  const write = t.mock.method(User, 'bulkWrite', async () => ({}));
  await seedVirtualUsers();
  const ops = write.mock.calls.flatMap(c => c.arguments[0]);
  assert.ok(!ops.some(op => String(op.updateOne.filter._id) === accountId));
});

test('messenger seeding never publishes a note for an ordinary stored account', async t => {
  const readyState = mongoose.connection._readyState;
  mongoose.connection._readyState = 1;
  t.after(() => { mongoose.connection._readyState = readyState; });
  t.mock.method(User, 'find', () => query([account()]));
  t.mock.method(User, 'bulkWrite', async () => ({}));
  t.mock.method(Note, 'find', () => query([]));
  const write = t.mock.method(Note, 'bulkWrite', async () => ({}));
  await ensureVirtualMessengerSeeded();
  assert.equal(write.mock.calls.length, 0);
});

test('resolving a persona alias for DM preserves a stored avatar and ID', async t => {
  const readyState = mongoose.connection._readyState;
  mongoose.connection._readyState = 1;
  t.after(() => { mongoose.connection._readyState = readyState; });
  t.mock.method(User, 'findOne', () => query(account()));
  const write = t.mock.method(User, 'updateOne', async () => ({}));
  assert.equal(String(await resolveVirtualMessageReceiverId(persona._id)), accountId);
  assert.equal(write.mock.calls.length, 0);
});
