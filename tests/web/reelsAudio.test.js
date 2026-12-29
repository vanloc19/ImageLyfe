import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reelsView = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
const slideCard = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelSlideCard.tsx', import.meta.url), 'utf8');

test('only a confirmed target can unmute during snap; comments block all playback', () => {
  assert.match(slideCard, /muted=\{!useSharedPool && !ownsPlayback \? true : undefined\}/);
  assert.match(slideCard, /silentPreview=\{silentPreview && !previewAudioAllowed\}/);
  assert.match(reelsView, /const onTouchMove = \(event: TouchEvent\) => \{\s*dragging = true;/);
  assert.match(reelsView, /getReleasedReelTarget\(\s*swipe\.top, top, swipe\.dy,/);
  assert.match(reelsView, /const onTouchEnd = \(event: TouchEvent\) => \{[\s\S]*?dragging = false;/);
  assert.match(reelsView, /const onScrollEnd = \(\) => \{\s*if \(dragging \|\| touchHeld\) return;/);
  assert.match(reelsView, /const \[isScrolling, setIsScrolling\] = useState\(false\)/);
  assert.match(reelsView, /const beginScroll = \(\) => \{\s*setIsScrolling\(true\);/);
  assert.match(reelsView, /const endScroll = \(\) => \{\s*setIsScrolling\(false\);/);
  const onScroll = reelsView.match(/const onScroll = \(\) => \{[\s\S]*?\n    \};/)?.[0] || '';
  assert.match(onScroll, /beginScroll\(\);/);
  assert.ok(onScroll.indexOf('beginScroll();') < onScroll.indexOf('scheduleSettle();'));
  const scheduleSettle = reelsView.match(/const scheduleSettle = [\s\S]*?\n    \};/)?.[0] || '';
  assert.ok(scheduleSettle.indexOf('endScroll();') > scheduleSettle.indexOf('commitActiveSlide('));
  const onScrollEnd = reelsView.match(/const onScrollEnd = \(\) => \{[\s\S]*?\n    \};/)?.[0] || '';
  assert.match(onScrollEnd, /endScroll\(\);/);
  for (const event of ['wheel', 'touchmove', 'touchend', 'touchcancel']) {
    assert.ok(reelsView.includes(`root.addEventListener("${event}", on`), `missing ${event} listener`);
    assert.ok(reelsView.includes(`root.removeEventListener("${event}", on`), `missing ${event} cleanup`);
  }
  assert.match(reelsView, /isScrolling=\{isScrolling\}/);
});

test('only a committed Home overlay can mount Reel media, without a second feed preload', () => {
  const feed = fs.readFileSync(new URL('../../apps/web/src/components/feed/HomeFeed.tsx', import.meta.url), 'utf8');
  assert.match(feed, /preload=\{!backgroundPaused && \(isVisible \|\|/);
  assert.match(reelsView, /\[canMountPlayers, setCanMountPlayers\] = useState\(!isOverlayMode\)/);
  assert.match(reelsView, /useLayoutEffect\(\(\) => \{\s*if \(!isOverlayMode\) return;\s*setCanMountPlayers\(true\)/);
  assert.match(reelsView, /canMountPlayers && shouldMountCard \? \(\s*<ReelSlideCard/);
});

test('silent handoff does not retain the preview mute as the settled user preference', () => {
  const player = fs.readFileSync(new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url), 'utf8');
  assert.match(player, /const desiredMuted = silentPreviewRef\.current \|\| policyMutedRef\.current \|\| baseDesiredMuted;/);
  assert.match(player, /if \(!silentPreviewRef\.current\) setIsMutedState\(desiredMuted\);/);
});
test('reel slide card gates autoplay and fallback audio on scroll activity and stale retries', () => {
  // Keep ownership stable: forcePaused stops playback, not autoPlay.
  assert.match(slideCard, /autoPlay=\{ownsPlayback\}/);
  assert.match(slideCard, /muted=\{!useSharedPool && !ownsPlayback \? true : undefined\}/);
  assert.ok(slideCard.includes('const ownsPlayback = isActive || silentPreview;'));
  assert.ok(slideCard.includes('[useSharedPool, ownsPlayback, videoEl]'));
  assert.ok(reelsView.includes('previewAudioAllowed={idx === incoming && idx === audioTarget}'));
  assert.match(slideCard, /suspended=\{false\}/);
  assert.doesNotMatch(slideCard, /autoPlay=\{isActive && !isScrolling\}/);
  assert.ok(slideCard.includes('const ownsAudio = (isActive && !isScrolling) || previewAudioAllowed;'));
  assert.ok(slideCard.includes('audio.muted = isVideoMuted || (!sharedAudioRef && !ownsAudio);'));
  assert.ok(slideCard.includes('delete audio.dataset.reelAudioOwner;'));
  assert.ok(slideCard.includes('runTrack &&\n      !pausedByOverlay'));
  assert.ok(slideCard.includes('preload={ownsPlayback || preloadNext ? "auto" : "none"}'));
  assert.ok(slideCard.includes('if (cancelled || retryBound) return;'));
  assert.ok(slideCard.includes('if (cancelled || !audio.paused || isActiveCallMediaLocked()) return;'));
});
