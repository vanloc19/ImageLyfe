import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../../apps/web/src/components/story/StoryViewer.tsx", import.meta.url),
  "utf8",
);
const modalSource = await readFile(
  new URL("../../apps/web/src/components/story/StoryModal.tsx", import.meta.url),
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

test("StoryViewer renders cover side-card thumbnails for portrait and contain for landscape without blur strips", async () => {
  const detailPage = await readFile(
    new URL("../../apps/web/src/app/(main)/story/[id]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /sideBgBlur|sideBgContain/);
  assert.doesNotMatch(scss, /\.sideBgBlur|\.sideBgContain/);
  assert.match(source, /sideThumbLandscape\[item\.author\._id\] \? "contain" : "cover"/);
  assert.match(scss, /\.sideBg\s*\{[\s\S]*?object-fit:\s*cover;/);
  assert.match(scss, /\.sideBgLandscape\s*\{[\s\S]*?object-fit:\s*contain;/);
  assert.match(scss, /\.storyRoot\s*\{[\s\S]*?background:\s*var\(--ig-primary-background,\s*#0c1014\);/);
  assert.match(detailPage, /<LoadingSpinner \/>/);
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
  assert.equal(calls.length, 4, "expected ref and onLoad measurement on active/inactive image slides");
  const completeGuards = source.match(/img\.complete\s*&&\s*img\.naturalWidth\s*>\s*0\s*&&\s*img\.naturalHeight\s*>\s*0/g) || [];
  assert.equal(completeGuards.length, 3, "expected img.complete guards on active/inactive image slides and side-card thumbnail");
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

test("inactive video posters do not overwrite authoritative video dimensions", () => {
  assert.match(source, /if \(fromPoster && existing\) return;/);
  assert.match(source, /\(fromPoster && prevStyles\[storyId\]\) \|\|/);
  assert.match(source, /img\.naturalHeight,\s*true\s*\);/);
});

test("desktop Story click toggles pause/resume without navigating, mobile tap still navigates", () => {
  assert.match(source, /if \(!isMobile && e\.pointerType === "mouse"\) return;/);
  assert.match(
    source,
    /const handleCardPointerUp = \(e: React\.PointerEvent<HTMLDivElement>\) => \{\s*if \(isMobile\) return;[\s\S]*?if \(start\.pointerType === "mouse" && absDx < 12 && absDy < 12\) \{[\s\S]*?setIsPlaying\(\(prev\) => !prev\);[\s\S]*?return;/
  );
  assert.match(source, /Mobile quick tap uses the same smooth CubeIn rotation as swiping/);
  assert.match(source, /triggerCubeTap\(relX < 0\.5 \? "prev" : "next"\);/);
});

test("mobile portrait story media fills screen, landscape stays contained", async () => {
  const types = await readFile(
    new URL("../../apps/web/src/components/story/StoryTypes.ts", import.meta.url),
    "utf8",
  );
  assert.match(types, /if \(isMobileViewport\) return ratio < 1 \? "object-cover" : "object-contain";/);
});

test("a confirmed cube starts its destination on release, not in the transition-end callback", () => {
  const finish = source.slice(source.indexOf("const finishCubeSnap"), source.indexOf("// Immediately align"));
  assert.ok(finish.includes("resetCubeInlineStyles()"));
  assert.doesNotMatch(finish, /onCommit(?:Slide|AuthorSwitch)Ref\.current/);
  const snap = source.slice(source.indexOf("const startCubeSnap"), source.indexOf("// Mobile gestures:"));
  assert.match(snap, /if \(shouldCommit\) commitCubeTarget\(dir\)/);
  assert.match(snap, /pendingTapSnapRef\.current = \{ dir,[\s\S]*commitCubeTarget\(dir\)/);
});

test("a mobile hold that turns into an author swipe suspends only the gesture, not play intent", () => {
  const hold = source.slice(source.indexOf("holdPauseTimerRef.current = window.setTimeout"), source.indexOf("// Window-level pointermove"));
  assert.match(hold, /if \(isMobile\) onCubeInteractingChangeRef\.current\?\.\(true\);\s*else setIsPlaying\(false\);/);
  const release = source.slice(source.indexOf("const handleEnd = (e: PointerEvent"), source.indexOf("const onUp = (e: PointerEvent"));
  assert.match(release, /if \(wasPausedByHoldRef\.current\)[\s\S]*onCubeInteractingChangeRef\.current\?\.\(false\)/);
  assert.doesNotMatch(release, /setIsPlaying\(true\)/);
});

test("calls suspend both Story viewers without releasing the pooled owner or overwriting manual pause", async () => {
  const highlight = await readFile(new URL("../../apps/web/src/components/story/HighlightViewerModal.tsx", import.meta.url), "utf8");
  assert.match(modalSource, /const effectivePlaying = isPlaying && !isViewersOpen && !isCubeDragging && !callLocked/);
  assert.match(highlight, /const effectivePaused =\s*paused \|\| callLocked/);
  for (const viewer of [modalSource, highlight]) {
    assert.match(viewer, /useSyncExternalStore\(\s*subscribeActiveCallMediaLock,\s*isActiveCallMediaLocked/);
  }
});

test("a Story author change cannot start a clip outside the viewer's mute and call policy", async () => {
  const context = await readFile(new URL("../../apps/web/src/contexts/StoryContext.tsx", import.meta.url), "utf8");
  const change = context.slice(context.indexOf("const getImmediateAuthorStories"), context.indexOf("const handleNextAuthor"));
  assert.ok(change.includes("applyImmediateAuthor"));
  assert.ok(!change.includes("prepareStoryVideoOnGesture("), "the pooled host applies the viewer's policy on commit");
});

test("late Story callbacks cannot pause a video reclaimed by another slide", () => {
  const player = modalSource.slice(modalSource.indexOf("const isStaleVideoRun"), modalSource.indexOf("// Progress is clock-driven"));
  assert.ok(player.includes("videoRef.dataset.poolOwner !== expectedOwner"));
  assert.doesNotMatch(player, /if \(isStaleVideoRun\(\)\) \{\s*try \{\s*videoRef\.pause\(\)/);
});

test("the outgoing Story keeps its last video frame before the pool switches owners", () => {
  const commit = source.slice(source.indexOf("const commitCubeTarget"), source.indexOf("const finishCubeSnap"));
  assert.match(commit, /video\.dataset\.poolOwner[\s\S]*drawImage\(video,[\s\S]*onCommitSlideRef\.current/);
  assert.doesNotMatch(commit, /toDataURL|toBlob/);
  assert.ok(source.includes("<canvas") && source.includes("hidden={isPrimary}"));
});

test("closing Story clears both audio nodes even after swapping their roles", () => {
  const close = modalSource.slice(modalSource.indexOf("const handleClose"), modalSource.indexOf("// Synchronously stop all pooled"));
  assert.ok(close.includes("stopAndClearAudio(getStandbyAudio())"));
  assert.ok(close.includes("const primary = primaryAudioRef.current;") && close.includes("stopAndClearAudio(primary)"));
});

test("the active Highlight restores the mute preference on ref reattachment", async () => {
  const highlight = await readFile(new URL("../../apps/web/src/components/story/HighlightViewerModal.tsx", import.meta.url), "utf8");
  const playback = highlight.slice(highlight.indexOf("// Sync HTMLVideoElement"), highlight.indexOf("const handleTouchStart"));
  assert.ok(playback.includes("videoEl.muted = muted;") && playback.indexOf("videoEl.muted = muted;") < playback.indexOf("videoEl.play()"));
});

test("a cancelled Highlight swipe never selects another album", async () => {
  const highlight = await readFile(new URL("../../apps/web/src/components/story/HighlightViewerModal.tsx", import.meta.url), "utf8");
  const end = highlight.slice(highlight.indexOf("const handleTouchEnd"), highlight.indexOf("const canGoPrev"));
  assert.match(end, /e\.type === "touchcancel"[\s\S]*setDragX\(0\);\s*return;[\s\S]*selectAlbum/);
});

test("a reversed Highlight swipe uses the release point even if the last move was coalesced", async () => {
  const highlight = await readFile(new URL("../../apps/web/src/components/story/HighlightViewerModal.tsx", import.meta.url), "utf8");
  const end = highlight.slice(highlight.indexOf("const handleTouchEnd"), highlight.indexOf("const canGoPrev"));
  assert.match(end, /e\.changedTouches\[0\]\.clientX - start\.x/);
  assert.doesNotMatch(end, /if \(dragX [<>]/);
});

test("a Story release back at the starting point cannot commit the last drag position", () => {
  const release = source.slice(source.indexOf("const handleEnd = (e: PointerEvent"), source.indexOf("startCubeSnap(dir, wantsCommit)"));
  assert.ok(release.includes("e.clientX - start.x"));
  assert.ok(!release.includes("const progress = cubeActiveRef.current.progress"));
});

test("mobile story swipe uses custom 3D cube hinge with per-face chrome and no scroll-snap", () => {
  assert.doesNotMatch(scss, /scroll-snap-type:\s*x\s+mandatory/);
  assert.doesNotMatch(scss, /\.storyTrack\b/);
  assert.match(scss, /\.storyCubeViewport\s*\{[\s\S]*?perspective:\s*3200px;/);
  assert.match(scss, /\.storyCubeFace\s*\{[\s\S]*?contain:\s*layout paint;[\s\S]*?backface-visibility:\s*hidden;/);
  assert.match(scss, /\.bottomReplyOverlay\s*\{[\s\S]*?z-index:\s*40;/);
  assert.match(scss, /\.mobileLandscapeBackdrop\s*\{[\s\S]*?object-fit:\s*cover;/);
  assert.match(source, /function getCubeFaceGeometry\(/);
  assert.match(source, /rotateY\(/);
  assert.match(source, /transformOrigin:\s*"right center"/);
  assert.match(source, /transformOrigin:\s*"left center"/);
  assert.match(source, /data-story-cube-viewport/);
  assert.match(source, /data-story-cube-face=\{role\}/);
  assert.match(source, /renderMobileCubeFace\(currentFaceData, "current"\)/);
  assert.match(source, /renderMobileCubeFace\(targetFaceData, "target"\)/);
  assert.match(source, /const CUBE_SNAP_DURATION_MS = 260;/);
  assert.match(source, /const showInnerAmbient = Boolean\(\s*!isMobile\s*&&/);
  assert.match(source, /applyCubeFrame\(dir, 1, false\);/);
  assert.match(modalSource, /const currentIndexRef = useRef<number>\(initialIndex\);/);
  assert.match(modalSource, /if \(isSwitchingAuthor && \(!stories \|\| stories\.length === 0\)\)/);
  assert.match(modalSource, /img\.decode\(\)\.catch\(\(\) => \{\}\)/);
  assert.doesNotMatch(source, /--story-chrome-opacity/);
});

test("story view updates atomically without Mongoose save VersionError and guards virtual socket IDs", async () => {
  const storyService = await readFile(
    new URL("../../services/social/services/story.service.js", import.meta.url),
    "utf8",
  );
  const socialSocket = await readFile(
    new URL("../../services/social/sockets/social.socket.js", import.meta.url),
    "utf8",
  );
  assert.match(storyService, /mongoose\.isValidObjectId\(storyId\)/);
  assert.match(storyService, /Story\.findOneAndUpdate\(/);
  assert.doesNotMatch(storyService, /story\.save\(\)/);
  assert.match(socialSocket, /if \(isVirtualStoryId\(storyId\)\)/);
});

test("story tray paginates by 10 authors with fresh F5 seed, ETag/304 cache, viewed-last ordering, and suggestions load limit 5 first", async () => {
  const bar = await readFile(new URL("../../apps/web/src/components/story/StoryBar.tsx", import.meta.url), "utf8");
  const avatar = await readFile(new URL("../../apps/web/src/components/story/StoryAvatar.tsx", import.meta.url), "utf8");
  const suggestions = await readFile(new URL("../../apps/web/src/components/feed/Suggestions.tsx", import.meta.url), "utf8");
  const homeService = await readFile(new URL("../../apps/web/src/services/HomeService.ts", import.meta.url), "utf8");
  const homeController = await readFile(new URL("../../services/social/controllers/home.controller.js", import.meta.url), "utf8");
  const homeGate = await readFile(new URL("../../apps/web/src/components/feed/HomeGate.tsx", import.meta.url), "utf8");
  const protectedRoute = await readFile(new URL("../../apps/web/src/components/auth/ProtectedRoute.tsx", import.meta.url), "utf8");

  assert.match(bar, /seed:\s*getSessionFeedSeed\("story"\)/);
  assert.match(bar, /loadNextStoryPage/);
  assert.match(bar, /getAccessToken\(\)/);
  assert.match(avatar, /data-avatar-fallback="true"/);
  assert.match(homeService, /limit:\s*String\(limit\)/);
  assert.match(homeService, /options\?\.forceFresh \|\| !seed \? \{ cache: "no-store" as const \} : \{\}/);
  assert.match(homeController, /rawLimit = Number\.parseInt\(String\(req\.query\.limit \|\| "10"\), 10\)/);
  assert.match(homeController, /const effectiveSeed = hasClientSeed \? parsedSeed : createFreshFeedSeed\(\);/);
  assert.match(homeController, /const effectiveSeed = parsedSeed \|\| createFreshFeedSeed\(\);/);
  assert.match(homeController, /return sendJsonWithEtag\(req, res, payload, parsedSeed > 0 \? 15 : 0\);/);
  assert.match(homeController, /return \[\.\.\.own, \.\.\.unviewed, \.\.\.viewed\];/);
  assert.match(homeController, /totalAuthors:\s*allGroups\.length/);
  assert.match(homeController, /hasMore:\s*start \+ limit < allGroups\.length/);
  assert.match(homeGate, /hasHomeSessionBooted/);
  assert.doesNotMatch(protectedRoute, /pathname === "\/" &&[\s\S]*?return <LoadingSpinner \/>/);
  assert.match(storyContext, /isHomeQueueRef\.current/);
  assert.match(avatar, /loading=\{priority \? undefined : "lazy"\}/);
  assert.match(suggestions, /suggestUsers\(1, 5\)/);
  assert.match(suggestions, /suggestUsers\(1, 20\)/);
});

test("story reply dock sits inside bottom on mobile and outside video on desktop", () => {
  assert.doesNotMatch(modalSource, /scrollSnapType/);
  assert.match(source, /fallback=\{\s*isMobile \? \(/);
  assert.match(source, /\{!isMobile && !isOwner && \(/);
  assert.match(source, /desktopReplyDock/);
  assert.match(scss, /\.desktopReplyDock \{[\s\S]*?left: calc\(50% \+ var\(--active-w\) \* 0\.5 \+ 20px/);
  assert.match(scss, /\.desktopReplyDock \{[\s\S]*?width: clamp\(320px, 24vw, 400px\);/);
  assert.match(scss, /height: calc\(100% - 58px - env\(safe-area-inset-bottom\)\);/);
  assert.match(scss, /\.bottomReplyOverlay \{[\s\S]*?min-height: 38px;/);
  assert.match(scss, /--card-h: min\(880px, calc\(100dvh - 36px\)\);/);
});

test("server responseCache supports weak ETag 304 and scoped notification invalidation", async () => {
  const {
    setCache,
    getCache,
    invalidateNotificationCaches,
    sendJsonWithEtag,
  } = await import("@imagelyfe/common");
  setCache("notif:u1:all:20", { ok: true }, 60_000);
  setCache("notif:u2:all:20", { ok: true }, 60_000);
  assert.deepEqual(getCache("notif:u1:all:20"), { ok: true });
  invalidateNotificationCaches("u1");
  assert.equal(getCache("notif:u1:all:20"), undefined);
  assert.deepEqual(getCache("notif:u2:all:20"), { ok: true });

  const makeRes = () => {
    const headers = {};
    let statusCode = 0;
    let body = null;
    return {
      headers,
      get statusCode() { return statusCode; },
      get body() { return body; },
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      status(code) { statusCode = code; return this; },
      type() { return this; },
      send(b) { body = b; return this; },
      end() { body = ""; return this; },
    };
  };
  const payload = { success: true, items: [1, 2, 3] };
  const res1 = makeRes();
  sendJsonWithEtag({ headers: {} }, res1, payload, 15);
  assert.equal(res1.statusCode, 200);
  assert.ok(res1.headers.etag?.startsWith('W/"'));
  const res2 = makeRes();
  sendJsonWithEtag({ headers: { "if-none-match": res1.headers.etag } }, res2, payload, 15);
  assert.equal(res2.statusCode, 304);
  assert.equal(res2.body, "");
});

test("video and story durations are cached across VideoPlayer, StoryModal, StoryContext, and Story API ETag", async () => {
  const durationCache = await readFile(new URL("../../apps/web/src/utils/mediaDurationCache.ts", import.meta.url), "utf8");
  const videoPlayer = await readFile(new URL("../../apps/web/src/components/common/VideoPlayer.tsx", import.meta.url), "utf8");
  const storyController = await readFile(new URL("../../services/social/controllers/story.controller.js", import.meta.url), "utf8");

  assert.match(durationCache, /ig_media_duration_cache_v1/);
  assert.match(durationCache, /MAX_ENTRIES = 500/);
  assert.match(durationCache, /export function getCachedMediaDuration/);
  assert.match(durationCache, /export function setCachedMediaDuration/);
  assert.match(durationCache, /export function primeMediaDurationsFromItems/);
  assert.match(videoPlayer, /getCachedMediaDuration\(expectedSrc\)/);
  assert.match(videoPlayer, /setCachedMediaDuration\(compatibleSrc/);
  assert.match(modalSource, /getCachedMediaDuration\(s\.mediaUrl\)/);
  assert.match(modalSource, /setCachedMediaDuration\(s\.mediaUrl, videoRef\.duration\)/);
  assert.match(storyContext, /getCachedMediaDuration\(mediaUrl\)/);
  assert.match(storyContext, /setCachedMediaDuration\(mediaUrl, s\.videoDuration\)/);
  assert.match(storyController, /sendJsonWithEtag\(req, res, cachedStoryUser, 30\)/);
});
