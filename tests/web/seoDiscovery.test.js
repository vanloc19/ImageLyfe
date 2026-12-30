import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as seo from '../../apps/web/src/libs/Seo.ts';

const read = path => readFileSync(new URL(`../../apps/web/src/${path}`, import.meta.url), 'utf8');

test('public directories keep one page identity across metadata and collection markup', async () => {
  for (const route of ['posts', 'explore', 'reels']) {
    const path = `/${route}`;
    const build = seo.directoryMetadata({ title: 'Ảnh', description: 'Ảnh mới', path });
    for (const [page, suffix] of [['1', ''], ['2', '?page=2'], ['2junk', ''], [['2', '3'], '']]) {
      const meta = await build({ searchParams: Promise.resolve({ page }) });
      assert.equal(meta.alternates.canonical, path + suffix);
      assert.equal(meta.openGraph.url, seo.getSiteUrl() + path + suffix);
      assert.equal(meta.alternates.languages['vi-VN'], path + suffix);
      if (suffix) assert.match(meta.title, /Trang 2/);
    }
    const src = read(`app/(main)/${route}/page.tsx`);
    assert.match(src, /generateMetadata = directoryMetadata/);
    assert.match(src, /"@id": collectionUrl,\s+url: collectionUrl/);
    assert.match(src, /notFound\(\)/);
  }
});

test('home renders the same public cards as its ItemList, including author links', () => {
  assert.match(read('app/(main)/page.tsx'), /items=\{featuredContent\}/);
  assert.match(read('components/seo/GuestLandingShowcase.tsx'), /<PublicContentGrid/);
  const grid = read('components/seo/PublicContentGrid.tsx');
  assert.match(grid, /href=\{postHref\(item\)\}/);
  assert.match(grid, /encodeURIComponent\(item.authorUsername\)/);
});

test('post and reel snippets lead with content, not engagement, and image IDs cannot produce video pages', () => {
  for (const [route, item] of [['post','post'], ['reels','reel']]) {
    const page = read(`app/(main)/${route}/[id]/page.tsx`);
    assert.ok(page.includes('`' + '${shortCaption}'));
    assert.ok(page.includes('`' + '${' + item + '.caption}'));
  }
  assert.match(read('app/(main)/reels/[id]/page.tsx'), /reel\.type !== "video"[\s\S]*?permanentRedirect\(/);
  const profile = read('app/(main)/(profile)/[id]/page.tsx');
  assert.match(profile, /profile\.isPrivate[\s\S]*?index: false/);
  assert.doesNotMatch(profile, /decodeURIComponent\(id\)/);
});
