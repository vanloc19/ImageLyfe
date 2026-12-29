import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), "utf8");

test("mobile story tap opens portal immediately and isolates single-author state from tray", () => {
  const storyStore = read("apps/web/src/store/story.ts");
  const storyContext = read("apps/web/src/contexts/StoryContext.tsx");
  const storyAvatar = read("apps/web/src/components/story/StoryAvatar.tsx");
  const storyBar = read("apps/web/src/components/story/StoryBar.tsx");
  const homeFeed = read("apps/web/src/components/feed/HomeFeed.tsx");

  // Single-author getStoryById must not overwrite global tray loading/error
  const getByIdPending = storyStore.match(/\.addCase\(getStoryById\.pending[\s\S]*?\}\)/)?.[0] || "";
  assert.match(getByIdPending, /state\.authorLoading\s*=\s*true;/);
  assert.doesNotMatch(getByIdPending, /state\.loading\s*=\s*true;/);
  const getByIdRejected = storyStore.match(/\.addCase\(getStoryById\.rejected[\s\S]*?\}\)/)?.[0] || "";
  assert.match(getByIdRejected, /state\.authorError\s*=/);
  assert.doesNotMatch(getByIdRejected, /state\.error\s*=/);

  // StoryContext uses monotonic request token, never drops taps during loading, and renders immediate pending/error portal shell
  assert.match(storyContext, /const openRequestTokenRef = useRef\(0\);/);
  assert.doesNotMatch(storyContext, /if \(isLoading\) return;/);
  assert.match(storyContext, /data-story-pending-shell="true"/);
  assert.match(storyContext, /data-story-modal-root="true"/);
  assert.match(storyContext, /Thử lại/);
  assert.match(storyContext, /if \(showModalRef\.current\)\s*\{\s*setPrefetchVersion/);

  // StoryAvatar must not drop taps while another Story is loading
  assert.doesNotMatch(storyAvatar, /isStoryContextLoading/);
  assert.match(storyAvatar, /touch-manipulation/);

  // StoryBar protects tray taps and prevents edge-swipe collisions
  assert.match(storyBar, /data-story-bar="true"/);
  assert.match(storyBar, /data-no-tab-swipe="true"/);
  assert.match(storyBar, /threshold=\{8\}/);
  assert.match(storyBar, /if \(error && stories\.length === 0\)/);

  // HomeFeed must not race StoryBar with an unseeded fetchStoryHome()
  assert.match(homeFeed, /seed:\s*getSessionFeedSeed\("story"\)/);
});

test("mobile edge-swipe follows bottom nav order with strict conflict guards and media stop", () => {
  const swipeHook = read("apps/web/src/hooks/useMobileTabSwipe.ts");
  const mainContent = read("apps/web/src/templates/MainContent.tsx");
  const mediaCarousel = read("apps/web/src/components/common/MediaCarousel.tsx");
  const homeClient = read("apps/web/src/components/feed/HomeClient.tsx");

  assert.match(swipeHook, /return \["\/", "\/reels", "\/messages", "\/explore", profileHref\];/);
  assert.match(swipeHook, /if \(currentPath\.startsWith\("\/reels"\)\) return 1;/);
  assert.match(swipeHook, /RIGHT_EDGE_PX\s*=\s*48/);
  assert.match(swipeHook, /LEFT_EDGE_PX\s*=\s*56/);
  assert.match(swipeHook, /\[data-story-modal-root="true"\]/);
  assert.match(swipeHook, /\[data-reels-overlay="true"\]/);
  assert.match(swipeHook, /ig-mobile-comment-open/);
  assert.match(swipeHook, /ig-post-modal-open/);
  assert.match(swipeHook, /\[data-story-bar="true"\]/);
  assert.match(swipeHook, /\[data-media-carousel="true"\]/);
  assert.match(swipeHook, /stopActiveMediaBeforeTabChange/);
  assert.match(swipeHook, /saveHomeScrollForReturn/);
  assert.match(swipeHook, /consumeSavedHomeScroll/);

  assert.match(mainContent, /data-tab-swipe-preview="true"/);
  assert.match(mainContent, /data-tab-swipe-label/);
  assert.match(mediaCarousel, /data-media-carousel="true"/);
  assert.match(homeClient, /consumeSavedHomeScroll/);
  assert.match(homeClient, /allowShowOnCurrentScroll = isQuickFlickUp/);
  assert.match(homeClient, /pausedWhileHolding/);
  assert.match(homeClient, /isMobileTouch && \(isTouching \|\| !allowShowOnCurrentScroll\)/);
  assert.doesNotMatch(homeClient, /upScrollAfterRelease/);
});

test("Home ignores modal scroll resets and keeps rounded mobile video frames", () => {
  const client = read("apps/web/src/components/feed/HomeClient.tsx");
  const css = read("apps/web/src/components/feed/HomeFeed.module.scss");
  const scroll = client.slice(client.indexOf("const handleScroll ="), client.indexOf("const currentScrollY = window.scrollY"));
  assert.match(scroll, /document.body.classList.contains\("modal-open"\)/);
  assert.doesNotMatch(css.match(/\.homeVideoFrame \{[\s\S]*?\n\}/)[0], /border-radius: 0/);
});

test("mobile Home posts disable carousel auto-advance, hide video duration bar, and open Reels overlay only on video tap", () => {
  const homeFeed = read("apps/web/src/components/feed/HomeFeed.tsx");
  const homeClient = read("apps/web/src/components/feed/HomeClient.tsx");
  const mediaCarousel = read("apps/web/src/components/common/MediaCarousel.tsx");
  const reelsView = read("apps/web/src/components/reels/ReelsView.tsx");

  assert.doesNotMatch(homeFeed, /\bautoAdvance\b/);
  assert.match(homeFeed, /showProgressBar=\{!isMobileView\}/);
  assert.match(homeFeed, /onOpenVideoReels/);
  assert.match(mediaCarousel, /showProgressBar=\{showProgressBar\}/);
  assert.match(mediaCarousel, /onVideoClick\?: \(/);
  assert.match(homeClient, /videoReelsOverlay/);
  assert.match(reelsView, /data-reels-overlay/);
  assert.match(reelsView, /overlayHeader/);
  // ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
  assert.match(reelsView, /const useReelPool = !isOverlayMode \|\| \(isMobile && requiresMediaGestureElement\(\)\);/);
  assert.match(reelsView, /useSharedPool=\{useReelPool\}/);
  assert.match(reelsView, /buildClipInsetFromRect/);
  assert.doesNotMatch(reelsView, /overlayCommentBar/);
  assert.doesNotMatch(reelsView, /Viết bình luận\.\.\./);
  assert.match(homeClient, /backgroundPaused=\{videoReelsLocked\}/);
  assert.match(homeFeed, /autoPlay=\{isVisible && !backgroundPaused\}/);
  assert.match(homeFeed, /suspended=\{Boolean\(backgroundPaused\)\}/);
  assert.match(homeFeed, /forcePaused=\{Boolean\(backgroundPaused\)\}/);
  assert.doesNotMatch(reelsView, /isOverlayMode\s*\?\s*idx === activeIndex/);
  assert.match(reelsView, /const distance = Math.abs\(idx - previewIndex\)/);
  assert.match(reelsView, /shouldMountCard = idx === activeIndex \|\| distance <= 3/);
  assert.match(reelsView, /preloadVideo=\{idx >= previewIndex - 1 && idx <= previewIndex \+ 3\}/);
  const videoPlayer = read("apps/web/src/components/common/VideoPlayer.tsx");
  const slideCard = read("apps/web/src/components/reels/ReelSlideCard.tsx");
  assert.match(videoPlayer, /forcePaused\?: boolean;/);
  assert.match(videoPlayer, /if \(!isVideoFrameVisibleForPoster\) \{\s*setPosterDismissed\(false\);/);
  assert.match(slideCard, /forcePaused=\{pausedByOverlay \|\| \(isScrolling && !silentPreview\)\}/);
  assert.doesNotMatch(homeClient, /if \(!mobileCommentLocked && !videoReelsLocked\) return;\s*acquireVideoModalLock\(\)/);
});

test("rendering a prefetched Reel poster reuses the same ImageKit request", async () => {
  const { getVideoPosterUrl, getOptimizedImageUrl } = await import("../../apps/web/src/utils/mediaUrl.ts");
  const poster = getVideoPosterUrl("/video.mp4", "https://ik.imagekit.io/example/reel.jpg");
  assert.equal(getOptimizedImageUrl(poster, undefined, "feed"), poster);
});

test("Reel previews use the selected video's poster and only load adjacent video when needed", () => {
  const card = read("apps/web/src/components/reels/ReelSlideCard.tsx");
  const player = read("apps/web/src/components/common/VideoPlayer.tsx");
  assert.match(card, /getVideoPosterUrl\(videoUrl, videoMedia\?\.posterUrl \|\| reel\.posterUrl\)/);
  assert.match(card, /posterUrl=\{posterUrl\}/);
  assert.match(card, /muted=\{!useSharedPool && !ownsPlayback \? true : undefined\}/);
  assert.match(player, /preloadPreview && !expectsPoster/);
  assert.match(card, /autoPlay=\{ownsPlayback\}/);
  assert.match(card, /forcePaused=\{pausedByOverlay \|\| \(isScrolling && !silentPreview\)\}/);
  assert.match(player, /shouldAttachLocalSrc && hasFirstFrame/);
  assert.match(player, /keepLocalPreview = shouldUseSharedPool && !sharedFrameReady &&/);
  assert.match(player, /!shouldUseSharedPool \|\| keepLocalPreview/);
});

test("Home and Reels comments pause the same player without tearing down the active modal", () => {
  const view = read("apps/web/src/components/reels/ReelsView.tsx");
  const card = read("apps/web/src/components/reels/ReelSlideCard.tsx");
  assert.match(view, /pausedByOverlay=\{mobileCommentOpen\}/);
  assert.match(card, /autoPlay=\{ownsPlayback\}/);
  assert.match(card, /forcePaused=\{pausedByOverlay \|\| \(isScrolling && !silentPreview\)\}/);
  // Releasing the global lock stops all modal videos, including the still-open Home Reel.
  assert.doesNotMatch(view, /(?:acquire|release)VideoModalLock\(/);
  assert.doesNotMatch(card, /\[useSharedPool, isActive, pausedByOverlay, videoEl\]/);
});

test("mobile Story thumbs, header, typography, and safe-area stay consistent across iOS and Android", () => {
  const storyAvatar = read("apps/web/src/components/story/StoryAvatar.tsx");
  const addStory = read("apps/web/src/components/story/AddStoryItem.tsx");
  const skeleton = read("apps/web/src/components/story/StoryBarSkeleton.tsx");
  const globalCss = read("apps/web/src/styles/global.css");
  const homeClient = read("apps/web/src/components/feed/HomeClient.tsx");
  const homeClientCss = read("apps/web/src/components/feed/HomeClient.module.scss");
  const navCss = read("apps/web/src/components/navigation/NavigationSidebar.module.scss");
  const postModalCss = read("apps/web/src/components/post/PostModal.module.scss");

  // Exact geometry parity between real avatar, add-story item, and loading skeleton (82px mobile / PC untouched)
  assert.match(storyAvatar, /w-\[82px\] h-\[82px\] sm:w-\[4\.125rem\] sm:h-\[4\.125rem\]/);
  assert.match(addStory, /w-\[82px\] h-\[82px\] sm:w-16 sm:h-16/);
  assert.match(skeleton, /w-\[82px\] h-\[82px\] sm:w-\[4\.125rem\] sm:h-\[4\.125rem\]/);
  assert.match(storyAvatar, /object-\[50%_20%\]/);
  assert.match(addStory, /object-\[50%_20%\]/);

  // Branded wordmark & safe-area consistency on mobile header and bottom nav
  assert.match(homeClient, /<ImagelyfeLogo variant="wordmark" fontSize="1\.65rem" \/>/);
  assert.match(homeClientCss, /env\(safe-area-inset-top, 0px\)/);
  assert.match(navCss, /max\(env\(safe-area-inset-bottom, 0px\), var\(--pwa-bottom-inset, 0px\)\)/);

  // Preserves original dark theme background (#0c1014) + consistent text scaling + tabular action counts
  assert.doesNotMatch(globalCss, /--ig-primary-background:\s*#000000/);
  assert.match(globalCss, /-webkit-text-size-adjust:\s*100%;/);
  assert.match(postModalCss, /font-variant-numeric:\s*tabular-nums;/);
});
