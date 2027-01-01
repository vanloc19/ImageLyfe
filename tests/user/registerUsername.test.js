import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from '@imagelyfe/auth';

const call = async (username) => {
  const res = {
    code: 0,
    body: null,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await register({ body: { username, fullName: 'A', email: 'a@example.com', password: 'secret123' } }, res);
  return res;
};

test('register rejects usernames that are not valid handles', async () => {
  for (const username of ['someone@gmail.com', 'a b', '.lead', 'trail.', 'two..dots', 'x'.repeat(31), { $ne: null }]) {
    const res = await call(username);
    assert.equal(res.code, 400, JSON.stringify(username));
  }
});
