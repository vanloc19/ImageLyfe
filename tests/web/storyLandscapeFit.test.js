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

test("desktop Story landscape fit follows the active video's measured dimensions", () => {
  assert.match(source, /activeRatio\s*>\s*1\.12/);
  assert.match(source, /mediaDimsRef\.current\[s\._id\]\s*=\s*dim/);
  assert.match(source, /getStoryMediaFit\(\s*video\.videoWidth,\s*video\.videoHeight,/);
  assert.match(source, /storyFitStyles\[s\._id\]\s*\|\|\s*\(isMobile\s*\?\s*"object-contain"\s*:\s*"object-cover"\)/);
  assert.match(source, /style=\{stageCssVars\}/);
});

test("a pooled video claim reports already-loaded source dimensions to its new Story", () => {
  assert.match(host, /video\.videoWidth\s*>\s*0\s*&&\s*video\.videoHeight\s*>\s*0/);
  assert.match(host, /if \(video\.videoWidth > 0 && video\.videoHeight > 0\)\s*\{\s*onLoadedMetadataRef\.current\(video\);\s*\}/);
});
