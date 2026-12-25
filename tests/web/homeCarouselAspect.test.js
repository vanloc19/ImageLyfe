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

test("HomeFeed probes all carousel slides and locks mixed-orientation posts to tallest slide height at full width", () => {
  assert.match(homeFeed, /const postMediaRatiosCache = new Map<string, Record<number, number>>\(\)/);
  assert.match(homeFeed, /mediaItems\.forEach\(\(item,\s*idx\)\s*=>/);
  assert.match(homeFeed, /const minCarouselRatio =/);
  assert.match(homeFeed, /maxCarouselRatio \/ minCarouselRatio > 1\.08/);
  assert.match(homeFeed, /hasMixedCarouselAspect\s*\?\s*\{\s*width:\s*"100%"\s*\}/);
  assert.match(homeFeed, /objectFit=\{hasMixedCarouselAspect \? "contain" : "cover"\}/);
  assert.match(homeFeed, /\[&>div>div:first-child\]:\[max-height:var\(--carousel-max-h\)\]/);
  assert.match(homeFeed, /onMediaDimensions=\{\(idx,\s*\{\s*width,\s*height\s*\}\)\s*=>/);
});
