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
