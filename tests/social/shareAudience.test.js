import test from 'node:test';
import assert from 'node:assert/strict';
import { canSeeShare } from '@imagelyfe/social';

const row = (audience) => ({ author: { _id: 'a' }, audience });

test('share audience limits who sees a repost', () => {
  const mutual = new Set(['a']);
  const none = new Set();
  assert.equal(canSeeShare(row('public'), 'b', none), true);
  assert.equal(canSeeShare(row(undefined), 'b', none), true);
  assert.equal(canSeeShare(row('friends'), 'b', none), false);
  assert.equal(canSeeShare(row('friends'), 'b', mutual), true);
  assert.equal(canSeeShare(row('only_me'), 'b', mutual), false);
  assert.equal(canSeeShare(row('only_me'), 'a', none), true);
});
