import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isPostIndexWorthy,
  isProfileIndexWorthy,
  normalizeQualityCaptionKey,
  pickUniqueByCaption,
  buildIndexNowPayload,
  resolvePublicSiteUrl,
  submitIndexNow,
  pingPublicPaths,
  INDEXNOW_KEY,
} from '@imagelyfe/common';

const goodCaption = 'Chiều thứ Sáu ở Cần Thơ, nắng nhẹ qua hàng cây bên bờ kè mát lạnh.';

test('post quality gate accepts rich caption with valid media and activity, rejects thin/duplicate', () => {
  const base = {
    type: 'image',
    caption: goodCaption,
    fileUrl: 'https://cdn.example.com/photo.jpg',
    images: ['https://cdn.example.com/photo.jpg'],
    likesCount: 12,
    commentsCount: 2,
  };
  assert.equal(isPostIndexWorthy(base), true);
  assert.equal(isPostIndexWorthy({ ...base, caption: 'ảnh đẹp' }), false);
  assert.equal(isPostIndexWorthy({ ...base, caption: '' }), false);
  assert.equal(isPostIndexWorthy({ ...base, caption: 'test 123' }), false);
  assert.equal(isPostIndexWorthy(base, { duplicateCaption: true }), false);
  assert.equal(isPostIndexWorthy({ ...base, fileUrl: '', images: [] }), false);
  assert.equal(isPostIndexWorthy({ ...base, likesCount: 1, commentsCount: 0 }), false);
  assert.equal(
    isPostIndexWorthy({
      type: 'video',
      caption: goodCaption + ' clip ngắn',
      fileUrl: 'https://cdn.example.com/clip.mp4',
      posterUrl: 'https://cdn.example.com/poster.jpg',
      likesCount: 10,
      commentsCount: 3,
    }),
    true
  );
  assert.equal(
    isPostIndexWorthy({
      type: 'video',
      caption: goodCaption + ' clip ngắn',
      fileUrl: 'https://cdn.example.com/clip.mp4',
      likesCount: 10,
      commentsCount: 3,
    }),
    false
  );
});

test('profile quality gate requires usable bio, avatar, and content', () => {
  const good = {
    bio: 'Thích chụp phong cảnh hoàng hôn và làm vlog ngắn mỗi cuối tuần.',
    profilePicture: 'https://cdn.example.com/avatar.jpg',
    postsCount: 4,
    recentPosts: [],
  };
  assert.equal(isProfileIndexWorthy(good), true);
  assert.equal(isProfileIndexWorthy({ ...good, bio: 'hello' }), false);
  assert.equal(isProfileIndexWorthy({ ...good, profilePicture: '' }), false);
  assert.equal(isProfileIndexWorthy({ ...good, postsCount: 0 }), false);
});

test('caption normalization and unique picker remove normalized duplicates', () => {
  assert.equal(normalizeQualityCaptionKey('  Chiều nay ☀️ ở Cần Thơ!! '), 'chiều nay ở cần thơ');
  const picked = pickUniqueByCaption([
    { caption: 'Chiều nay ở Cần Thơ nhé bạn ơi' },
    { caption: 'chiều nay ở cần thơ nhé bạn ơi!!' },
    { caption: 'Sáng chủ nhật uống cà phê sữa đá' },
  ]);
  assert.equal(picked.length, 2);
});

test('IndexNow payload, key file, and submission are safe and well-formed', async () => {
  assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
  const keyFile = fs.readFileSync(
    new URL(`../../apps/web/public/${INDEXNOW_KEY}.txt`, import.meta.url),
    'utf8'
  );
  assert.equal(keyFile.trim(), INDEXNOW_KEY);

  assert.equal(resolvePublicSiteUrl({}), 'https://imagelyfe.vercel.app');
  const payload = buildIndexNowPayload(
    ['https://imagelyfe.vercel.app/reels/abc', 'not-a-url', 'https://imagelyfe.vercel.app/reels/abc'],
    { siteUrl: 'https://imagelyfe.vercel.app/', key: INDEXNOW_KEY }
  );
  assert.equal(payload.host, 'imagelyfe.vercel.app');
  assert.equal(payload.keyLocation, `https://imagelyfe.vercel.app/${INDEXNOW_KEY}.txt`);
  assert.deepEqual(payload.urlList, ['https://imagelyfe.vercel.app/reels/abc']);

  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };
  const res = await submitIndexNow(['https://imagelyfe.vercel.app/post/1'], {
    env: { SITE_URL: 'https://imagelyfe.vercel.app' },
    fetchImpl: fakeFetch,
  });
  assert.equal(res.submitted, true);
  assert.equal(res.count, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.indexnow.org/indexnow');

  const disabled = await submitIndexNow(['https://imagelyfe.vercel.app/post/1'], {
    env: { INDEXNOW_DISABLED: '1' },
    fetchImpl: fakeFetch,
  });
  assert.equal(disabled.submitted, false);
  assert.equal(disabled.reason, 'disabled');

  const pong = await pingPublicPaths(['/reels/abc'], {
    env: { SITE_URL: 'https://imagelyfe.vercel.app' },
    fetchImpl: fakeFetch,
  });
  assert.equal(pong.submitted, true);
  assert.equal(calls[1].body.urlList[0], 'https://imagelyfe.vercel.app/reels/abc');

  const broken = await submitIndexNow(['https://imagelyfe.vercel.app/post/1'], {
    env: { SITE_URL: 'https://imagelyfe.vercel.app' },
    fetchImpl: async () => {
      throw new Error('network_down');
    },
  });
  assert.equal(broken.submitted, false);
});
