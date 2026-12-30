import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { claimSharedVideo, releaseSharedVideo, warmSharedVideoUrl, claimStoryVideo, releaseStoryVideo, warmStoryVideoUrl } from '../../apps/web/src/utils/iosVideoPool.ts';

function mediaDom(t, { width = 390, ios = false, saveData = false } = {}) {
  const body = node();
  const videos = [];
  function node() {
    const attrs = new Map();
    return {
      dataset: {}, style: {}, parentElement: null, paused: true, muted: false, readyState: 4, loads: 0,
      appendChild(child) { child.parentElement = this; },
      contains(child) { return child.parentElement === this; },
      remove() { this.parentElement = null; },
      setAttribute(key, value) { attrs.set(key, value); },
      getAttribute(key) { return key === 'src' ? this.src : attrs.get(key); },
      removeAttribute(key) {
        attrs.delete(key);
        if (key === 'src') this.src = '';
        if (key === 'crossorigin') this.crossOrigin = null;
      },
      play() { this.paused = false; this.plays++; return Promise.resolve(); },
      pause() { this.paused = true; this.pauses++; },
      load() { this.loads++; },
      plays: 0, pauses: 0,
    };
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    userAgent: ios ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0 Safari/537.36', connection: { saveData },
  } });
  t.after(() => Object.defineProperty(globalThis, 'navigator', original));
  globalThis.window = { innerWidth: width };
  globalThis.document = { body, createElement(tag) {
    const el = node();
    if (tag === 'video') videos.push(el);
    return el;
  } };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  return { videos, host: node() };
}

const next = 'https://media.example.test/next.mp4';
const current = 'https://media.example.test/current.mp4';

test('mobile feed hands off the already loading next video without disturbing the current owner', (t) => {
  const { videos, host } = mediaDom(t);
  const outgoing = claimSharedVideo('first', host, () => {}, current);
  outgoing.src = current;
  outgoing.dataset.poolSrc = current;
  outgoing.paused = false;
  warmSharedVideoUrl(next);
  warmSharedVideoUrl(next);
  assert.equal(outgoing.src, current);
  assert.equal(outgoing.paused, false);
  assert.equal(videos.length, 2);
  const standby = videos[1];
  assert.equal(standby.src, next);
  assert.equal(standby.paused, true);
  assert.equal(standby.muted, true);
  assert.equal(standby.preload, 'auto');
  assert.equal(standby.dataset.poolSrc, next);
  assert.equal(standby.loads, 1);
  const loads = standby.loads;
  releaseSharedVideo('first');
  const incoming = claimSharedVideo('second', host, () => {}, next);
  assert.equal(incoming, standby);
  assert.equal(incoming.loads, loads);
  assert.equal(incoming.parentElement, host);
  assert.equal(outgoing.src, '');
  releaseSharedVideo('second');
});

test('a rapid swipe reuses the matching in-flight request instead of restarting the target on the outgoing video', (t) => {
  const { videos, host } = mediaDom(t);
  const outgoing = claimSharedVideo('first', host, () => {}, current);
  outgoing.src = current;
  outgoing.dataset.poolSrc = current;
  outgoing.paused = false;
  warmSharedVideoUrl(next);
  const standby = videos.find(v => v.dataset.poolSrc === next);
  standby.readyState = 1;
  const loads = standby.loads;
  const claimed = claimSharedVideo('second', host, () => {}, next);
  assert.equal(claimed, standby);
  assert.equal(claimed.dataset.poolSrc, next);
  assert.equal(claimed.loads, loads);
  assert.equal(outgoing.paused, true);
  releaseSharedVideo('second');
  warmSharedVideoUrl(null);
});
test('a snap promotes only the latest candidate and stops the previous owner before playback', (t) => {
  const { videos, host } = mediaDom(t);
  const outgoing = claimSharedVideo('first', host, () => {}, current);
  outgoing.src = current;
  outgoing.dataset.poolSrc = current;
  outgoing.paused = false;
  warmSharedVideoUrl(next);
  const reversed = 'https://media.example.test/reversed.mp4';
  warmSharedVideoUrl(reversed);
  const standby = videos.find(v => v.dataset.poolSrc === reversed);
  assert.ok(standby && standby.paused && standby.muted);
  releaseSharedVideo('first');
  const incoming = claimSharedVideo('target', host, () => {}, reversed);
  assert.equal(incoming, standby);
  assert.equal(outgoing.paused, true);
  incoming.play();
  assert.equal(incoming.muted, true);
  releaseSharedVideo('target');
  assert.equal(incoming.paused, true);
  warmSharedVideoUrl(null);
});

// ExpectedSource: specs/29-12-2026/mobile-video-audio/spec.md §Acceptance.
test('a released snap can sound while moving only when its destination owns the viewport', async () => {
  const { getReelAudioTarget } = await import('../../apps/web/src/components/reels/ReelHelpers.ts');
  assert.equal(getReelAudioTarget(294, 500, 5, 0, 1), 1, 'native snap to majority-visible destination');
  assert.equal(getReelAudioTarget(706, 500, 5, 2, 1), 1, 'backward swipe');
  assert.equal(getReelAudioTarget(214, 500, 5, 0, 1), null, 'not visible enough');
  assert.equal(getReelAudioTarget(294, 500, 5, 0, 2), null, 'passing through slide 1');
  assert.equal(getReelAudioTarget(294, 500, 5, 0, 0), null, 'reversed to original');
  assert.equal(getReelAudioTarget(294, 500, 5, 0, null), null, 'no predicted target');
  assert.equal(getReelAudioTarget(500, 0, 5, 0, 1), null, 'not measured');
});

test('without a predicted destination, sound requires stable alignment', async () => {
  const { getAlignedReelSnapTarget } = await import('../../apps/web/src/components/reels/ReelHelpers.ts');
  assert.equal(getAlignedReelSnapTarget(1500, 1500, 500, 5, 0), 3);
  assert.equal(getAlignedReelSnapTarget(1500, 1500.5, 500, 5, 0), null, 'still moving');
  assert.equal(getAlignedReelSnapTarget(1250, 1250, 500, 5, 0), null, 'only partly visible');
  assert.equal(getAlignedReelSnapTarget(1500, 1500, 500, 5, 3), null, 'already committed');
  assert.equal(getAlignedReelSnapTarget(1499.5, 1499.5, 500, 5, 2), 3, 'allow subpixel alignment');
  assert.equal(getAlignedReelSnapTarget(0, 0, 0, 5, 0), null, 'unmeasured container');
});
test('snap target compares against the latest committed slide after subsequent scrolls', () => {
  const source = readFileSync(new URL('../../apps/web/src/components/reels/ReelsView.tsx', import.meta.url), 'utf8');
  assert.match(source, /activeIndexRef\.current = activeIndex/);
  assert.match(source, /getReelSnapTarget\(\s*root\.scrollTop, root\.clientHeight, root\.childElementCount, activeIndexRef\.current/);
});

// ExpectedSource: specs/29-12-2026/reels-frame-continuity/spec.md §Acceptance.
test('a cold muted Reel keeps one audio node and disconnects it before returning to native playback', async t => {
  const { host } = mediaDom(t);
  window.location = new URL('https://app.example.test/');
  const connected = [], disconnected = [];
  window.AudioContext = class {
    state = 'running';
    createMediaElementSource(video) {
      return { connect: () => connected.push(video), disconnect: () => disconnected.push(video) };
    }
  };
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?reel');
  const url = '/next.mp4';
  pool.warmSharedVideoUrl(url, true);
  const video = pool.claimSharedVideo('reel', host, () => {}, url, true);
  video.readyState = 0;
  assert.equal(video.crossOrigin, 'anonymous');
  pool.prepareVideoAudio(video);
  pool.prepareVideoAudio(video);
  assert.deepEqual(connected, [video]);
  assert.equal(video.muted, true);
  assert.equal(video.plays, 0);
  assert.equal(video.loads, 1);
  pool.releaseSharedVideo('reel');
  const other = pool.claimSharedVideo('feed', host, () => {}, next);
  assert.notEqual(other, video);
  assert.deepEqual(disconnected, [video]);
  assert.equal(pool.canRouteVideoAudio(next), false);
  pool.prepareVideoAudio(other);
  assert.deepEqual(connected, [video]);
  pool.releaseSharedVideo('feed');
});

test('Reel audio accepts owned Blob URLs but not opaque or foreign media', async t => {
  mediaDom(t);
  window.location = new URL('https://app.example.test/');
  window.AudioContext = class {};
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?origins');
  for (const [url, expected] of [
    ['/clip.mp4', true],
    ['blob:https://app.example.test/fixture', true],
    ['blob:https://other.example.test/fixture', false],
    ['https://other.example.test/clip.mp4', false],
    ['data:video/mp4;base64,AA==', false],
  ]) assert.equal(pool.canRouteVideoAudio(url), expected, url);
});

test('a suspended audio context leaves media native and resumes only on a media gesture', async t => {
  const { host } = mediaDom(t);
  window.location = new URL('https://app.example.test/');
  let resumed = 0, bound = 0;
  window.AudioContext = class {
    state = 'suspended';
    resume() { resumed++; this.state = 'running'; return Promise.resolve(); }
    createMediaElementSource() { bound++; return { connect() {}, disconnect() {} }; }
  };
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?suspended');
  pool.warmSharedVideoUrl('/clip.mp4', true);
  const video = pool.claimSharedVideo('reel', host, () => {}, '/clip.mp4', true);
  pool.prepareVideoAudio(video);
  assert.equal(bound, 0);
  assert.equal(resumed, 0);
  video.play();
  pool.primeSharedVideoOnGesture();
  pool.prepareVideoAudio(video);
  assert.equal(resumed, 1);
  assert.equal(bound, 0, 'do not reroute an already moving native player');
  video.pause();
  pool.prepareVideoAudio(video);
  assert.equal(bound, 1);
  pool.releaseSharedVideo('reel');
});

test('mobile snap follows the nearest incoming clip, cancels on reversal and never previews the outgoing clip', async () => {
  const { getReelSnapTarget } = await import('../../apps/web/src/components/reels/ReelHelpers.ts');
  assert.equal(typeof getReelSnapTarget, 'function');
  assert.deepEqual([0, 220, 320, 820, 650, 180, -40].map(y => getReelSnapTarget(y, 500, 4, 0)),
    [null, null, 1, 2, 1, null, null]);
  assert.equal(getReelSnapTarget(1950, 500, 4, 2), 3);
  assert.equal(getReelSnapTarget(210, 500, 4, 1), 0);
  assert.equal(getReelSnapTarget(230, 0, 4, 1), null);
});

test('Story mute overrides an explicit mix of music and original video sound', async () => {
  const { shouldMuteStoryVideo } = await import('../../apps/web/src/components/story/StoryTypes.ts');
  const mix = { audioUrl: '/music.m4a', muteOriginalAudio: false };
  assert.equal(shouldMuteStoryVideo(mix, true), true);
  assert.equal(shouldMuteStoryVideo(mix, false), false);
  assert.equal(shouldMuteStoryVideo({ audioUrl: mix.audioUrl }, false), true);
  assert.equal(shouldMuteStoryVideo({}, false), false);
  assert.equal(shouldMuteStoryVideo({}, true), true);
});

test('only the matching prepared Story track can replace the active audio element', async () => {
  const { selectStoryAudio } = await import('../../apps/web/src/components/story/StoryTypes.ts');
  const active = { dataset: { storySrc: '/a' } };
  const standby = { dataset: { preloadSrc: '/b' } };
  assert.equal(selectStoryAudio(active, standby, '/b', true), standby);
  assert.equal(selectStoryAudio(active, standby, '/c', true), active);
  assert.equal(selectStoryAudio(active, standby, '/b', false), active, 'preserve gesture element');
  assert.equal(selectStoryAudio(active, { ...standby, error: {} }, '/b', true), active);
  assert.equal(selectStoryAudio(active, standby, undefined, true), active);
});

test('dialog observation preserves promoted Story audio and never replays the call unlock', async t => {
  const { registerHooks } = await import('node:module');
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name.startsWith('@/utils/')) name = new URL(`../../apps/web/src/${name.slice(2)}.ts`, import.meta.url).href;
      if (name === './videoPlayerCoordinator') name += '.ts';
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const { observeDialogs } = await import('../../apps/web/src/components/common/dialogMedia.ts');
  const root = { getClientRects: () => [1], closest: () => null, contains: () => false, matches: s => s.includes('data-story-modal-root') };
  const dialog = { ...root, matches: () => false };
  let stack = [root];
  let sync;
  globalThis.MutationObserver = class { constructor(fn) { sync = fn; } observe() {} disconnect() {} };
  globalThis.HTMLAudioElement = class {};
  const track = Object.assign(new HTMLAudioElement(), {
    dataset: { preloadSrc: next }, src: next, muted: true, paused: true, preload: 'auto', isConnected: true,
    pause() { this.paused = true; },
  });
  const { videos } = mediaDom(t);
  const ringtone = Object.assign(document.createElement('audio'), {
    tagName: 'AUDIO', dataset: { callMedia: 'true' }, src: '/RingTone.mp3',
    isConnected: true, muted: true, paused: false, preload: 'auto',
  });
  warmStoryVideoUrl(next);
  warmSharedVideoUrl(next);
  const [storyVideo, feedVideo] = videos;
  for (const video of videos) video.isConnected = true;
  Object.assign(document, {
    querySelectorAll: selector => selector === 'audio,video' ? [track, ringtone, ...videos]
      : selector === 'AUDIO' ? [track, ringtone] : selector.includes('data-story-modal-root') ? stack : [],
    addEventListener() {}, removeEventListener() {},
  });
  t.after(() => { delete globalThis.MutationObserver; delete globalThis.HTMLAudioElement; });
  const stop = observeDialogs();
  try {
    assert.equal(track.preload, 'auto', 'the visible Story can prepare its next track');
    assert.equal(feedVideo.preload, 'none', 'the feed stays in the background');
    assert.equal(storyVideo.preload, 'auto', 'the visible Story can prepare its pooled video');
    assert.ok(storyVideo.paused && storyVideo.muted);
    stack = [root, dialog];
    sync([{ type: 'attributes' }]);
    assert.equal(track.preload, 'none', 'a covering dialog still blocks the standby');
    assert.equal(storyVideo.src, '', 'a covering dialog still clears the Story pool standby');
    delete track.dataset.preloadSrc;
    track.dataset.storySrc = next;
    track.muted = false;
    track.paused = false;
    sync([{ type: 'attributes' }]);
    assert.equal(track.paused, true, 'a covering dialog still blocks playback');
    stack = [root];
    sync([{ type: 'attributes' }]);
    assert.equal(track.muted, false, 'the viewer owns mute after promotion');
    assert.equal(track.paused, true, 'the observer must not start a previously silent standby');

    // CallProvider finishes its muted unlock while Story is still open.
    ringtone.pause();
    ringtone.muted = false;
    stack = [];
    sync([{ type: 'attributes' }]);
    assert.equal(ringtone.plays, 0, 'closing Story must not replay the call unlock');
    assert.equal(ringtone.muted, false, 'only the call owner restores the ringtone');
    assert.equal(ringtone.pauses, 1, 'the dialog must not interrupt call media');
  } finally { stop(); }
});

test('foreground Highlights can prepare one slide while background pools stay suspended', async t => {
  const { canPreloadNextVideo, supportsVideoPreload, pauseStandby } = await import('../../apps/web/src/utils/iosVideoPool.ts');
  const { videos } = mediaDom(t);
  t.after(() => pauseStandby(false));
  pauseStandby(true);
  warmSharedVideoUrl(next);
  warmStoryVideoUrl(next);
  assert.equal(videos.length, 0);
  assert.equal(canPreloadNextVideo(), false);
  assert.equal(supportsVideoPreload(), true);
  navigator.connection.effectiveType = 'slow-2g';
  assert.equal(supportsVideoPreload(), false);
  const viewer = readFileSync(new URL('../../apps/web/src/components/story/HighlightViewerModal.tsx', import.meta.url), 'utf8');
  assert.match(viewer, /const canWarmNext = supportsVideoPreload\(\)/);
  assert.match(viewer, /const warmFirst = offset === 1 && slideIdx === items.length - 1 &&[\s\S]*?&& canWarmNext;/);
  assert.match(viewer, /warmFirst \? sIdx === 0 : sIdx === slideIdx \+ 1 && canWarmNext/);
});

// ExpectedSource: specs/29-12-2026/mobile-video-audio/spec.md §Acceptance.
test('Story binds original audio before gesture playback and keeps that in-flight node for the viewer', async t => {
  const { host, videos } = mediaDom(t);
  window.location = new URL('https://app.example.test/');
  const bound = [], released = [];
  window.AudioContext = class {
    state = 'running';
    createMediaElementSource(video) {
      bound.push([video.src, video.paused, video.plays]);
      return { connect() {}, disconnect: () => released.push(video) };
    }
  };
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?story-gesture');
  const src = '/story.mp4';
  pool.warmStoryVideoUrl(src, true);
  const [prepared] = videos;
  prepared.readyState = 0;
  assert.equal(prepared.crossOrigin, 'anonymous', 'use the same request mode from preload');
  assert.equal(prepared.plays, 0);
  assert.deepEqual(bound, []);
  pool.prepareStoryVideoOnGesture(src);
  assert.deepEqual(bound, [[src, true, 0]]);
  assert.equal(prepared.plays, 1);
  assert.equal(pool.claimStoryVideo('story', host, () => {}, src, true), prepared);
  assert.equal(prepared.loads, 1);
  assert.equal(prepared.paused, false);
  pool.releaseStoryVideo('story');
  pool.prepareStoryVideoOnGesture(next);
  const foreign = pool.claimStoryVideo('foreign', host, () => {}, next, false);
  assert.notEqual(foreign, prepared, 'an opaque URL cannot use a permanently routed element');
  assert.equal(foreign.src, next);
  assert.notEqual(foreign.crossOrigin, 'anonymous');
  assert.equal(foreign.plays, 1);
  assert.deepEqual(released, [prepared]);
  pool.releaseStoryVideo('foreign');
  pool.warmStoryVideoUrl('/replacement.mp4', false);
  pool.prepareStoryVideoOnGesture('/replacement.mp4', true);
  assert.equal(videos.at(-1).muted, true);
  assert.equal(videos.at(-1).plays, 1);
  assert.equal(bound.length, 1, 'replacement music needs no video audio graph');
});

test('foreground original audio remains eligible while a dialog suspends background preload', async t => {
  const { videos } = mediaDom(t);
  window.location = new URL('https://app.example.test/');
  let bindings = 0;
  window.AudioContext = class {
    state = 'running';
    createMediaElementSource() { bindings++; return { connect() {}, disconnect() {} }; }
  };
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?foreground');
  pool.pauseStandby(true);
  pool.warmSharedVideoUrl('/feed.mp4', true);
  pool.warmStoryVideoUrl('/story.mp4', true);
  assert.equal(videos.length, 0);
  const target = Object.assign(document.createElement('video'), { src: '/foreground.mp4', crossOrigin: 'anonymous', muted: true });
  pool.prepareVideoAudio(target);
  assert.equal(bindings, 1);
  assert.equal(target.muted, true);
  assert.equal(target.plays, 0);
  pool.pauseStandby(false);
  for (const connection of [{ saveData: true }, { effectiveType: 'slow-2g' }]) {
    navigator.connection = connection;
    assert.equal(pool.canRouteVideoAudio('/foreground.mp4'), false);
  }
  navigator.connection = {};
  window.innerWidth = 1440;
  assert.equal(pool.canRouteVideoAudio('/foreground.mp4'), false);
  window.innerWidth = 390;
  navigator.userAgent = 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/131.0 Mobile/15E148 Safari/604.1';
  assert.equal(pool.canRouteVideoAudio('/foreground.mp4'), false, 'iPhone Chrome also uses gesture-bound WebKit');
  assert.equal(pool.canRouteVideoAudio('https://other.example.test/clip.mp4'), false);
});

test('mobile viewers opt into pre-play routing without binding Story replacement music', () => {
  const component = name => readFileSync(new URL(`../../apps/web/src/components/${name}.tsx`, import.meta.url), 'utf8');
  assert.match(component('feed/HomeFeed'), /routeEmbeddedAudio=\{isMobileView\}/);
  assert.match(component('common/MediaCarousel'), /routeEmbeddedAudio=\{isMobile\}/);
  assert.match(component('reels/ReelSlideCard'), /routeEmbeddedAudio=\{isMobile && !fallbackTrack\}/);
  assert.match(component('story/StoryViewer'), /routeEmbeddedAudio=\{!shouldMuteStoryVideo\(s, false\)\}/);
  assert.match(component('story/StoryPooledVideoHost'), /prepareVideoAudio\(video\);[^}]*?const p = video\.play\(\)/);
  assert.match(component('story/HighlightViewerModal'), /prepareVideoAudio\(videoEl\);\s*const p = videoEl\.play\(\)/);
});

test('Story replaces an unused standby and hands the matching video to its viewer', (t) => {
  const { videos, host } = mediaDom(t);
  warmStoryVideoUrl(current);
  warmStoryVideoUrl(next);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].src, next);
  assert.equal(claimStoryVideo('story', host, () => {}, next), videos[0]);
  releaseStoryVideo('story');
});

test('iPhone feed and Story retain their gesture-owned elements instead of promoting a new player', async t => {
  const { host, videos } = mediaDom(t, { ios: true });
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?phone-handoff');
  for (const [claim, warm, release] of [
    [pool.claimSharedVideo, pool.warmSharedVideoUrl, pool.releaseSharedVideo],
    [pool.claimStoryVideo, pool.warmStoryVideoUrl, pool.releaseStoryVideo],
  ]) {
    const first = claim('first', host, () => {}, current);
    first.dataset.poolSrc = current;
    first.src = current;
    const count = videos.length;
    warm(next);
    assert.equal(videos.length, count);
    assert.equal(first.src, current, 'warming must not disturb the current owner');
    release('first');
    assert.equal(claim('second', host, () => {}, next), first);
    release('second');
  }
});

test('iPhone keeps byte preload eligible but leaves sound native and avoids standby replacement', async t => {
  const { canPreloadNextVideo, canRouteVideoAudio, supportsVideoPreload } = await import('../../apps/web/src/utils/iosVideoPool.ts?ios-preload');
  mediaDom(t, { ios: true });
  window.location = new URL('https://app.example.test/');
  window.AudioContext = class {};
  assert.equal(supportsVideoPreload(), true);
  assert.equal(canPreloadNextVideo(), false);
  assert.equal(canRouteVideoAudio('/foreground.mp4'), false);
  window.innerWidth = 1024;
  assert.equal(supportsVideoPreload(), false);
});

test('Home picks the same next single video for standby and iPhone local preload', async () => {
  const { findNextSingleVideoPost } = await import('../../apps/web/src/utils/iosVideoPool.ts?home-next');
  const video = (id, extra) => ({ id, type: 'video', fileUrl: `/${id}.mp4`, ...extra });
  const image = { id: 'image', type: 'image', fileUrl: '/a.jpg' };
  const posts = [video('current'), image, video('carousel', { media: [{}, {}] }), video('next')];
  assert.equal(findNextSingleVideoPost(posts, 0)?.id, 'next');
  assert.equal(findNextSingleVideoPost([video('current'), image, image, image, image, video('far')], 0), undefined);
});

test('a released single-page swipe without snap events needs an aligned start and consistent direction', async () => {
  const { getReleasedReelTarget } = await import('../../apps/web/src/components/reels/ReelHelpers.ts');
  const target = (start, top, dy) => getReleasedReelTarget(start, top, dy, 500, 5, 1);
  assert.equal(target(500, 794, 100), 2);
  assert.equal(target(499.5, 205, -100), 0);
  assert.equal(target(500, 794, -20), null, 'reversed');
  assert.equal(target(500, 750, 100), null, 'tie');
  assert.equal(target(500, 740, 100), null, 'outgoing majority');
  assert.equal(target(700, 810, 100), null, 'interrupted snap');
  assert.equal(target(500, 1030, 200), null, 'passed target');
  assert.equal(target(500, 1410, 200), null, 'multi-page drag');
  assert.equal(target(500, 794, 0), null, 'no swipe');
});

// ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('WebKit keeps the gesture-owned video through forward and reverse handoffs without disabling byte preload', async t => {
  const { host, videos } = mediaDom(t);
  navigator.userAgent = 'Mozilla/5.0 AppleWebKit/605.1.15 Version/18.0 Safari/604.1';
  window.location = new URL('https://app.example.test/');
  window.AudioContext = class {};
  const pool = await import('../../apps/web/src/utils/iosVideoPool.ts?webkit-gesture-owner');
  assert.equal(pool.supportsVideoPreload(), true);
  assert.equal(pool.canRouteVideoAudio('/clip.mp4'), false, 'native output must not be permanently rebound');
  const first = pool.claimSharedVideo('first', host, () => {}, current);
  first.src = current;
  first.dataset.poolSrc = current;
  first.gestureAllowed = true;
  first.play = function () {
    if (!this.muted && !this.gestureAllowed) return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
    this.paused = false;
    return Promise.resolve();
  };
  await first.play();
  pool.markSharedVideoUnlocked();
  for (const [owner, url] of [['next', next], ['back', current]]) {
    pool.warmSharedVideoUrl(url, true);
    pool.releaseSharedVideo(owner === 'next' ? 'first' : 'next');
    const video = pool.claimSharedVideo(owner, host, () => {}, url);
    assert.equal(video, first, 'the gesture permission belongs to the element, not the pool');
    video.dataset.poolSrc = url;
    video.src = url;
    video.muted = false;
    await video.play();
    assert.equal(video.paused, false);
  }
  pool.releaseSharedVideo('back');
  assert.equal(videos.length, 1, 'do not download a second native player that cannot be promoted');
});

test('desktop and Data Saver do not create an extra preloading video', async (t) => {
  for (const [label, opts] of [['iOS Data Saver', { ios: true, saveData: true }], ['desktop', { width: 1440 }], ['Data Saver', { saveData: true }]]) {
    await t.test(label, (caseTest) => {
      const { videos } = mediaDom(caseTest, opts);
      warmSharedVideoUrl('https://media.example.test/another.mp4');
      warmStoryVideoUrl('https://media.example.test/another.mp4');
      assert.deepEqual(videos, []);
    });
  }
});
