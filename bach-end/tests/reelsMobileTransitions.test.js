import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ambientGlow = fs.readFileSync(new URL('../../front-end/src/components/common/AmbientGlow.tsx', import.meta.url), 'utf8');
const ambientScss = fs.readFileSync(new URL('../../front-end/src/components/common/AmbientGlow.module.scss', import.meta.url), 'utf8');
const storyScss = fs.readFileSync(new URL('../../front-end/src/components/story/StoryModal.module.scss', import.meta.url), 'utf8');
const storyViewer = fs.readFileSync(new URL('../../front-end/src/components/story/StoryViewer.tsx', import.meta.url), 'utf8');
const reelsScss = fs.readFileSync(new URL('../../front-end/src/components/reels/ReelsView.module.scss', import.meta.url), 'utf8');
const slideCard = fs.readFileSync(new URL('../../front-end/src/components/reels/ReelSlideCard.tsx', import.meta.url), 'utf8');

test('ambient glow no longer draws a dark shadow canvas or obsidian aura', () => {
  assert.doesNotMatch(ambientGlow, /darkShadowCanvas|shadowCanvasRef|shadowCtx/);
  assert.doesNotMatch(ambientGlow, /obsidian|darkFactor|darkAlpha|sceneDarkness/);
  assert.doesNotMatch(ambientScss, /darkShadowCanvas/);
  assert.match(ambientGlow, /className=\{styles\.glowCanvas\}/);
});

test('mobile story slides and card have soft reveal animations', () => {
  assert.match(storyScss, /@keyframes storySlideReveal/);
  assert.match(storyScss, /@keyframes storyMobileCardIn/);
  assert.match(storyScss, /storySlideReveal 240ms/);
  assert.match(storyScss, /storyMobileCardIn 260ms/);
  assert.equal((storyViewer.match(/styles\.storySlideReveal/g) || []).length, 2);
  assert.match(storyScss, /prefers-reduced-motion[\s\S]*\.storySlideReveal/);
});

test('mobile reels active stage has soft content transition and reduced-motion off', () => {
  assert.match(slideCard, /isActive \? styles\.reelStageActive : ""/);
  assert.match(reelsScss, /@keyframes reelMobileContentIn/);
  assert.match(reelsScss, /\.reelStageActive/);
  assert.match(reelsScss, /reelMobileContentIn 240ms/);
  assert.match(reelsScss, /prefers-reduced-motion[\s\S]*\.reelStageActive/);
});
