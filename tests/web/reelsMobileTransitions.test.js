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
  assert.match(videoPlayer, /\}, \[suspended, shouldUseSharedPool, autoPlay, attemptPlay, getActiveVideo\]\);/);
  assert.match(videoPlayer, /requestVideoFrameCallback/);
  assert.match(videoPlayer, /posterLoaded && !isVideoFrameVisible/);
  assert.match(slideCard, /suspended=\{false\}/);

  const prefetch = fs.readFileSync(new URL('../../apps/web/src/utils/mediaPrefetch.ts', import.meta.url), 'utf8');
  assert.match(prefetch, /IOS_MAX_BLOB_BYTES = 14 \* 1024 \* 1024/);
  assert.match(prefetch, /effectiveLookahead = Math\.min\(Math\.max\(lookahead, 0\), 3\)/);
  assert.match(prefetch, /IOS_REELS_PREFETCH_GRACE_MS = 0/);
});

test('README screenshots use absolute CDN URLs', () => {
  const readme = fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const srcs = [...readme.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(srcs.length, 5);
  for (const src of srcs) {
    assert.match(src, /^https:\/\/cdn\.jsdelivr\.net\/gh\/vanloc19\/ImageLyfe@main\/docs\/images\/[a-z-]+\.jpeg$/);
  }
});
