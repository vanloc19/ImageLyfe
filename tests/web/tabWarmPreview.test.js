import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../../apps/web/src/${p}`, import.meta.url), 'utf8');

test('every non-home tab has a warm preview before its first visit', () => {
  assert.match(read('hooks/tabSnapshot.ts'), /1: mountWarmReel,\s+3: mountWarmExplore/);
  assert.match(read('components/common/TabLivePreview.tsx'), /tab === 2 \? <MessagesPreview \/> : tab === 4 \? <ProfilePreview \/>/);
  assert.match(read('templates/MainContent.tsx'), /<TabLivePreview /);
});

test('explore warm-up keeps other caches and is consumed by ExploreView', () => {
  assert.match(read('utils/exploreWarm.ts'), /keepCache: true/);
  assert.match(read('services/PostService.ts'), /if \(options\?\.keepCache\) return data;/);
  assert.match(read('components/explore/ExploreView.tsx'), /takeWarmExplore\(\)/);
  assert.match(read('utils/profilePrefetch.ts'), /warmExplore\(\)/);
});
