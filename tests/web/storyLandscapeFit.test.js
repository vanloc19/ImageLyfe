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

test("desktop Story keeps steady portrait card width and fits landscape media with object-contain", () => {
  assert.match(source, /const wideDesktop = false;/);
  assert.match(source, /const isLandscapeOnDesktop = false;/);
  assert.doesNotMatch(source, /landscapeStageStyle|stageCssVars/);
  assert.match(source, /getStoryMediaFit\(/);
  assert.match(source, /storyFitStyles\[s\._id\]\s*\|\|\s*"object-cover"/);
});

test("Story navigation arrows stay docked symmetrically beside the steady active card", () => {
  const navHost = scss.match(/\.navArrowHost\s*\{([\s\S]*?)\n\}/);
  assert.ok(navHost, ".navArrowHost rule must exist");
  assert.match(navHost[1], /width:\s*var\(--active-w\);/);
  assert.match(scss, /\.navPrev\s*\{\s*left:\s*calc\(-1 \* var\(--arrow-offset\)\);/);
  assert.match(scss, /\.navNext\s*\{\s*right:\s*calc\(-1 \* var\(--arrow-offset\)\);/);
});

test("Story image slides measure natural dimensions on both active and inactive nodes including cached refs", () => {
  assert.match(source, /const recordStoryImageDims = React\.useCallback/);
  const calls = source.match(/recordStoryImageDims\(\s*s\._id,\s*img\.naturalWidth,\s*img\.naturalHeight\s*\)/g) || [];
  assert.equal(calls.length, 5, "expected ref and onLoad measurement on active/inactive image slides and inactive video poster");
  const completeGuards = source.match(/img\.complete\s*&&\s*img\.naturalWidth\s*>\s*0\s*&&\s*img\.naturalHeight\s*>\s*0/g) || [];
  assert.equal(completeGuards.length, 2, "expected img.complete guards on active/inactive image slides and inactive video poster");
});

test("carousel side-card offsets resolve on .carouselStage", () => {
  const rootMatch = scss.match(/\.storyRoot\s*\{([\s\S]*?)\n\}/);
  const stageMatch = scss.match(/\.carouselStage\s*\{([\s\S]*?)\n\}/);
  assert.ok(rootMatch, ".storyRoot rule must exist");
  assert.ok(stageMatch, ".carouselStage rule must exist");
  assert.doesNotMatch(rootMatch[1], /--x-[123]\s*:/);
  assert.match(stageMatch[1], /--x-1\s*:/);
  assert.match(stageMatch[1], /--x-2\s*:/);
  assert.match(stageMatch[1], /--x-3\s*:/);
});

test("landscape Story slides render soft edge-matched top and bottom inner glows inside the steady portrait card", () => {
  assert.match(source, /const showInnerAmbient = Boolean\(/);
  assert.match(source, /slideDim\.w \/ slideDim\.h > 0\.85/);
  assert.match(source, /styles\.innerAmbientStage/);
  assert.match(source, /styles\.innerAmbientTop/);
  assert.match(source, /styles\.innerAmbientBottom/);
  assert.match(scss, /\.innerAmbientTop\s*\{[\s\S]*?object-position:\s*center top;/);
  assert.match(scss, /\.innerAmbientBottom\s*\{[\s\S]*?object-position:\s*center bottom;/);
  assert.match(scss, /filter:\s*blur\(/);
});

test("a pooled video claim reports already-loaded source dimensions to its new Story", () => {
  assert.match(host, /video\.videoWidth\s*>\s*0\s*&&\s*video\.videoHeight\s*>\s*0/);
  assert.match(host, /if \(video\.videoWidth > 0 && video\.videoHeight > 0\)\s*\{\s*onLoadedMetadataRef\.current\(video\);\s*\}/);
});
test("desktop Story click toggles pause/resume without navigating, mobile tap still navigates", () => {
  assert.match(source, /if \(!isMobile && e\.pointerType === "mouse"\) return;/);
  assert.match(
    source,
    /if \(!isMobile && start\.pointerType === "mouse" && absDx < 12 && absDy < 12\) \{[\s\S]*?setIsPlaying\(\(prev\) => !prev\);[\s\S]*?return;/
  );
  assert.match(source, /Mobile quick tap navigates like Instagram Stories/);
  assert.match(source, /if \(relX < 0\.5\) \{[\s\S]*?prevStory\(\);[\s\S]*?nextStory\(\);/);
});

test("mobile portrait story media fills screen, landscape stays contained", async () => {
  const types = await readFile(
    new URL("../../apps/web/src/components/story/StoryTypes.ts", import.meta.url),
    "utf8",
  );
  assert.match(types, /if \(isMobileViewport\) return ratio < 1 \? "object-cover" : "object-contain";/);
});

test("mobile story swipe stays flat with chrome fade, no cube transforms", () => {
  assert.doesNotMatch(source, /rotateY/);
  assert.doesNotMatch(source, /data-story-cube-shade/);
  assert.match(source, /--story-chrome-opacity/);
  assert.match(source, /applyChromeFade/);
  assert.doesNotMatch(scss, /perspective: 1100px;/);
});

test("story tray renders in windows and suggestions load limit 5 first", async () => {
  const bar = await readFile(new URL("../../apps/web/src/components/story/StoryBar.tsx", import.meta.url), "utf8");
  const avatar = await readFile(new URL("../../apps/web/src/components/story/StoryAvatar.tsx", import.meta.url), "utf8");
  const suggestions = await readFile(new URL("../../apps/web/src/components/feed/Suggestions.tsx", import.meta.url), "utf8");
  assert.match(bar, /useState\(15\)/);
  assert.match(bar, /stories\.slice\(0, visibleCount\)/);
  assert.match(avatar, /loading=\{priority \? undefined : "lazy"\}/);
  assert.match(suggestions, /suggestUsers\(1, 5\)/);
  assert.match(suggestions, /suggestUsers\(1, 20\)/);
});

test("story reply dock sits inside bottom on mobile and outside video on desktop", () => {
  assert.match(source, /\{isMobile && \(\s*<IsProfile/);
  assert.match(source, /desktopReplyDock/);
  assert.match(scss, /\.desktopReplyDock \{[\s\S]*?left: calc\(50% \+ var\(--active-w\) \* 0\.5 \+ 20px/);
  assert.match(scss, /env\(safe-area-inset-bottom\)/);
  assert.match(scss, /--card-h: min\(880px, calc\(100dvh - 36px\)\);/);
});
