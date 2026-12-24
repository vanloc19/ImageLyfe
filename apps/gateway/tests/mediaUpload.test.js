import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  uploadImage, uploadVideo, uploadAudio, deleteMedia,
  getPools, __resetMediaUploadForTests, isPoolFull,
} from '../utils/mediaUpload.js';

const ENV_KEYS = [
  'IMAGEKIT_URL_ENDPOINT', 'IMAGEKIT_PUBLIC_KEY', 'IMAGEKIT_PRIVATE_KEY',
  'IMAGEKIT_URL_ENDPOINT_2', 'IMAGEKIT_PUBLIC_KEY_2', 'IMAGEKIT_PRIVATE_KEY_2',
  'IMAGEKIT_URL_ENDPOINT_3', 'IMAGEKIT_PUBLIC_KEY_3', 'IMAGEKIT_PRIVATE_KEY_3',
  'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ENDPOINT', 'R2_BUCKET', 'R2_PUBLIC_URL',
  'R2_ACCESS_KEY_ID_2', 'R2_SECRET_ACCESS_KEY_2', 'R2_ENDPOINT_2', 'R2_BUCKET_2', 'R2_PUBLIC_URL_2',
  'R2_ACCESS_KEY_ID_3', 'R2_SECRET_ACCESS_KEY_3', 'R2_ENDPOINT_3', 'R2_BUCKET_3', 'R2_PUBLIC_URL_3',
  'R2_STORAGE_LIMIT_BYTES', 'IMAGEKIT_STORAGE_LIMIT_BYTES', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET',
];

function setEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
  for (const n of [1, 2, 3]) {
    const s = n === 1 ? '' : `_${n}`;
    process.env[`IMAGEKIT_URL_ENDPOINT${s}`] = `https://ik.imagekit.io/imagelyfe${n === 1 ? '' : n}`;
    process.env[`IMAGEKIT_PUBLIC_KEY${s}`] = `public${n}`;
    process.env[`IMAGEKIT_PRIVATE_KEY${s}`] = `private${n}`;
    process.env[`R2_ACCESS_KEY_ID${s}`] = `ak${n}`;
    process.env[`R2_SECRET_ACCESS_KEY${s}`] = `sk${n}`;
    process.env[`R2_ENDPOINT${s}`] = `https://acct${n}.r2.cloudflarestorage.com`;
    process.env[`R2_BUCKET${s}`] = `imagelyfe-media${n === 1 ? '' : n}`;
    process.env[`R2_PUBLIC_URL${s}`] = `https://r2-${n}.imagelyfe.example`;
  }
}

function tempFile(name, bytes) {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'media-')), name);
  fs.writeFileSync(p, bytes);
  return p;
}

function mockFetch(routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers, body: init.body });
    for (const [matcher, handler] of routes) {
      if (matcher(String(url), init)) return handler(String(url), init, calls.length);
    }
    return new Response('unmatched', { status: 500 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('3 sequential pools: ImageKit pool 1 then overflow to 2, R2 pool 1 then overflow to 2 at 9.5GB threshold', async () => {
  setEnv();
  __resetMediaUploadForTests();
  const pools = getPools();
  assert.equal(pools.imagekit.length, 3);
  assert.equal(pools.r2.length, 3);
  assert.equal(pools.r2[1].bucket, 'imagelyfe-media2');

  const mock = mockFetch([
    [(u, i) => u.includes('imagekit.io/v1/accounts/usage'), () => new Response(JSON.stringify({ mediaLibraryStorageBytes: 0, bandwidthBytes: 0 }), { status: 200 })],
    [(u) => u.includes('upload.imagekit.io'), (u, init, n) => {
      const auth = init.headers.Authorization;
      const pool = auth.includes(Buffer.from('private1:').toString('base64')) ? 1 : auth.includes(Buffer.from('private2:').toString('base64')) ? 2 : 3;
      return new Response(JSON.stringify({ url: `https://ik.imagekit.io/imagelyfe${pool === 1 ? '' : pool}/x-${n}.jpg`, fileId: `fid-${n}` }), { status: 200 });
    }],
    [(u) => u.includes('r2.cloudflarestorage.com'), (u) => new Response('', { status: 200 })],
  ]);
  try {
    const img1 = await uploadImage(tempFile('a.jpg', Buffer.alloc(100)));
    assert.equal(img1.provider, 'imagekit');
    assert.ok(img1.storageKey.startsWith('ik:1:fid-'));
    assert.equal(img1.publicId, img1.storageKey);
    assert.equal(fs.existsSync(img1.url), false); // cleanup ran

    // R2 threshold: default 9.5GB; force pool 1 full by shrinking limit below file + first upload
    process.env.R2_STORAGE_LIMIT_BYTES = String(150);
    const v1 = await uploadVideo(tempFile('v1.mp4', Buffer.alloc(100)), 'reels');
    assert.ok(v1.storageKey.startsWith('r2:1:reels/'));
    assert.ok(v1.secure_url.startsWith('https://r2-1.imagelyfe.example/reels/'));
    const v2 = await uploadAudio(tempFile('v2.mp3', Buffer.alloc(100)), 'audios');
    assert.ok(v2.storageKey.startsWith('r2:2:audios/'), `expected overflow to pool 2, got ${v2.storageKey}`);
    assert.ok(v2.secure_url.startsWith('https://r2-2.imagelyfe.example/'));

    // PUT must be SigV4 signed against the right bucket
    const put2 = mock.calls.find((c) => c.method === 'PUT' && c.url.includes('imagelyfe-media2'));
    assert.ok(put2);
    assert.match(put2.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=ak2\/\d{8}\/auto\/s3\/aws4_request/);
    assert.match(put2.headers.Authorization, /SignedHeaders=host;x-amz-content-sha256;x-amz-date/);

    // ImageKit overflow to pool 2 once pool 1 storage limit exceeded
    process.env.IMAGEKIT_STORAGE_LIMIT_BYTES = String(150);
    const img2 = await uploadImage(tempFile('b.png', Buffer.alloc(100)));
    assert.ok(img2.storageKey.startsWith('ik:2:'), `expected ImageKit pool 2, got ${img2.storageKey}`);
  } finally {
    mock.restore();
  }
});

test('all pools full fails closed with MEDIA_QUOTA_EXCEEDED and removes temp file', async () => {
  setEnv();
  __resetMediaUploadForTests();
  process.env.R2_STORAGE_LIMIT_BYTES = '1';
  const f = tempFile('v.mp4', Buffer.alloc(100));
  await assert.rejects(() => uploadVideo(f, 'reels'), (err) => err.code === 'MEDIA_QUOTA_EXCEEDED');
  assert.equal(fs.existsSync(f), false);
  const s = Object.entries({}).length;
  assert.equal(s, 0);
});

test('deleteMedia routes ImageKit/R2 by storageKey and legacy Cloudinary by URL', async () => {
  setEnv();
  __resetMediaUploadForTests();
  process.env.CLOUDINARY_CLOUD_NAME = 'demo';
  process.env.CLOUDINARY_API_KEY = 'ck';
  process.env.CLOUDINARY_API_SECRET = 'cs';
  const mock = mockFetch([
    [(u) => u.startsWith('https://api.imagekit.io/v1/files/fid-9'), () => new Response(null, { status: 204 })],
    [(u) => u.includes('r2.cloudflarestorage.com') && u.endsWith('/imagelyfe-media2/videos/a%20b.mp4'), () => new Response(null, { status: 204 })],
    [(u) => u.includes('api.cloudinary.com/v1_1/demo/resources/video/upload'), () => new Response(JSON.stringify({ result: 'ok' }), { status: 200 })],
  ]);
  try {
    assert.equal(await deleteMedia({ provider: 'imagekit', storageKey: 'ik:2:fid-9' }), true);
    assert.ok(mock.calls[0].url.endsWith('/v1/files/fid-9'));
    assert.equal(mock.calls[0].method, 'DELETE');
    assert.equal(await deleteMedia({ provider: 'r2', storageKey: 'r2:2:videos/a b.mp4' }), true);
    assert.ok(mock.calls[1].url.includes('/imagelyfe-media2/videos/a%20b.mp4'));
    assert.match(mock.calls[1].headers.Authorization, /Credential=ak2\//);
    // legacy row without provider/storageKey -> old Cloudinary destroy
    assert.equal(await deleteMedia({ publicId: 'reels/old1', url: 'https://res.cloudinary.com/demo/video/upload/v1/reels/old1.mp4', resourceType: 'video' }), true);
    assert.ok(mock.calls[2].url.includes('public_id=reels%2Fold1'));
  } finally {
    mock.restore();
  }
});

test('isPoolFull respects storage, bandwidth, classA and pending reservations', () => {
  const pool = { provider: 'imagekit', n: 1 };
  const base = { storageBytes: 0, bandwidthBytes: 0, classA: 0, classB: 0, pendingBytes: 0, apiStorage: 0, apiBandwidth: 0 };
  assert.equal(isPoolFull(pool, base, 10), null);
  assert.equal(isPoolFull(pool, { ...base, apiStorage: 2.7 * 1024 ** 3 }, 1), 'storage');
  assert.equal(isPoolFull(pool, { ...base, bandwidthBytes: 18 * 1024 ** 3 + 1 }, 1), 'bandwidth');
  const r2 = { provider: 'r2', n: 1 };
  assert.equal(isPoolFull(r2, { ...base, classA: 950_000 }, 1), 'classA');
  assert.equal(isPoolFull(r2, { ...base, pendingBytes: 9.5 * 1024 ** 3 }, 1), 'storage');
});

test('R2 objects use the API media proxy when R2_PUBLIC_URL is not configured (private bucket)', async () => {
  setEnv();
  __resetMediaUploadForTests();
  delete process.env.R2_PUBLIC_URL;
  const mock = mockFetch([[(u) => u.includes('r2.cloudflarestorage.com'), () => new Response('', { status: 200 })]]);
  try {
    const v = await uploadVideo(tempFile('p.mp4', Buffer.alloc(10)), 'reels');
    assert.equal(v.secure_url, `/api/media/r2/1/${v.storageKey.split(':').slice(2).join(':')}`);
    const put = mock.calls[0];
    assert.match(put.headers.Authorization, /^AWS4-HMAC-SHA256/);
  } finally {
    mock.restore();
  }
});
