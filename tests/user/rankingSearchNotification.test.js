import test from 'node:test';
import assert from 'node:assert/strict';
import { User, Notification } from '@imagelyfe/db';
import { compareRankedUsers, isRealUserDoc, isVirtualUserDoc } from '@imagelyfe/common';
import { searchUsers, setVirtualMessengerSeeder } from '@imagelyfe/user';
import { getNotifications } from '@imagelyfe/notification';

const id = (n) => n.toString(16).padStart(24, '0');

setVirtualMessengerSeeder(() => Promise.resolve());

async function invoke(handler, req) {
  const res = {
    code: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(n) {
      this.code = n;
      return this;
    },
    type() {
      return this;
    },
    send(body) {
      this.body = typeof body === 'string' ? JSON.parse(body) : body;
      return this;
    },
    end() {
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  await handler(req, res);
  return res;
}

test('userRanking prioritizes real users > checkMark > recommendationScore > virtual accounts', () => {
  const users = [
    { _id: id(1), username: 'virtual_verified', email: 'v1@virtual.ig.local', isVirtual: true, checkMark: true, recommendationScore: 999 },
    { _id: id(2), username: 'real_low', email: 'a@gmail.com', checkMark: false, recommendationScore: 5 },
    { _id: id(3), username: 'real_high', email: 'b@gmail.com', checkMark: false, recommendationScore: 42 },
    { _id: id(4), username: 'real_verified', email: 'c@gmail.com', checkMark: true, recommendationScore: 10 },
    { _id: id(5), username: 'virtual_plain', email: 'v2@virtual.ig.local', isVirtual: true, checkMark: false, recommendationScore: 500 },
  ];

  assert.equal(isVirtualUserDoc(users[0]), true);
  assert.equal(isRealUserDoc(users[3]), true);

  const sorted = [...users].sort(compareRankedUsers);
  assert.deepEqual(
    sorted.map((u) => u.username),
    ['real_verified', 'real_high', 'real_low', 'virtual_verified', 'virtual_plain']
  );
});

test('searchUsers paginates with default limit 20 and ranks real/verified/score in MongoDB pipeline', async () => {
  let capturedPipeline = null;
  const fakeItems = Array.from({ length: 20 }, (_, i) => ({
    _id: id(i + 1),
    username: `user_${i + 1}`,
    fullName: `User ${i + 1}`,
    profilePicture: '',
    bio: '',
    checkMark: i < 2,
    isReal: 1,
    score: 100 - i,
    followersCount: 10,
  }));

  User.aggregate = async (stages) => {
    capturedPipeline = stages;
    return [{ items: fakeItems, meta: [{ total: 45 }] }];
  };

  const res = await invoke(searchUsers, {
    user: { _id: id(1), id: id(1) },
    query: { q: '', page: '1' },
  });

  assert.equal(res.code, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.limit, 20);
  assert.equal(res.body.page, 1);
  assert.equal(res.body.total, 45);
  assert.equal(res.body.hasMore, true);
  assert.equal(res.body.users.length, 20);

  const sortStage = capturedPipeline.find((s) => s.$sort);
  assert.deepEqual(sortStage.$sort, {
    isReal: -1,
    hasCheckMark: -1,
    score: -1,
    followersCount: -1,
    _id: -1,
  });
  const facet = capturedPipeline.find((s) => s.$facet);
  assert.equal(facet.$facet.items[0].$skip, 0);
  assert.equal(facet.$facet.items[1].$limit, 20);
});

test('getNotifications defaults to limit 20, supports cursor pagination and type filtering', async () => {
  let capturedFilter = null;
  let capturedLimit = null;
  const baseTime = Date.parse('2026-12-22T00:00:00.000Z');
  const rows = Array.from({ length: 21 }, (_, i) => ({
    _id: id(200 - i),
    type: 'like',
    isRead: false,
    createdAt: new Date(baseTime - i * 1000),
  }));

  Notification.find = (filter) => {
    capturedFilter = filter;
    return {
      sort() { return this; },
      populate() { return this; },
      limit(n) {
        capturedLimit = n;
        return {
          lean() { return Promise.resolve(rows); },
        };
      },
    };
  };

  const page1 = await invoke(getNotifications, {
    user: { _id: id(1) },
    query: { type: 'comment' },
  });

  assert.equal(page1.code, 200);
  assert.equal(page1.body.limit, 20);
  assert.equal(capturedLimit, 21);
  assert.deepEqual(capturedFilter.type, { $in: ['comment', 'reply'] });
  assert.equal(page1.body.notifications.length, 20);
  assert.equal(page1.body.hasMore, true);
  assert.ok(typeof page1.body.nextCursor === 'string' && page1.body.nextCursor.length > 0);

  const page2 = await invoke(getNotifications, {
    user: { _id: id(1) },
    query: { before: page1.body.nextCursor, limit: '20' },
  });
  assert.equal(page2.code, 200);
  assert.ok(Array.isArray(capturedFilter.$or));

  const badCursor = await invoke(getNotifications, {
    user: { _id: id(1) },
    query: { before: 'not-a-valid-cursor' },
  });
  assert.equal(badCursor.code, 400);
});
