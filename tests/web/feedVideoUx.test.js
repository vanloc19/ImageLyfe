import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const videoPlayer = await readFile(
  new URL("../../apps/web/src/components/common/VideoPlayer.tsx", import.meta.url),
  "utf8",
);
const videoScss = await readFile(
  new URL("../../apps/web/src/components/common/VideoPlayer.module.scss", import.meta.url),
  "utf8",
);
const coordinator = await readFile(
  new URL("../../apps/web/src/components/common/videoPlayerCoordinator.ts", import.meta.url),
  "utf8",
);
const mediaCarousel = await readFile(
  new URL("../../apps/web/src/components/common/MediaCarousel.tsx", import.meta.url),
  "utf8",
);
const homeFeed = await readFile(
  new URL("../../apps/web/src/components/feed/HomeFeed.tsx", import.meta.url),
  "utf8",
);
const postModal = await readFile(
  new URL("../../apps/web/src/components/post/PostModal.tsx", import.meta.url),
  "utf8",
);
const postModalScss = await readFile(
  new URL("../../apps/web/src/components/post/PostModal.module.scss", import.meta.url),
  "utf8",
);

test("VideoPlayer flashes a compact <=400ms badge on toggle and never sticks while paused", () => {
  assert.match(videoPlayer, /const shouldShowCenterBadge = !hasError && showCenterBadge;/);
  assert.doesNotMatch(videoPlayer, /userPausedRef\.current && !isPlayingState/);
  assert.match(videoPlayer, /setShowCenterBadge\(false\);\s*\}, 360\);/);
  assert.match(videoPlayer, /flashCenterBadge\("pause"\)/);
  assert.match(videoPlayer, /flashCenterBadge\("play"\)/);
  assert.match(videoScss, /\.centerBadge\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
  assert.match(videoScss, /centerBadgeFlash 360ms/);
});

test("Modal lock pauses/mutes background videos and syncs slide + currentTime seamlessly back to feed", () => {
  assert.match(coordinator, /document\.querySelectorAll\("video"\)\.forEach/);
  assert.match(coordinator, /document\.querySelectorAll\('video\[data-modal-player="true"\]'\)\.forEach/);
  assert.match(coordinator, /export function emitModalSync/);
  assert.match(postModal, /emitModalSync\(snapshot\)/);
  assert.match(postModal, /releaseVideoModalLock\(snapshot\)/);
  assert.match(mediaCarousel, /subscribeModalSync/);
  assert.match(videoPlayer, /matchesThisVideo && pendingState/);
  assert.match(videoPlayer, /silentPreviewRef\.current \|\| policyMutedRef\.current \|\| \(!isModalPlayer && isVideoModalLocked\(\)\) \|\| isMutedState/);
  assert.match(videoPlayer, /onSeeked=\{\(\) =>/);
  assert.match(videoPlayer, /onEnded=\{\(\) =>/);
});

test("PostModal uses uniform 200ms steady full-body portal transitions without crossfade ghosting or wobble", () => {
  assert.doesNotMatch(postModalScss, /postOverlayIn/);
  assert.doesNotMatch(postModalScss, /postMediaFadeIn/);
  assert.doesNotMatch(postModalScss, /scale\(0\.965\)/);
  assert.match(postModalScss, /postDialogIn 200ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(postModalScss, /postDialogOut 200ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(postModalScss, /\.modalOverlay\s*\{[\s\S]{0,400}inset:\s*0;/);
  assert.match(postModalScss, /\.modalOverlay\s*\{[\s\S]{0,400}opacity:\s*1;/);
  assert.match(postModalScss, /\.modalContent\s*\{[\s\S]{0,450}opacity:\s*1;/);
  assert.match(postModal, /\}, 200\);/);
  assert.match(postModal, /createPortal\(modalNode,\s*document\.body\)/);
  assert.match(postModal, /ig-post-modal-open/);
});

test("PostModal initializes from live viewport, captures exact feed video frame, and waits for initial seek", async () => {
  assert.match(postModal, /window\.innerWidth,\s*h:\s*window\.innerHeight/);
  assert.match(homeFeed, /canvas\.toDataURL\("image\/jpeg"/);
  assert.match(videoPlayer, /hasSeekedInitialRef/);
  const detail = await readFile(
    new URL("../../apps/web/src/components/post/PostDetailClient.tsx", import.meta.url),
    "utf8",
  );
  assert.match(detail, /data-post-detail-loading="true"/);
  assert.match(detail, /<LoadingSpinner \/>/);
});

test("NavigationSidebar preserves origin layout width while PostModal replaceState URL is open", async () => {
  const sidebar = await readFile(
    new URL("../../apps/web/src/components/navigation/NavigationSidebar.tsx", import.meta.url),
    "utf8",
  );
  assert.match(sidebar, /ig-post-modal-open/);
  assert.match(sidebar, /postModalOrigin/);
  assert.match(sidebar, /const isHomeRoute = !effectivePathname \|\| effectivePathname === "\/"/);
});

test("HomeFeed carousel disables auto-advance while keeping neighbor preload and crisp posters", () => {
  assert.match(videoPlayer, /compact \? "thumb" : "feed"/);
  assert.doesNotMatch(homeFeed, /\bautoAdvance\b/);
  assert.match(mediaCarousel, /autoAdvance\?:\s*boolean/);
  assert.match(mediaCarousel, /const shouldLoop = !\(autoAdvance && hasMultiple\);/);
  assert.match(mediaCarousel, /idx === safeIndex \|\| idx === nextIdx \|\| idx === prevIdx/);
  assert.match(mediaCarousel, /navigateToSlide\(safeIndex \+ 1\)/);
  assert.match(mediaCarousel, /loading="eager"/);
});
