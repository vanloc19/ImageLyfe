import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const homeFeed = await readFile(
  new URL("../../apps/web/src/components/feed/HomeFeed.tsx", import.meta.url),
  "utf8",
);
const carousel = await readFile(
  new URL("../../apps/web/src/components/common/MediaCarousel.tsx", import.meta.url),
  "utf8",
);

test("MediaCarousel exposes per-slide dimension reporting including cached images", () => {
  assert.match(carousel, /onMediaDimensions\?:\s*\(\s*index:\s*number/);
  assert.match(carousel, /onMediaDimensionsRef\.current\?\.\(idx,\s*\{\s*width,\s*height\s*\}\)/);
  assert.match(carousel, /img\.complete\s*&&\s*img\.naturalWidth\s*>\s*0\s*&&\s*img\.naturalHeight\s*>\s*0/);
});

test("Home and comments anchor arrows to the pane and fit the player to each slide", async () => {
  const modal = await readFile(new URL("../../apps/web/src/components/post/PostModal.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../../apps/web/src/components/common/MediaCarousel.module.scss", import.meta.url), "utf8");
  assert.doesNotMatch(modal, /desktopGeometry\.modalH \* mediaAspect/);
  assert.doesNotMatch(homeFeed, /buildVideoMatchFrameStyle\(false\)/);
  for (const source of [homeFeed, modal]) assert.match(source, /mediaRatios=\{mediaRatios\}/);
  assert.match(carousel, /containerStyle=\{/);
  assert.match(css, /@media \(max-width: 768px\)\s*\{\s*\.navHitWrap\s*\{\s*display: none/);
});

test("HomeFeed probes all carousel slides and locks mixed-orientation posts to tallest slide height at full width", () => {
  assert.match(homeFeed, /const postMediaRatiosCache = new Map<string, Record<number, number>>\(\)/);
  assert.match(homeFeed, /mediaItems\.forEach\(\(item,\s*idx\)\s*=>/);
  assert.match(homeFeed, /const minCarouselRatio =/);
  assert.match(homeFeed, /maxCarouselRatio \/ minCarouselRatio > 1\.08/);
  assert.match(homeFeed, /w-full \[&>div>div:first-child\]:\[aspect-ratio:var\(--carousel-aspect\)\]/);
  assert.match(homeFeed, /objectFit=\{!isMobileView \|\| hasMixedCarouselAspect \? "contain" : "cover"\}/);
  assert.match(carousel, /isMobile && ratio < 1 \? "cover" : objectFit/);
  assert.match(homeFeed, /\[&>div>div:first-child\]:\[max-height:var\(--carousel-max-h\)\]/);
  assert.match(homeFeed, /onMediaDimensions=\{\(idx,\s*\{\s*width,\s*height\s*\}\)\s*=>/);
});

test("MediaCarousel does not move past a hard edge while the drag is held", () => {
  assert.doesNotMatch(carousel, /dx \* 0\.28/);
  assert.match(carousel, /!\(hasNextBoundary && onNextBoundary\)\)[\s\S]{0,60}nextOffset = 0;/);
});

test("active carousel video reuses the gesture-authorized shared player on restricted mobile", () => {
  assert.match(carousel, /useSharedPool=\{isMobile && requiresMediaGestureElement\(\)\}/);
});

test("home carousel shows a current/total counter on mobile only", () => {
  assert.match(homeFeed, /showCounter=\{Boolean\(isMobileView\)\}/);
  assert.match(carousel, /hasMultiple && showCounter[\s\S]{0,160}\{safeIndex \+ 1\}\/\{items\.length\}/);
});
