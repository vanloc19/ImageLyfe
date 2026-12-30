import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Static contract checks for SSR SEO behaviours that need no Next runtime.
const read = (p) => fs.readFileSync(new URL(`../../apps/web/src/${p}`, import.meta.url), 'utf8');

test('post/reel/profile metadata treat only explicit 404 as noindex', () => {
  for (const file of ['app/(main)/post/[id]/page.tsx', 'app/(main)/reels/[id]/page.tsx']) {
    const src = read(file);
    assert.match(src, /fetchPublicPostSeoResult/);
    assert.match(src, /result\.status === "notfound"/);
    assert.match(src, /isNotFound\s*\?\s*\{\s*index:\s*false/);
  }
  const profile = read('app/(main)/(profile)/[id]/page.tsx');
  assert.match(profile, /fetchPublicProfileSeoResult/);
  assert.match(profile, /isNotFound/);
});

test('watch pages render single SSR video with poster, caption, author, comments, no embedUrl', () => {
  const reelPage = read('app/(main)/reels/[id]/page.tsx');
  assert.doesNotMatch(reelPage, /embedUrl/);
  assert.match(reelPage, /duration:\s*`PT\$\{Math\.round\(reel\.duration\)\}S`/);
  assert.match(reelPage, /comment:\s*reel\.comments\.slice\(0, 5\)/);
  assert.match(reelPage, /<ReelWatchView/);

  const reelView = read('components/seo/ReelWatchView.tsx');
  assert.match(reelView, /<video[\s\S]*?controls[\s\S]*?poster=\{reel\.thumbnailUrl/);
  assert.match(reelView, /rel="preload"|preload="metadata"/);
  assert.match(reelView, /related/);

  const postPage = read('app/(main)/post/[id]/page.tsx');
  assert.match(postPage, /comment:\s*post\.comments\.slice\(0, 5\)/);
  assert.match(postPage, /<PostWatchView/);
});

test('public directory pages render visible grids with pagination instead of sr-only lists', () => {
  for (const file of [
    'app/(main)/explore/page.tsx',
    'app/(main)/posts/page.tsx',
    'app/(main)/reels/page.tsx',
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /className="sr-only"/);
    assert.match(src, /PublicContentGrid/);
    assert.match(src, /pagination=/);
    assert.match(src, /hasServerAuthSession|searchParams/);
  }
  const profile = read('app/(main)/(profile)/[id]/page.tsx');
  assert.doesNotMatch(profile, /className="sr-only"/);
  assert.match(profile, /PublicContentGrid/);
  assert.match(profile, /PublicProfileGrid/);
});

test('sitemap uses dynamic sitemap index with sub-sitemaps, honest lastmod, video sitemap in robots, and ambient fallback logging', () => {
  const indexRoute = read('app/sitemap.xml/route.ts');
  assert.match(indexRoute, /renderSitemapIndexXml/);
  assert.match(indexRoute, /sitemap-pages\.xml/);
  assert.match(indexRoute, /sitemap-profiles\.xml/);
  assert.match(indexRoute, /sitemap-posts\.xml/);
  assert.match(indexRoute, /sitemap-reels\.xml/);
  for (const name of ['sitemap', 'sitemap-pages', 'sitemap-profiles', 'sitemap-posts', 'sitemap-reels', 'video-sitemap']) {
    assert.doesNotMatch(read(`app/${name}.xml/route.ts`), /includeAll:\s*true/);
  }

  const profilesRoute = read('app/sitemap-profiles.xml/route.ts');
  assert.match(profilesRoute, /profileLastMod \? \{ lastmod: profileLastMod \} : \{\}/);
  assert.match(profilesRoute, /sitemapUnavailable/);
  assert.match(profilesRoute, /RESERVED_SITEMAP_USERNAMES/);

  const postsRoute = read('app/sitemap-posts.xml/route.ts');
  assert.match(postsRoute, /type:\s*"image"/);
  assert.match(postsRoute, /sitemapUnavailable/);
  assert.match(postsRoute, /postLastMod \? \{ lastmod: postLastMod \} : \{\}/);

  const reelsRoute = read('app/sitemap-reels.xml/route.ts');
  assert.match(reelsRoute, /type:\s*"video"/);
  assert.match(reelsRoute, /sitemapUnavailable/);
  assert.match(reelsRoute, /reelLastMod \? \{ lastmod: reelLastMod \} : \{\}/);

  const pagesRoute = read('app/sitemap-pages.xml/route.ts');
  assert.doesNotMatch(pagesRoute, /\/story\/|\/messages|\/setting|\/call-modal/);

  const middleware = read('middleware.ts');
  assert.match(middleware, /sitemap\(\?:\-\[a-z\]\+\)\?\\\\\.xml/);
  assert.match(middleware, /video-sitemap\\\\\.xml/);

  const robots = read('app/robots.ts');
  assert.match(robots, /sitemap\.xml/);
  assert.match(robots, /video-sitemap\.xml/);
  assert.doesNotMatch(robots, /disallow:[\s\S]*"\/post\//);
  assert.doesNotMatch(robots, /disallow:[\s\S]*"\/reels\//);

  const postSeo = read('libs/PostSeo.ts');
  assert.match(postSeo, /__igSeoState/);
  assert.match(postSeo, /AbortSignal\.timeout\(POST_SEO_TIMEOUT_MS\)/);
  assert.match(postSeo, /staleHitRate/);
  assert.match(postSeo, /state\.cache\.delete\(key\)/);
});

test('video sitemap omits player_loc, requires content_loc, and keeps full video metadata', () => {
  const route = read('app/video-sitemap.xml/route.ts');
  // Search Console rejects player_loc that points at the HTML watch page.
  assert.doesNotMatch(route, /<video:player_loc>/);
  // The comment mentions player_loc, so only assert it is not inside an emitted XML line.
  assert.doesNotMatch(route, /`[^`]*<video:player_loc>/);
  assert.match(route, /filter\(\(v\) => v\.thumbnailUrl && v\.videoUrl\)/);
  assert.match(route, /<video:content_loc>\$\{xmlEscape\(contentUrl\)\}<\/video:content_loc>/);
  assert.match(route, /<video:thumbnail_loc>/);
  assert.match(route, /<video:title>/);
  assert.match(route, /<video:description>/);
  assert.match(route, /<video:duration>/);
  assert.match(route, /<loc>\$\{xmlEscape\(pageUrl\)\}<\/loc>/);
});

test('comment JSON-LD author includes encoded profile url on post and reel pages', () => {
  for (const file of ['app/(main)/post/[id]/page.tsx', 'app/(main)/reels/[id]/page.tsx']) {
    const src = read(file);
    assert.match(src, /name:\s*comment\.authorUsername \|\| comment\.authorName/);
    assert.match(
      src,
      /url:\s*`\$\{siteUrl\}\/\$\{encodeURIComponent\(comment\.authorUsername\)\}`/
    );
  }
});
