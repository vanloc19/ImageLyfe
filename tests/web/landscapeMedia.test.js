import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../../apps/web/src/${p}`, import.meta.url), 'utf8');

test('landscape reels are contained with a glow, portrait ones stay full screen', () => {
  const css = read('components/reels/ReelsView.module.scss');
  assert.match(css, /&\[data-landscape="true"\]/);
  assert.match(css, /var\(--media-poster\)/);
  assert.match(read('hooks/useLandscapeMedia.ts'), /String\(w >= h\)/);
});

test('the parked pool video keeps full size so iOS does not zoom it up', () => {
  assert.doesNotMatch(read('utils/iosVideoPool.ts'), /host\.style\.width = "1px"/);
});
