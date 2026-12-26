import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { REAL_VIRTUAL_VIDEOS, buildFaceAvatarFromVideoUrl, VIRTUAL_USERS, VIRTUAL_HOME_FEED, VIRTUAL_REELS_FEED, getVirtualHighlightsForUser } from '@imagelyfe/common';

const IMAGEKIT = 'https://ik.imagekit.io/';
const r2ImageRe = /\.r2\.dev\/[^"']+\.(jpe?g|png|webp|gif)/i;

test('migrated virtual catalog carries ImageKit avatar + poster URLs, never derived R2 jpg', () => {
  assert.equal(REAL_VIRTUAL_VIDEOS.length, 287);
  for (const rv of REAL_VIRTUAL_VIDEOS) {
    assert.ok(rv.url, 'video url');
    assert.ok(rv.avatarUrl?.startsWith(IMAGEKIT), `avatarUrl for ${rv.publicId}`);
    assert.ok(rv.posterUrl?.startsWith(IMAGEKIT), `posterUrl for ${rv.publicId}`);
    assert.doesNotMatch(rv.avatarUrl, r2ImageRe);
    assert.doesNotMatch(rv.posterUrl, r2ImageRe);
  }
});

test('buildFaceAvatarFromVideoUrl does not invent nonexistent R2 .jpg URLs', () => {
  const r2 = 'https://pub-example.r2.dev/migrated/virtualReels/foo-h264.mp4';
  assert.equal(buildFaceAvatarFromVideoUrl(r2, 2), '');
  const legacy =
    'https://res.cloudinary.com/demo/video/upload/v123/reels-virtual/rv_abc.mp4';
  assert.match(buildFaceAvatarFromVideoUrl(legacy, 2), /so_2,c_thumb,g_face/);
});

test('virtual users and video posts use ImageKit avatars/posters instead of R2 images', () => {
  const r2Avatars = VIRTUAL_USERS.filter((u) => r2ImageRe.test(String(u.profilePicture || '')));
  assert.equal(r2Avatars.length, 0);
  const migratedAvatarUsers = VIRTUAL_USERS.filter((u) =>
    String(u.profilePicture || '').startsWith(IMAGEKIT)
  );
  assert.ok(migratedAvatarUsers.length > 0);

  const videoPosts = [...VIRTUAL_HOME_FEED, ...VIRTUAL_REELS_FEED].filter(
    (p) => p.type === 'video' && String(p.fileUrl || '').includes('.r2.dev')
  );
  assert.ok(videoPosts.length > 0);
  const missingPoster = videoPosts.filter(
    (p) => !String(p.posterUrl || '').startsWith(IMAGEKIT)
  );
  assert.equal(missingPoster.length, 0);
  for (const p of videoPosts) {
    const videoMedia = (p.media || []).find((m) => m?.type === 'video');
    if (videoMedia) assert.ok(String(videoMedia.posterUrl || '').startsWith(IMAGEKIT));
  }
});

test('virtual highlights and stories expose posterUrl for R2 videos', () => {
  const woman = VIRTUAL_USERS.find(
    (u) => u.gender === 'women' && typeof u.highlightRealVideoIndex === 'number'
  );
  assert.ok(woman);
  const highlights = getVirtualHighlightsForUser(woman);
  const videoItem = highlights.flatMap((h) => h.items).find((i) => i.mediaType === 'video');
  assert.ok(videoItem, 'expected an exclusive highlight video');
  assert.ok(videoItem.posterUrl?.startsWith(IMAGEKIT));
  const albumWithVideo = highlights.find((h) =>
    h.items.some((i) => i.mediaType === 'video' && i.media === videoItem.media)
  );
  assert.ok(albumWithVideo.coverUrl?.startsWith(IMAGEKIT));

  const storiesSrc = fs.readFileSync(
    new URL('../../packages/common/helper/virtualStories.js', import.meta.url),
    'utf8'
  );
  assert.match(storiesSrc, /mediaType: "video",\s*\n\s*posterUrl: vid\.posterUrl \|\| null/);
});

test('frontend enables CORS only for configured ImageLyfe R2 public bucket hosts', () => {
  const iosPool = fs.readFileSync(
    new URL('../../apps/web/src/utils/iosVideoPool.ts', import.meta.url),
    'utf8'
  );
  assert.match(iosPool, /export function isVideoCorsHost/);
  assert.match(iosPool, /process\.env\.NEXT_PUBLIC_MEDIA_ORIGINS/);
  assert.match(iosPool, /CORS_MEDIA_HOSTS\.has\(hostname\)/);
  assert.match(iosPool, /!hostname\.endsWith\("\.r2\.dev"\) \|\| CORS_MEDIA_HOSTS\.has\(hostname\)/);
  assert.match(iosPool, /if \(src !== undefined && !isVideoCorsHost\(src\)\) return false;/);

  const videoPlayer = fs.readFileSync(
    new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url),
    'utf8'
  );
  assert.match(videoPlayer, /shouldUseVideoCrossOrigin\(compatibleSrc\)/);

  const highlight = fs.readFileSync(
    new URL('../../apps/web/src/components/story/HighlightViewerModal.tsx', import.meta.url),
    'utf8'
  );
  assert.match(highlight, /shouldUseVideoCrossOrigin\(sl\.media\)/);

  const prefetch = fs.readFileSync(
    new URL('../../apps/web/src/utils/mediaPrefetch.ts', import.meta.url),
    'utf8'
  );
  assert.match(prefetch, /if \(!isVideoCorsHost\(compatible\)\) return compatible;/);
  assert.match(prefetch, /if \(!isVideoCorsHost\(trimmed\)\) return trimmed;/);
});
