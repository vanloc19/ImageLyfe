import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../../apps/web/src/components/story/StoryViewer.tsx", import.meta.url),
  "utf8",
);
const host = await readFile(
  new URL("../../apps/web/src/components/story/StoryPooledVideoHost.tsx", import.meta.url),
  "utf8",
);
const scss = await readFile(
  new URL("../../apps/web/src/components/story/StoryModal.module.scss", import.meta.url),
  "utf8",
);
const storyContext = await readFile(
  new URL("../../apps/web/src/contexts/StoryContext.tsx", import.meta.url),
  "utf8",
);

test("StoryContext forwards posterUrl for video side-card thumbnails and warms offset -2 on desktop", () => {
  assert.match(storyContext, /const rawPoster = firstPrefetched\?\.posterUrl \|\| firstRaw\?\.posterUrl \|\| null;/);
  assert.match(storyContext, /getVideoPosterUrl\(rawMedia,\s*rawPoster\)/);
  assert.match(storyContext, /const prevAuthor2 = queue\[idx - 2\];/);
});

test("StoryViewer renders full-bleed dimmed cover side-card thumbnails without blur+contain strips", () => {
  assert.doesNotMatch(source, /sideBgBlur|sideBgContain/);
  assert.doesNotMatch(scss, /\.sideBgBlur|\.sideBgContain/);
  assert.match(source, /data-side-thumb-fit="cover"/);
  assert.match(scss, /\.sideBg\s*\{[\s\S]*?object-fit:\s*cover;/);
});

test("Story navigation arrows stay pinned to the left and right edges instead of tracking --active-w", () => {
  const navHost = scss.match(/\.navArrowHost\s*\{([\s\S]*?)\n\}/);
  assert.ok(navHost, ".navArrowHost rule must exist");
  assert.doesNotMatch(navHost[1], /--active-w/);
  assert.match(navHost[1], /inset:\s*0;/);
  assert.match(scss, /\.navPrev\s*\{\s*left:\s*24px;/);
  assert.match(scss, /\.navNext\s*\{\s*right:\s*24px;/);
});

test("desktop Story landscape fit follows the active video's measured dimensions", () => {
  assert.match(source, /activeRatio\s*>\s*1\.12/);
  assert.match(source, /mediaDimsRef\.current\[s\._id\]\s*=\s*dim/);
  assert.match(source, /getStoryMediaFit\(\s*video\.videoWidth,\s*video\.videoHeight,/);
  assert.match(source, /storyFitStyles\[s\._id\]\s*\|\|\s*\(isMobile\s*\?\s*"object-contain"\s*:\s*"object-cover"\)/);
  assert.match(source, /style=\{stageCssVars\}/);
});

test("Story image slides measure natural dimensions on both active and inactive nodes including cached refs", () => {
  assert.match(source, /const recordStoryImageDims = React\.useCallback/);
  const calls = source.match(/recordStoryImageDims\(\s*s\._id,\s*img\.naturalWidth,\s*img\.naturalHeight\s*\)/g) || [];
  assert.equal(calls.length, 4, "expected ref and onLoad measurement on both active and inactive image slides");
  const completeGuards = source.match(/img\.complete\s*&&\s*img\.naturalWidth\s*>\s*0\s*&&\s*img\.naturalHeight\s*>\s*0/g) || [];
  assert.equal(completeGuards.length, 2, "expected img.complete guards on both active and inactive image slides");
});

test("carousel side-card offsets resolve on .carouselStage so wide --active-w pushes neighbors out", () => {
  const rootMatch = scss.match(/\.storyRoot\s*\{([\s\S]*?)\n\}/);
  const stageMatch = scss.match(/\.carouselStage\s*\{([\s\S]*?)\n\}/);
  assert.ok(rootMatch, ".storyRoot rule must exist");
  assert.ok(stageMatch, ".carouselStage rule must exist");
  assert.doesNotMatch(rootMatch[1], /--x-[123]\s*:/);
  assert.match(stageMatch[1], /--x-1\s*:/);
  assert.match(stageMatch[1], /--x-2\s*:/);
  assert.match(stageMatch[1], /--x-3\s*:/);
});

test("a pooled video claim reports already-loaded source dimensions to its new Story", () => {
  assert.match(host, /video\.videoWidth\s*>\s*0\s*&&\s*video\.videoHeight\s*>\s*0/);
  assert.match(host, /if \(video\.videoWidth > 0 && video\.videoHeight > 0\)\s*\{\s*onLoadedMetadataRef\.current\(video\);\s*\}/);
});
