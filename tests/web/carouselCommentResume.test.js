import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const mediaCarousel = await readFile(
  new URL("../../apps/web/src/components/common/MediaCarousel.tsx", import.meta.url),
  "utf8",
);
const postModal = await readFile(
  new URL("../../apps/web/src/components/post/PostModal.tsx", import.meta.url),
  "utf8",
);
const homeFeed = await readFile(
  new URL("../../apps/web/src/components/feed/HomeFeed.tsx", import.meta.url),
  "utf8",
);
const homeClient = await readFile(
  new URL("../../apps/web/src/components/feed/HomeClient.tsx", import.meta.url),
  "utf8",
);

test("MediaCarousel supports initialIndex and applies initialVideoTime only to the initial slide until navigated", () => {
  assert.match(mediaCarousel, /initialIndex\?:\s*number/);
  assert.match(mediaCarousel, /const \[index, setIndex\] = useState\(clampedInitialIndex\)/);
  assert.match(mediaCarousel, /ref=\{idx === safeIndex \? videoRef : undefined\}/);
  assert.match(
    mediaCarousel,
    /!initialVideoTimeConsumed && idx === initialVideoTargetIndex\s*\?\s*initialVideoTime\s*:\s*0/,
  );
  assert.match(
    mediaCarousel,
    /if \(!initialVideoTimeConsumed && safeIndex !== initialVideoTargetIndex\)/,
  );
});

test("HomeFeed, HomeClient, and PostModal preserve active carousel slide index and video playback time when opening comments", () => {
  assert.match(homeFeed, /activeSlideRefs/);
  assert.match(homeFeed, /videoRefs\.current\[post\._id\] = el/);
  assert.match(
    homeFeed,
    /onOpenPostModal\(post,\s*activeVideoTime,\s*activeSlideIndex,\s*framePoster\)/,
  );
  assert.match(homeClient, /const \[currentSlideIndex, setCurrentSlideIndex\] = useState\(0\)/);
  assert.match(homeClient, /initialSlideIndex=\{currentSlideIndex\}/);
  assert.match(homeClient, /initialVideoTime=\{currentVideoTime\}/);
  assert.match(postModal, /initialSlideIndex\?:\s*number/);
  assert.match(postModal, /initialIndex=\{safeInitialSlideIndex\}/);
  assert.match(postModal, /mediaItems\[safeInitialSlideIndex\]/);
});
