import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { withDeadline } from '../../apps/web/src/utils/withDeadline.ts';

const read = (path) => readFileSync(new URL(`../../apps/web/src/${path}`, import.meta.url), 'utf8');

test('a request that never settles rejects at the deadline and is aborted', async () => {
  let seen;
  await assert.rejects(
    withDeadline((signal) => {
      seen = signal;
      return new Promise(() => {});
    }, 20, 'quá hạn'),
    /quá hạn/
  );
  assert.equal(seen.aborted, true);
});

test('a request that finishes in time keeps its result and is not aborted', async () => {
  let seen;
  const value = await withDeadline(async (signal) => {
    seen = signal;
    return 'ok';
  }, 20, 'quá hạn');
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(value, 'ok');
  assert.equal(seen.aborted, false);
});

test('story loading for the viewer is bounded by a deadline', () => {
  const body = read('services/StoryService.ts')
    .split('export const getStoriesByUser')[1]
    .split('export const')[0];
  assert.match(body, /withDeadline\(/);
  assert.match(body, /signal/);
});

test('mouse hover warms stories before the click on post and profile avatars', () => {
  for (const file of ['components/story/StoryAvatar.tsx', 'components/profile/ProfileStoryAvatar.tsx']) {
    assert.match(read(file), /pointerType === "mouse"[\s\S]{0,120}prefetchStoryAuthors\(\[author\], 1\)/, file);
  }
});
