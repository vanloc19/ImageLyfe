import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const ts = require('typescript');
const component = name => readFileSync(new URL(`../../apps/web/src/components/${name}.tsx`, import.meta.url), 'utf8');

// Execute the production effect body without mounting the unrelated UI or adding a DOM dependency.
function execute(source, bindings) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return Function(...Object.keys(bindings), js)(...Object.values(bindings));
}

// Id: web.video.policy-mute.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('policy-muted video is never unmuted by a preference synchronization render', () => {
  const source = component('common/VideoPlayer');
  const sync = source.slice(source.indexOf('// Sync with global mute preference'), source.indexOf('// Set initial playback timestamp'));
  assert.ok(sync.length > 0);
  const writes = [];
  const video = { volume: 1, set muted(value) { writes.push(value); } };
  const subscriptions = [];
  execute(sync, {
    useEffect: effect => effect(), useCallback: fn => fn,
    mutedProp: undefined, policyMutedRef: { current: true },
    setIsMutedState() {}, setPolicyMutedUi() {}, setVolumeState() {},
    getGlobalMutedState: () => false, isMutedState: true,
    subscribeGlobalMute: fn => { subscriptions.push(fn); }, subscribeGlobalVolume() {},
    silentPreviewRef: { current: false }, silentPreview: false,
    isModalPlayer: false, isVideoModalLocked: () => false,
    sharedVideoRef: { current: video }, localRef: { current: null },
    shouldUseSharedPool: true, sharedActive: true, volumeState: 1,
  });
  assert.ok(writes.length > 0);
  assert.ok(writes.every(Boolean), 'even a transient unmute makes native WebKit pause before the next effect');
});

// Id: web.video.policy-stale-render.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('policy-muted video stays muted even when a queued render still contains the old preference', () => {
  const source = component('common/VideoPlayer');
  const sync = source.slice(source.indexOf('// Sync with global mute preference'), source.indexOf('// Set initial playback timestamp'));
  const writes = [];
  const video = { set muted(value) { writes.push(value); } };
  execute(sync, {
    useEffect: effect => effect(), useCallback: fn => fn,
    mutedProp: undefined, policyMutedRef: { current: true },
    setIsMutedState() {}, setPolicyMutedUi() {}, setVolumeState() {},
    getGlobalMutedState: () => false, isMutedState: false,
    subscribeGlobalMute() {}, subscribeGlobalVolume() {},
    silentPreviewRef: { current: false }, silentPreview: false,
    isModalPlayer: false, isVideoModalLocked: () => false,
    sharedVideoRef: { current: video }, localRef: { current: null },
    shouldUseSharedPool: true, sharedActive: true, volumeState: 1,
  });
  assert.ok(writes.length > 0 && writes.every(Boolean), 'the current denial must win over a stale state snapshot');
});

// Id: web.video.policy-resume.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('autoplay resume preserves policy mute until a real media gesture succeeds', async () => {
  const source = component('common/VideoPlayer');
  const start = source.indexOf('const attemptPlay =');
  const end = source.indexOf('// Claim the persistent shared', start);
  assert.ok(start >= 0 && end > start);
  const policyMutedRef = { current: true }, muteUi = [];
  const video = { dataset: {}, paused: true, muted: true, play() { this.paused = false; return Promise.resolve(); } };
  const attempt = execute(source.slice(start, end) + '\nreturn attemptPlay;', {
    useCallback: fn => fn, getActiveVideo: () => video,
    isActiveCallMediaLocked: () => false, isVideoModalLocked: () => false,
    isModalPlayer: false, autoPlay: true, mutedProp: undefined,
    suspendedRef: { current: false }, forcePausedRef: { current: false },
    userPausedRef: { current: false }, silentPreviewRef: { current: false },
    getGlobalMutedState: () => false, getGlobalVolumeState: () => 1,
    policyMutedRef, setPolicyMutedUi: value => muteUi.push(value), setIsMutedState() {},
    isSharedVideoUnlocked: () => true, markSharedVideoUnlocked() {}, routeAudio: false,
  });
  attempt();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(video.muted, true, 'a pool hint is not permission for this rejected element');
  assert.equal(policyMutedRef.current, true);
  assert.ok(!muteUi.includes(false));
});

// Id: web.video.policy-claim.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('shared claim initialization never briefly unmutes a policy-denied player', () => {
  const source = component('common/VideoPlayer');
  const start = source.indexOf('const desiredMuted =', source.indexOf('// Claim the persistent shared'));
  const end = source.indexOf('const trackPlaybackTime =', start);
  assert.ok(start >= 0 && end > start);
  for (const denied of [true, false]) {
    const writes = [], states = [];
    execute(source.slice(start, end), {
      video: { set muted(value) { writes.push(value); } },
      policyMutedRef: { current: denied }, silentPreviewRef: { current: false },
      mutedProp: undefined, getGlobalMutedState: () => false, getGlobalVolumeState: () => 1,
      setIsMutedState: value => states.push(value),
    });
    assert.deepEqual(writes, [denied], 'claim must preserve denial before playback and later effects run');
    assert.deepEqual(states, [denied], 'the mute UI must agree with the protected DOM state');
  }
});

function manualResume(video) {
  const source = component('common/VideoPlayer');
  const start = source.indexOf('const togglePlayPause =');
  const end = source.indexOf('const toggleMute =', start);
  assert.ok(start >= 0 && end > start);
  const policyMutedRef = { current: false }, muteUi = [];
  let active = video;
  const resume = execute(source.slice(start, end) + '\nreturn togglePlayPause;', {
    useCallback: fn => fn, forcePausedRef: { current: false },
    primeSharedVideoOnGesture() {}, getActiveVideo: () => active,
    lastPolicyUnlockAtRef: { current: 0 }, policyMutedRef,
    getGlobalMutedState: () => false, getGlobalVolumeState: () => 1, mutedProp: undefined,
    setPolicyMutedUi: value => muteUi.push(value), setIsMutedState() {},
    userPausedRef: { current: true }, routeAudio: false,
    markSharedVideoUnlocked() {}, flashCenterBadge() {},
  });
  return { resume, policyMutedRef, muteUi, release() { active = null; } };
}

// Id: web.video.manual-policy-denial.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('manual resume records a browser denial separately from the user mute preference', async () => {
  const video = {
    paused: true, muted: false, dataset: {}, plays: 0,
    play() {
      this.plays++;
      if (!this.muted) return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
      this.paused = false;
      return Promise.resolve();
    },
  };
  const player = manualResume(video);
  player.resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(player.policyMutedRef.current, true, 'a denied user gesture still needs policy recovery');
  assert.equal(player.muteUi.at(-1), true);
  assert.equal(video.muted, true);
  assert.equal(video.paused, false, 'denied sound may still fall back to moving muted video');
  assert.equal(video.plays, 2);
});

// Id: web.video.manual-stale-denial.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('manual resume ignores interrupted playback and a denial arriving after ownership release', async () => {
  for (const [name, release] of [['AbortError', false], ['NotSupportedError', false], ['NotAllowedError', true]]) {
    let reject;
    const video = { paused: true, muted: false, dataset: {}, plays: 0,
      play() { this.plays++; return this.plays === 1 ? new Promise((_, no) => { reject = no; }) : Promise.resolve(); },
    };
    const player = manualResume(video);
    player.resume();
    if (release) player.release();
    reject(new DOMException('Playback interrupted', name));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(video.plays, 1, `${name}: never restart a failed or released owner`);
    assert.equal(video.muted, false, `${name}: do not mute an unrelated interruption`);
    assert.equal(player.policyMutedRef.current, false);
    assert.ok(!player.muteUi.includes(true));
  }
});

// ExpectedSource: specs/31-12-2026/media-transition-regression/spec.md
test('a stopped touch snap aligns the visible Reel in either direction, never during drag', () => {
  const source = component('reels/ReelsView');
  const start = source.indexOf('const root = scrollerRef.current;', source.indexOf('// Appending a page'));
  const end = source.indexOf('}, [hasReelsList]);', start);
  const listeners = new Map();
  let timer, active;
  const root = {
    clientHeight: 700, scrollTop: 1400, childElementCount: 5,
    addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener() {},
  };
  execute(source.slice(start, end), {
    scrollerRef: { current: root }, hasReelsList: true, activeIndexRef: { current: 2 },
    restoringScrollIndexRef: { current: null }, canPreviewRef: { current: false },
    setActiveIndex(i) { active = i; }, setIsScrolling() {}, setSnapTarget() {}, setAudioTarget() {},
    cancelAnimationFrame() {}, window: { clearTimeout() {}, setTimeout(fn) { timer = fn; return 1; } },
  });
  for (const [top, expected] of [[850, 1], [1290, 2]]) {
    listeners.get('touchstart')({ touches: [{ clientY: 320 }] });
    listeners.get('touchmove')({ touches: [{ clientY: 420 }] });
    root.scrollTop = top;
    listeners.get('scroll')();
    timer();
    assert.equal(root.scrollTop, top);
    listeners.get('touchend')({ touches: [], changedTouches: [{ clientY: 420 }] });
    timer();
    assert.equal(root.scrollTop, expected * 700);
    assert.equal(active, expected);
  }
});

test('Story track preload does not replace the audio element on WebKit', async () => {
  const { selectStoryAudio } = await import('../../apps/web/src/components/story/StoryTypes.ts');
  const source = component('story/StoryModal');
  const selection = source.match(/const audio = selectStoryAudio\([\s\S]*?\);/)[0];
  const active = {}, standby = { dataset: { preloadSrc: 'next' } };
  for (const webkit of [true, false]) {
    const audio = execute(`${selection} return audio;`, {
      selectStoryAudio, active, getStandbyAudio: () => standby, url: 'next',
      canPreloadNextVideo: () => true, requiresMediaGestureElement: () => webkit,
    });
    assert.equal(audio, webkit ? active : standby);
  }
});

test('a late unlock rejection cannot mute the next Reel', async () => {
  const source = component('common/VideoPlayer');
  const start = source.indexOf('const unlockAudio = () =>');
  const end = source.indexOf('return subscribeMediaGestureUnlock(unlockAudio)', start);
  const video = { muted: true, dataset: { poolOwner: 'outgoing' }, play: () => Promise.reject({ name: 'NotAllowedError' }) };
  let current = video;
  const unlock = execute(`${source.slice(start, end)} return unlockAudio;`, {
    getActiveVideo: () => current, autoPlay: true, userPausedRef: {}, getGlobalMutedState: () => false,
    silentPreviewRef: {}, policyMutedRef: { current: true }, isActiveCallMediaLocked: () => false,
    forcePausedRef: {}, isModalPlayer: false, isVideoModalLocked: () => false, getGlobalVolumeState: () => 1,
    setPolicyMutedUi() {}, setIsMutedState() {}, lastPolicyUnlockAtRef: {}, routeAudio: false,
  });
  unlock();
  current = null;
  video.dataset.poolOwner = 'incoming';
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(video.muted, false);
});

test('Story waits for presentation and late cleanup cannot pause the next owner', () => {
  const source = component('story/StoryPooledVideoHost');
  const start = source.indexOf('const host = hostRef.current;');
  const end = source.indexOf('}, [storyId, src, routeEmbeddedAudio]', start);
  let ready, present, release;
  const video = {
    dataset: { poolSrc: 'next', poolOwner: 'story:1' }, style: {}, paused: false,
    videoWidth: 360, videoHeight: 640, readyState: 4, currentSrc: 'next',
    requestVideoFrameCallback(fn) { present = fn; }, pause() { this.paused = true; },
    setAttribute() {}, removeAttribute() {}, getAttribute: () => 'next', addEventListener() {}, removeEventListener() {},
  };
  const cleanup = execute(source.slice(start, end), {
    src: 'next', storyId: '1', hostRef: { current: {} }, routeEmbeddedAudio: false,
    setFrameReady(value) { ready = value; }, videoNodeRef: {}, setVideoRefRef: { current() {} },
    claimStoryVideo(id, host, cb) { release = cb; return video; }, releaseStoryVideo() {},
    fitClassRef: { current: 'object-cover' }, mutedRef: { current: false }, autoPlayRef: { current: true },
    applyVideoCrossOrigin() {}, onLoadedMetadataRef: { current() {} },
  });
  assert.equal(ready, false);
  present();
  assert.equal(ready, true);
  release();
  video.dataset.poolOwner = 'story:2';
  video.paused = video.muted = false;
  cleanup();
  assert.equal(video.paused || video.muted, false);
});

test('a decoded standby does not dismiss the Reel poster before presentation', () => {
  const source = component('common/VideoPlayer');
  const start = source.indexOf('const srcChanged =', source.indexOf('// Claim the persistent shared'));
  const end = source.indexOf('setSharedActive(true)', start);
  const video = { dataset: { poolSrc: 'next' }, readyState: 4, currentTime: 0, currentSrc: 'next', getAttribute: () => 'next' };
  let ready = false, scheduled = false;
  execute(source.slice(start, end), {
    video, expectedSrc: 'next', hasDecodedDims: () => true, initialTimeRef: { current: 0 }, setCurrentTime() {}, setHasFirstFrame() {},
    setSharedFrameReady(value) { ready = value; }, schedulePresentedFrame() { scheduled = true; },
  });
  assert.equal(ready, false);
  assert.equal(scheduled, true);
});

test('reversing a preview reactivates the outgoing player instead of losing its lease', () => {
  const source = component('reels/ReelsView');
  const active = source.match(/<ReelSlideCard[\s\S]*?isActive=\{([^}]+)\}/)[1];
  const preview = source.match(/<ReelSlideCard[\s\S]*?silentPreview=\{([^}]+)\}/)[1];
  const owns = component('reels/ReelSlideCard').match(/const ownsPlayback = (.*);/)[1];
  const players = incoming => [0, 1, 2].filter(idx => execute(
    `const isActive = ${active}, silentPreview = ${preview}; return ${owns};`,
    { idx, activeIndex: 1, incoming, useSharedPool: true, useReelPool: true },
  ));
  assert.deepEqual([null, 0, null, 2, null].map(players), [[1], [0], [1], [2], [1]]);
});

test('WebKit overlay retains the sound owner; other overlays keep prepared players', () => {
  const source = component('reels/ReelsView');
  const prop = source.match(/useSharedPool=\{([^}]+)\}/)[1];
  const declaration = source.match(/const useReelPool = [^;]+;/)?.[0] || '';
  const usesPool = (isOverlayMode, retainTrack = false, originRect = null) => execute(declaration + `\nreturn ${prop};`, { isOverlayMode, retainTrack, originRect });
  assert.equal(usesPool(true, false, {}), true, 'the Home overlay takes over the playing feed video');
  assert.equal(usesPool(true, true), true, 'retain the gesture-owned video in the Home overlay');
  assert.equal(usesPool(true), false, 'other overlays keep their prepared players');
  assert.equal(usesPool(false), true);
});

function mountUnusedReelAudio(audio, options = {}) {
  const source = component('reels/ReelsView');
  const start = source.indexOf('// Prime an unused retained track');
  const end = source.indexOf('// End retained track priming', start);
  assert.ok(start >= 0 && end > start, 'prime the retained audio before an original-audio Reel hands off to a track');
  const gestures = new Set();
  let cleanup;
  execute(source.slice(start, end), {
    useEffect(effect) { cleanup = effect(); },
    retainTrack: true, sharedAudioRef: { current: audio },
    commentReelId: null, moreReel: null, overlayPhase: 'open',
    SILENT_WAV_DATA_URI: 'data:audio/wav;base64,silence',
    isActiveCallMediaLocked: () => false, isVideoModalLocked: () => false,
    navigator: { userActivation: { isActive: false } }, ...options,
    subscribeMediaGestureUnlock(fn) { gestures.add(fn); return () => gestures.delete(fn); },
  });
  return { gestures, stop: () => cleanup?.() };
}

function unusedAudio() {
  return {
    src: '', dataset: {}, muted: true, paused: true, plays: 0,
    getAttribute() { return this.src || null; },
    removeAttribute() { this.src = ''; },
    play() { this.plays++; this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
  };
}

// Id: web.reels.unused-track-gesture.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
test('an original-audio Reel primes its unused retained track on the first qualified gesture', async () => {
  const audio = unusedAudio();
  const mounted = mountUnusedReelAudio(audio);
  assert.equal(audio.plays, 0, 'do not autoplay before a qualified gesture');
  assert.equal(mounted.gestures.size, 1);
  const gesture = [...mounted.gestures][0];
  gesture();
  assert.equal(audio.src, 'data:audio/wav;base64,silence');
  assert.equal(audio.muted, false, 'the silent sample must unlock native sound permission');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.paused, true, 'stop the silent sample once primed');
  gesture();
  assert.equal(audio.plays, 1, 'do not replay an already primed element');
  mounted.stop();
  assert.equal(mounted.gestures.size, 0);

  const lateRef = { current: null };
  const late = mountUnusedReelAudio(null, { sharedAudioRef: lateRef });
  assert.equal(late.gestures.size, 1, 'subscribe while the loading skeleton has no audio node yet');
  lateRef.current = unusedAudio();
  [...late.gestures][0]();
  assert.equal(lateRef.current.plays, 1, 'resolve the mounted audio ref when the gesture arrives');
  const primed = lateRef.current;
  lateRef.current = unusedAudio();
  late.stop();
  assert.equal(primed.paused, true, 'cleanup stops the element actually primed, not a replacement ref');
  assert.equal(lateRef.current.plays, 0);

  const opening = unusedAudio();
  mountUnusedReelAudio(opening, { navigator: { userActivation: { isActive: true } } }).stop();
  assert.equal(opening.plays, 1, 'use the still-active Home opening gesture after the viewer mounts');
});

// Id: web.reels.unused-track-safety.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('unused-track priming respects locks, retries rejection and never stops a newly assigned track', async () => {
  for (const options of [
    { retainTrack: false }, { commentReelId: 'sheet' }, { moreReel: {} }, { overlayPhase: 'closing' },
    { isActiveCallMediaLocked: () => true }, { isVideoModalLocked: () => true },
  ]) {
    const audio = unusedAudio(), mounted = mountUnusedReelAudio(audio, options);
    for (const gesture of mounted.gestures) gesture();
    assert.equal(audio.plays, 0, JSON.stringify(Object.keys(options)));
    mounted.stop();
  }
  for (const setup of [audio => { audio.src = '/real.m4a'; }, audio => { audio.dataset.reelAudioOwner = 'next'; }]) {
    const audio = unusedAudio(); setup(audio);
    const mounted = mountUnusedReelAudio(audio);
    for (const gesture of mounted.gestures) gesture();
    assert.equal(audio.plays, 0, 'never disturb a real source or assigned lease');
    mounted.stop();
  }
  const denied = unusedAudio();
  denied.play = function () { this.plays++; return Promise.reject(new DOMException('Gesture required', 'NotAllowedError')); };
  const retry = mountUnusedReelAudio(denied), gesture = [...retry.gestures][0];
  gesture(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(denied.src, '', 'a rejected silent prime remains retryable');
  gesture(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(denied.plays, 2);
  retry.stop();

  const claimed = unusedAudio();
  let resolvePlay;
  claimed.play = function () { this.paused = false; return new Promise(resolve => { resolvePlay = resolve; }); };
  const mounted = mountUnusedReelAudio(claimed);
  [...mounted.gestures][0]();
  claimed.src = '/next.m4a'; claimed.dataset.reelAudioOwner = 'next';
  resolvePlay(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(claimed.paused, false, 'a stale prime completion cannot pause the next owner');
  assert.equal(claimed.muted, false);
  mounted.stop();
});

function mountReelAudio(audio, { owner = 'first', active = true, audible = active, running = active, muted = false } = {}) {
  const source = component('reels/ReelSlideCard');
  const start = source.indexOf('// Use the same confirmed destination');
  const end = source.indexOf('const handleDoubleClick', start);
  assert.ok(start >= 0 && end > start);
  const cleanups = [], gestures = new Set();
  execute(source.slice(start, end), {
    useLayoutEffect(effect) { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); },
    fallbackAudioRef: { current: audio }, sharedAudioRef: { current: audio },
    reel: { _id: owner }, fallbackTrack: { url: `/${owner}.m4a` },
    ownsPlayback: active, ownsAudio: audible, runTrack: running,
    pausedByOverlay: false, isVideoPlaying: true, isVideoMuted: muted,
    isActiveCallMediaLocked: () => false, subscribeActiveCallMediaLock: () => () => {},
    subscribeMediaGestureUnlock(fn) { gestures.add(fn); return () => gestures.delete(fn); },
    window: { addEventListener() {}, removeEventListener() {} },
  });
  return { gestures, stop: () => cleanups.reverse().forEach(fn => fn()) };
}

// Id: web.reels.track-gesture.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
test('a denied Reel track retries through qualified media gestures and cancels stale retries', async () => {
  const audio = {
    dataset: {}, paused: true, muted: false, plays: 0, allowed: false,
    getAttribute() { return this.src; }, load() {}, pause() { this.paused = true; },
    play() { this.plays++; if (!this.allowed) return Promise.reject(new DOMException('Gesture required', 'NotAllowedError')); this.paused = false; return Promise.resolve(); },
  };
  const mounted = mountReelAudio(audio);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(mounted.gestures.size, 1, 'use the shared tap/key filter, not raw swipe touchend');
  const retry = [...mounted.gestures][0];
  audio.allowed = true;
  retry();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.paused, false);
  mounted.stop();
  const plays = audio.plays;
  retry();
  assert.equal(audio.plays, plays, 'a released owner cannot play after cleanup');
});

// Id: web.reels.track-owner.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
test('WebKit Reel tracks retain their gesture element while inactive cards cannot mute or stop it', async () => {
  const audio = {
    dataset: {}, paused: true, muted: true, src: '',
    getAttribute() { return this.src; }, load() {},
    pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); },
  };
  const first = mountReelAudio(audio);
  assert.equal(audio.dataset.reelAudioOwner, 'first');
  assert.equal(audio.src, '/first.m4a');
  first.stop();
  const next = mountReelAudio(audio, { owner: 'next' });
  const inactive = mountReelAudio(audio, { owner: 'first', active: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(audio.dataset.reelAudioOwner, 'next');
  assert.equal(audio.src, '/next.m4a');
  assert.equal(audio.paused, false);
  assert.equal(audio.muted, false);
  inactive.stop();
  assert.equal(audio.paused, false);
  next.stop();
  assert.equal(audio.paused, true);
  assert.equal(audio.muted, false, 'a paused retained element must not acquire a forced native mute');
});

// Id: web.reels.track-pause-mute.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
test('retained track scroll and release pause playback without cycling its native mute state', () => {
  const writes = [];
  const audio = {
    dataset: {}, src: '/first.m4a', paused: true, value: false,
    get muted() { return this.value; },
    set muted(value) { writes.push(value); this.value = value; },
    getAttribute() { return this.src; }, load() {},
    pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); },
  };
  const first = mountReelAudio(audio);
  first.stop();
  assert.equal(audio.paused, true);
  assert.ok(!writes.includes(true), 'release uses pause, not a mute/unmute cycle on the same native source');
  writes.length = 0;
  const scrolling = mountReelAudio(audio, { audible: false, running: false });
  assert.equal(audio.paused, true);
  assert.ok(!writes.includes(true), 'scroll suspension is not a user mute');
  scrolling.stop();
  const explicitMute = mountReelAudio(audio, { muted: true });
  assert.equal(audio.paused, true);
  assert.equal(audio.muted, true, 'an actual user mute is still applied');
  explicitMute.stop();
});

// Id: web.reels.comment-restore.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Confirmed approach.
test('deferred comment-close restoration never pulls a new gesture back to the old Reel', () => {
  const source = component('reels/ReelsView');
  const start = source.indexOf('useEffect(() => {', source.indexOf('// Recover iOS Safari layout'));
  const end = source.indexOf('// Desktop click-outside', start);
  assert.ok(start >= 0 && end > start);
  for (const input of [null, 'touchstart', 'pointerdown', 'wheel']) {
    const listeners = new Map(), timers = new Map();
    let cleanup, scrolls = 0;
    const root = {
      scrollTop: 1400,
      scrollTo({ top }) { this.scrollTop = top; scrolls++; },
      addEventListener(name, fn) { listeners.set(name, fn); },
      removeEventListener(name) { listeners.delete(name); },
    };
    execute(source.slice(start, end), {
      useEffect(effect) { cleanup = effect(); },
      isMobile: true, commentReelId: null, activeIndex: 2,
      wasCommentOpenRef: { current: true }, scrollerRef: { current: root },
      slideRefs: { current: [null, null, { offsetTop: 1400 }] },
      window: { scrollX: 0, scrollY: 0, scrollTo() {},
        setTimeout(fn) { timers.set(1, fn); return 1; },
        clearTimeout(id) { timers.delete(id); },
      },
    });
    assert.equal(scrolls, 1, 'comment close still restores immediately');
    if (input) { root.scrollTop = 1545; listeners.get(input)?.(); }
    for (const fn of timers.values()) fn();
    assert.equal(scrolls, input ? 1 : 2, input || 'idle correction');
    assert.equal(root.scrollTop, input ? 1545 : 1400, 'respect the new scroll position');
    cleanup();
    assert.equal(listeners.size, 0, 'detach cancellation listeners');
  }
});

// Id: web.reels.resize-scroll.unit | ExpectedSource: specs/29-12-2026/reels-mobile-regression/spec.md §Requirements.
test('an idle resize-only snap notification does not suspend the already aligned Reel', () => {
  const source = component('reels/ReelsView');
  const start = source.indexOf('const root = scrollerRef.current;', source.indexOf('// Appending a page'));
  const end = source.indexOf('}, [hasReelsList]);', start);
  assert.ok(start >= 0 && end > start);
  const listeners = new Map(), scrolling = [];
  const root = {
    clientHeight: 700, scrollTop: 1400, childElementCount: 5,
    addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener() {},
  };
  let timer;
  execute(source.slice(start, end), {
    scrollerRef: { current: root }, hasReelsList: true,
    activeIndexRef: { current: 2 }, restoringScrollIndexRef: { current: null },
    canPreviewRef: { current: false }, setActiveIndex() {},
    setIsScrolling: value => scrolling.push(value), setSnapTarget() {}, setAudioTarget() {},
    cancelAnimationFrame() {}, requestAnimationFrame() { return 1; },
    window: { clearTimeout() {}, setTimeout(fn) { timer = fn; return 1; } },
  });
  root.clientHeight = 744;
  root.scrollTop = 1488;
  listeners.get('scroll')();
  assert.deepEqual(scrolling, [], 'resize must not pause/resume the same owner');
  assert.equal(timer, undefined);
  root.scrollTop += 80;
  listeners.get('scroll')();
  assert.deepEqual(scrolling, [true], 'actual movement still suspends the outgoing owner');
  timer();
  assert.deepEqual(scrolling, [true, false]);
});
