import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../apps/web/src/components/post/${path}`, import.meta.url), 'utf8');

test('post detail plays its music without waiting to be mid-screen', () => {
  assert.match(read('PostModal.tsx'), /<PostMusic[^>]*\balwaysInView\b/);
  assert.match(read('PostMusic.tsx'), /useState\(alwaysInView\)/);
});

test('composer option rows span the panel so label and icon do not touch', () => {
  const rule = read('upload/steps/CaptionStep.module.scss').match(/\.captionOption \{[^@]*/)[0];
  assert.match(rule, /width: 100%;/);
  assert.match(rule, /gap: 12px;/);
});

test('feed music tracks the whole post card', () => {
  const music = read('PostMusic.tsx');
  assert.match(music, /closest\("\[data-post-card\]"\)/);
  assert.match(read('../feed/HomeFeed.tsx'), /data-post-card/);
});

test('shared player keeps the track running between feed and detail, and retries after autoplay block', async () => {
  const handlers = new Map();
  let allow = false;
  let player;
  const log = [];
  globalThis.window = {
    addEventListener: (type, fn) => handlers.set(type, fn),
    removeEventListener: (type) => handlers.delete(type),
  };
  globalThis.Audio = class {
    constructor() { player = this; this.paused = true; this.currentTime = 0; }
    set src(url) { log.push(`src:${url}`); this.paused = true; }
    play() {
      if (!allow) return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
      this.paused = false; log.push('play'); return Promise.resolve();
    }
    pause() { this.paused = true; log.push('pause'); }
  };
  const { claimMusic, subscribeMusicBlocked } = await import('../../apps/web/src/components/post/musicPlayer.ts');
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  let blocked = false;
  subscribeMusicBlocked((value) => { blocked = value; });

  const leaveFeed = claimMusic('a.mp3');
  await tick();
  assert.equal(blocked, true);
  allow = true;
  handlers.get('pointerup')({ target: {} });
  await tick();
  assert.equal(blocked, false);
  assert.equal(handlers.size, 0);

  player.currentTime = 12;
  log.length = 0;
  const closeDetail = claimMusic('a.mp3', 1);
  await tick();
  closeDetail();
  await tick();
  assert.deepEqual(log, [], 'same track: no reload, pause or restart');
  assert.equal(player.currentTime, 12);

  const closeOther = claimMusic('b.mp3', 1);
  await tick();
  closeOther();
  await tick();
  assert.equal(player.currentTime, 12, 'feed track resumes where it was');

  leaveFeed();
  await tick();
  assert.equal(player.paused, true);
  delete globalThis.window;
  delete globalThis.Audio;
});
