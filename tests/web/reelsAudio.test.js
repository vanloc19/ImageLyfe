import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reelsView = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
const slideCard = fs.readFileSync(new URL('../../apps/web/src/components/reels/ReelSlideCard.tsx', import.meta.url), 'utf8');

test('reels scroll activity commits the incoming slide early without pausing the outgoing video', () => {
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

test('reel slide card gates autoplay and fallback audio on scroll activity and stale retries', () => {
  // TikTok keeps the outgoing Reel playing through the swipe; only fallback
  // audio is gated on scroll activity.
  assert.match(slideCard, /autoPlay=\{isActive\}/);
  assert.match(slideCard, /suspended=\{false\}/);
  assert.doesNotMatch(slideCard, /autoPlay=\{isActive && !isScrolling\}/);
  assert.match(slideCard, /\}, \[isActive, isScrolling\]\);/);
  assert.ok(slideCard.includes('isActive &&\n      !isScrolling &&\n      !pausedByOverlay'));
  assert.match(slideCard, /if \(cancelled \|\| retryBound\) return;/);
  assert.match(slideCard, /if \(cancelled \|\| !audio\.paused \|\| isActiveCallMediaLocked\(\)\) return;/);
  assert.match(slideCard, /\}, \[fallbackTrack, isActive, isScrolling, pausedByOverlay, isVideoPlaying, isVideoMuted\]\);/);
});
