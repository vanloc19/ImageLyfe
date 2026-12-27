import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  toVirtualPostPublicId,
  isLegacyVirtualPostId,
  isPublicVirtualPostIdShape,
  toVirtualStoryPublicId,
  isLegacyVirtualStoryId,
  isPublicVirtualStoryIdShape,
  isVirtualStoryId,
} from '@imagelyfe/common';

test('virtual post IDs map deterministically to 24-hex public IDs', () => {
  const id = toVirtualPostPublicId('vpost_01');
  assert.equal(id, toVirtualPostPublicId('vpost_01'));
  assert.match(id, /^f1d0[0-9a-f]{20}$/);
  assert.equal(isPublicVirtualPostIdShape(id), true);
  assert.notEqual(id, toVirtualPostPublicId('vpost_02'));
  assert.equal(isLegacyVirtualPostId('vpost_u_vuser_01_0'), true);
  assert.equal(isLegacyVirtualPostId(id), false);
});

test('web middleware mirrors the same hash and issues 301 for legacy reel/post paths', async () => {
  const ts = fs.readFileSync(new URL('../../apps/web/src/utils/virtualPostIds.ts', import.meta.url), 'utf8');
  const middleware = fs.readFileSync(new URL('../../apps/web/src/middleware.ts', import.meta.url), 'utf8');
  assert.match(ts, /VIRTUAL_POST_ID_PREFIX = "f1d0"/);
  assert.match(middleware, /isLegacyVirtualPostId/);
  assert.match(middleware, /toVirtualPostPublicId/);
  assert.match(middleware, /301,\s*\)/);
  // Mirror check: run TS hash source via simple transform and compare with common helper.
  const js = ts
    .replace(/export const/g, 'const')
    .replace(/export function/g, 'function')
    .replace(/\(legacyId: string\): string/g, '(legacyId)')
    .replace(/\(id: string\): boolean/g, '(id)')
    .replace(/\(str: string, seed: number\): number/g, '(str, seed)')
    .replace(/^const key = .*$/m, 'const key = `${VIRTUAL_POST_ID_PREFIX}:${String(legacyId || "")}`;')
    .replace(/export /g, '');
  const fn = new Function(`${js}; return toVirtualPostPublicId;`);
  assert.equal(fn()('vpost_u_vuser_01_0'), toVirtualPostPublicId('vpost_u_vuser_01_0'));
});

test('migration mapStoredId rewrites legacy post and seed comment ids only', async () => {
  const { mapStoredId } = await import('../../scripts/migrateVirtualPostIds.js');
  const pub = toVirtualPostPublicId('vpost_01');
  assert.equal(mapStoredId('vpost_01'), pub);
  assert.equal(mapStoredId('vcmt_vpost_01_3'), `vcmt_${pub}_3`);
  assert.equal(mapStoredId('vcmt_vpost_01_3_r2'), `vcmt_${pub}_3_r2`);
  assert.equal(mapStoredId('vcmt_683c2de19204ce088206d2ad_43_r1'), 'vcmt_683c2de19204ce088206d2ad_43_r1');
  assert.equal(mapStoredId('683c2de19204ce088206d2ad'), '683c2de19204ce088206d2ad');
});

test('virtual story IDs map deterministically to 24-hex public IDs and middleware redirects legacy URLs', () => {
  const id = toVirtualStoryPublicId('vstory_vuser_16_0');
  assert.equal(id, toVirtualStoryPublicId('vstory_vuser_16_0'));
  assert.match(id, /^f1d1[0-9a-f]{20}$/);
  assert.equal(isPublicVirtualStoryIdShape(id), true);
  assert.equal(isVirtualStoryId(id), true);
  assert.equal(isVirtualStoryId('vstory_vuser_16_0'), true);
  assert.equal(isLegacyVirtualStoryId('vstory_vuser_16_0'), true);
  assert.equal(isLegacyVirtualStoryId(id), false);
  assert.notEqual(id, toVirtualStoryPublicId('vstory_vuser_16_1'));

  const ts = fs.readFileSync(new URL('../../apps/web/src/utils/virtualPostIds.ts', import.meta.url), 'utf8');
  const middleware = fs.readFileSync(new URL('../../apps/web/src/middleware.ts', import.meta.url), 'utf8');
  assert.match(ts, /VIRTUAL_STORY_ID_PREFIX = "f1d1"/);
  assert.match(middleware, /isLegacyVirtualStoryId/);
  assert.match(middleware, /toVirtualStoryPublicId/);

  const js = ts
    .replace(/export const/g, 'const')
    .replace(/export function/g, 'function')
    .replace(/\(legacyId: string\): string/g, '(legacyId)')
    .replace(/\(id: string\): boolean/g, '(id)')
    .replace(/\(str: string, seed: number\): number/g, '(str, seed)')
    .replace(/export /g, '');
  const fn = new Function(`${js}; return toVirtualStoryPublicId;`);
  assert.equal(fn()('vstory_vuser_16_0'), id);
});
