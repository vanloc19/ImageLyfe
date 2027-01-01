import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ambientGlow = fs.readFileSync(new URL('../../apps/web/src/components/common/AmbientGlow.tsx', import.meta.url), 'utf8');
const ambientScss = fs.readFileSync(new URL('../../apps/web/src/components/common/AmbientGlow.module.scss', import.meta.url), 'utf8');
const storyScss = fs.readFileSync(new URL('../../apps/web/src/components/story/StoryModal.module.scss', import.meta.url), 'utf8');
const storyViewer = fs.readFileSync(new URL('../../apps/web/src/components/story/StoryViewer.tsx', import.meta.url), 'utf8');
const reelsScss = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.module.scss', import.meta.url), 'utf8');
const slideCard = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelSlideCard.tsx', import.meta.url), 'utf8');

test('ambient glow no longer draws a dark shadow canvas or obsidian aura', () => {
  assert.doesNotMatch(ambientGlow, /darkShadowCanvas|shadowCanvasRef|shadowCtx/);
  assert.doesNotMatch(ambientGlow, /obsidian|darkFactor|darkAlpha|sceneDarkness/);
  assert.doesNotMatch(ambientScss, /darkShadowCanvas/);
  assert.match(ambientGlow, /styles\.glowCanvas/);
  assert.match(ambientGlow, /styles\.directVideoGlow/);
});

// PR #10 mobile animations caused Reels scroll jank and Story slide flashes; keep them out.
test('mobile reels active-stage animation stays reverted', () => {
  assert.doesNotMatch(slideCard, /reelStageActive/);
  assert.doesNotMatch(reelsScss, /reelStageActive|reelMobileContentIn/);
});

// A continuous gesture can cross the entire initial page without settling playback.
test('Reels prepares cards and loads more from the moving viewport, not the last playing video', () => {
  const view = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
  assert.match(view, /useVirtualizer\(\{[\s\S]*?scrollMode: "container"/);
  assert.match(view, /onNearEnd: .*loadReelsPage\(page \+ 1, true\)/);
  assert.doesNotMatch(view, /activeIndex >= reels.length - 7|!isMobile \|\| distance <= 3/);
  assert.match(view, /const previewIndex = isScrolling \? startIndex : activeIndex/);
  assert.match(view, /prefetchReelsWindow\(reels, previewIndex, 3\)/);
  assert.match(reelsScss, /\.reelsScroller\s*\{[^}]*touch-action: pan-y;/);
  assert.match(reelsScss, /\.reelStage \{\s*width: 100%;\s*height: 100%;/);
  assert.doesNotMatch(reelsScss, /--reel-h: calc\(100dvh - 56px/);
});

test('first Reels navigation keeps its warm page and binds scrolling only to the mounted list', () => {
  const view = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
  assert.match(view, /if \(initialLoadRef\.current === loadReelsPage\) return;\s*initialLoadRef\.current = loadReelsPage;\s*loadReelsPage\(1, false\)/);
  assert.match(view, /count: hasReelsList \? reels.length : 0/);
});

test('cold Reel previews stay covered until a poster, muted preview or playback frame is ready', () => {
  const player = fs.readFileSync(new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url), 'utf8');
  assert.match(player, /preloadPreview && !hasError && !isVideoFrameVisible &&\s*!\(expectsPoster && posterLoaded\) && !hasPreviewFrame/);
  assert.match(player, /showPreviewPlaceholder && \([\s\S]*?ig-skeleton/);
});

// Cold swipes: six lightweight covers, but still only three video requests.
test('Reels warms distant posters without increasing video or Data Saver traffic', async (t) => {
  const { registerHooks } = await import('node:module');
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name.startsWith('@/utils/')) name = new URL(`../../apps/web/src/${name.slice(2)}.ts`, import.meta.url).href;
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { prefetchReelsWindow } = await import('../../apps/web/src/utils/mediaPrefetch.ts');
  const images = [], videos = [];
  globalThis.window = { innerWidth: 390, Image: class { set src(url) { images.push(url); } } };
  t.after(() => { delete globalThis.window; delete navigator.connection; });
  t.mock.method(globalThis, 'fetch', async url => {
    videos.push(url);
    return new Response(null, { status: 206 });
  });
  const items = Array.from({ length: 16 }, (_, i) => ({ fileUrl: `https://example.test/${i}.mp4`, posterUrl: `${i}.jpg` }));
  prefetchReelsWindow(items, 0, 3);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(images, ['0.jpg', '1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg']);
  // The next clip uses its native player; do not also issue a Range fetch for it.
  assert.deepEqual(videos, [2, 3].map(i => items[i].fileUrl));
  navigator.connection = { saveData: true };
  images.length = videos.length = 0;
  prefetchReelsWindow(items, 8, 3);
  assert.deepEqual(images, ['8.jpg', '9.jpg', '10.jpg', '11.jpg']);
  assert.deepEqual(videos, []);
});

test('iPhone, like Android, leaves the next Reel to the standby and uses bounded Range requests for distant Reels and Story audio, not video Blobs', async t => {
  const { registerHooks } = await import('node:module');
  const hooks = registerHooks({ resolve(name, context, next) {
    if (name.startsWith('@/utils/')) name = new URL(`../../apps/web/src/${name.slice(2)}.ts`, import.meta.url).href;
    return next(name, context);
  } });
  globalThis.window = { innerWidth: 390, Image: class {}, setTimeout, clearTimeout };
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  t.after(() => { hooks.deregister(); delete globalThis.window; delete navigator.userAgent; });
  const { prefetchReelsWindow, prefetchStoryItems } = await import('../../apps/web/src/utils/mediaPrefetch.ts?phone');
  const calls = [];
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.headers.Range]);
    if (url.endsWith('/2.mp4')) {
      return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
    }
    return new Response(null, { status: 206 });
  });
  const items = [0, 1, 2, 3].map(i => ({ fileUrl: `https://example.test/${i}.mp4`, posterUrl: `${i}.jpg` }));
  prefetchReelsWindow(items, 0, 3);
  prefetchStoryItems([{ mediaType: 'video', mediaUrl: items[1].fileUrl, audioUrl: 'https://example.test/a.m4a' }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true, 'cancel the full response when the server ignores Range');
  assert.deepEqual(calls, [
    [items[2].fileUrl, 'bytes=0-393215'], [items[3].fileUrl, 'bytes=0-393215'],
    ['https://example.test/a.m4a', 'bytes=0-262143'],
  ]);
});

test('Reels shares the boot request and falls back when a nearby poster fails', () => {
  const view = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
  const player = fs.readFileSync(new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url), 'utf8');
  assert.match(view, /`req:reels:page\$\{pageNum\}:\$\{seed\}`/);
  assert.match(slideCard, /preloadPreview=\{preloadVideo\}/);
  assert.match(player, /preloadPreview && !expectsPoster/);
  assert.match(player, /if \(useSharedPool && !expectsPoster\) setPreviewSrc\(compatibleSrc\)/);
});

test('mobile story reveal animation stays reverted and native transition rules restored', () => {
  assert.doesNotMatch(storyScss, /storySlideReveal|storyMobileCardIn/);
  assert.doesNotMatch(storyViewer, /storySlideReveal/);
  assert.match(storyScss, /@media \(max-width: 768px\) \{\s*background: #0c1014;\s*opacity: 1;\s*transition: none;/);
  assert.match(storyScss, /@media \(max-width: 768px\) \{\s*border-radius: 0;\s*animation: none;/);
});

test('reels and post ambient glow keep the narrow pre-102dce3/pre-PR20 scope', () => {
  const postModal = fs.readFileSync(new URL('../../apps/web/src/components/post/PostModal.tsx', import.meta.url), 'utf8');
  const postScss = fs.readFileSync(new URL('../../apps/web/src/components/post/PostModal.module.scss', import.meta.url), 'utf8');
  const reelsBlock = ambientScss.match(/\.reels \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(reelsBlock, /inset: -115px -155px;/);
  assert.match(reelsBlock, /filter: blur\(48px\);/);
  assert.match(reelsBlock, /opacity: 0\.98;/);
  assert.doesNotMatch(reelsBlock, /@media/);
  const storyBlock = ambientScss.match(/\.story \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(storyBlock, /inset: -130px -200px -160px -200px;/);
  assert.match(ambientGlow, /variant === "reels"\s*\?\s*0\.88/);
  assert.doesNotMatch(ambientScss, /\.outerModal/);
  assert.doesNotMatch(ambientGlow, /outerModal/);
  assert.doesNotMatch(postModal, /outerModal|outerGlow/);
  assert.doesNotMatch(postScss, /outerGlowAnchor/);
  const postBlock = ambientScss.match(/\.modal \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(postBlock, /inset: -28px -36px;/);
  assert.match(postBlock, /filter: blur\(42px\);/);
});

test('video player keeps poster until presented frame and prefetches three reels ahead', () => {
  const videoPlayer = fs.readFileSync(new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url), 'utf8');
  assert.match(videoPlayer, /suspended\?: boolean;/);
  assert.match(videoPlayer, /useSharedPool && autoPlay && !isModalPlayer && !compact/);
  assert.match(videoPlayer, /if \(suspended\) \{\s*if \(!video\.paused\) video\.pause\(\);/);
  assert.match(videoPlayer, /\}, \[suspended, shouldUseSharedPool, autoPlay, attemptPlay, getActiveVideo, isModalPlayer\]\);/);
  assert.match(videoPlayer, /requestVideoFrameCallback/);
  assert.match(videoPlayer, /posterLoaded && !isVideoFrameVisible/);
  assert.match(slideCard, /suspended=\{false\}/);

  const prefetch = fs.readFileSync(new URL('../../apps/web/src/utils/mediaPrefetch.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(prefetch, /createObjectURL|isIOSWebKit|iosGraceTimers/);
  assert.match(prefetch, /effectiveLookahead = Math\.min\(Math\.max\(lookahead, 0\), 3\)/);
});

// ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('mobile snap slots use the stable small viewport instead of resizing with browser chrome', () => {
  const mobile = reelsScss.slice(reelsScss.indexOf('/* Mobile TikTok-style'));
  for (const selector of ['reelsPage', 'reelsScroller', 'reelSlide']) {
    const rule = mobile.match(new RegExp(`\\.${selector} \\{([^}]+)`))[1];
    assert.match(rule, /height: 100svh;/, selector);
    assert.match(rule, /min-height: 100svh;/, selector);
    assert.doesNotMatch(rule, /100dvh/, selector);
  }
});

// Id: web.reels.mute-hit-target.render | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
test('mobile Reel positions the mute control container above bottom navigation and action rail', () => {
  const player = fs.readFileSync(new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url), 'utf8');
  assert.match(player, /data-video-controls="true"/);
  const mobile = reelsScss.slice(reelsScss.indexOf('/* Mobile TikTok-style'));
  const rule = mobile.match(/:global\(\[data-video-controls\]\) \{([^}]+)\}/)?.[1] || '';
  assert.match(rule, /top: calc\(14px \+ env\(safe-area-inset-top, 0px\)\)/);
  assert.match(rule, /right: 14px/);
  assert.match(rule, /bottom: auto/);
  assert.match(mobile, /:global\(\[data-video-controls\]\)[\s\S]*?> div \{\s*flex-direction: column-reverse;/,
    'the top-anchored mute button must not move when hover inserts the slider before it');
  assert.doesNotMatch(mobile, /:global\(button\[aria-label\*="âm thanh"\]\)/);
});

test('mobile web Reels swaps the bottom bar for a fading header, iOS home-screen keeps the bar', () => {
  const view = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
  const navScss = fs.readFileSync(new URL('../../apps/web/src/components/navigation/NavigationSidebar.module.scss', import.meta.url), 'utf8');
  assert.match(view, /data-reels-immersive=\{immersive\}/);
  assert.match(view, /activeIndex < 3 \|\| activeIndex < prevIdx\) setHeaderHidden\(false\)/);
  assert.match(navScss, /:global\(html:has\(\[data-reels-immersive\]\)\) & \{\s*display: none;/);
  assert.match(navScss, /:global\(html\.ios\.pwa-standalone:has\(\[data-reels-immersive\]\)\) & \{\s*display: flex;/);
  assert.match(reelsScss, /\.overlayHeader\.headerHidden \{\s*\.overlayTitle,\s*\.viewerCreateBtn \{\s*opacity: 0;/);
  assert.match(reelsScss, /:global\(html\.ios\.pwa-standalone\) \.pageHeader \{\s*display: none;/);
});

test('README screenshots use absolute CDN URLs', () => {
  const readme = fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const srcs = [...readme.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(srcs.length, 5);
  for (const src of srcs) {
    assert.match(src, /^https:\/\/cdn\.jsdelivr\.net\/gh\/vanloc19\/ImageLyfe@main\/docs\/images\/[a-z-]+\.jpeg$/);
  }
});
