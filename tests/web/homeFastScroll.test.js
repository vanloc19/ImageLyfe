import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const virtualizer = await readFile(
  new URL("../../apps/web/src/hooks/useVirtualizer.ts", import.meta.url),
  "utf8",
);
const home = await readFile(
  new URL("../../apps/web/src/components/feed/HomeClient.tsx", import.meta.url),
  "utf8",
);

test("Home keeps virtual feed mounted while next-page pagination is loading", () => {
  assert.match(home, /setPosts\(\(prev\)\s*=>\s*\[\.\.\.prev,\s*\.\.\.newPosts\]\)/);
  assert.match(home, /loading=\{loadingMore\}/);
  assert.match(home, /\{loading\s*\?\s*\(/);
  assert.match(home, /<VirtualizedPostList/);
  assert.match(home, /setLoading\(true\)/);
  assert.match(home, /if \(!hadInstantData\) setLoading\(true\)/);
});

test("virtualizer compensates measured height changes above the current anchor", () => {
  assert.match(virtualizer, /if \(idx < anchorIndex\)/);
  assert.match(virtualizer, /window\.scrollTo\(\{\s*top: nextTop/);
  assert.match(virtualizer, /itemHeightsRef\.current\.set\(idx, height\)/);
});
