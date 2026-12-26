import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Static contracts for mobile crop-stage sizing and mobile comment chrome hiding.
const read = (p) => fs.readFileSync(new URL(`../../apps/web/src/${p}`, import.meta.url), 'utf8');

test('mobile crop stage follows active aspect ratio instead of a fixed tall dialog', () => {
  const tsx = read('components/post/upload/steps/CropStep.tsx');
  assert.match(tsx, /"--crop-aspect":\s*String\(targetAspect\)/);

  const cropScss = read('components/post/upload/steps/CropStep.module.scss');
  assert.match(cropScss, /@media \(max-width: 768px\)[\s\S]*?\.cropContent\s*\{[^}]*aspect-ratio:\s*var\(--crop-aspect,\s*1\)/);
  assert.match(cropScss, /\.cropImageContainer\s*\{[^}]*overflow:\s*hidden/);
  assert.doesNotMatch(cropScss, /\.cropImageContainer\s*\{[^}]*overflow:\s*visible/);

  const uploadScss = read('components/post/upload/UploadPost.module.scss');
  assert.match(uploadScss, /&\.stepCrop\s*\{[^}]*height:\s*auto/);
});

test('root class ig-mobile-comment-open toggles for mobile sheet mount only', () => {
  const tsx = read('components/post/CommentList.tsx');
  assert.match(tsx, /const mobileSheetOpen = Boolean\(onClose\)/);
  assert.match(tsx, /classList\.add\("ig-mobile-comment-open"\)/);
  assert.match(tsx, /classList\.remove\("ig-mobile-comment-open"\)/);
});

test('mobile header, bottom nav and post header hide under ig-mobile-comment-open', () => {
  const header = read('components/feed/HomeClient.module.scss');
  assert.match(header, /:global\(html\.ig-mobile-comment-open\) &\s*\{\s*@media \(max-width: 768px\)\s*\{[^}]*transform:\s*translateY\(-100%\)/);

  const nav = read('components/navigation/NavigationSidebar.module.scss');
  assert.match(nav, /:global\(html\.ig-mobile-comment-open\) &[\s\S]*?transform:\s*translate3d\(0,\s*100%,\s*0\)/);
  assert.match(nav, /:global\(html\.ios\.pwa-standalone\.ig-mobile-comment-open\) &\.mobileHidden/);

  const post = read('components/post/PostModal.module.scss');
  assert.match(post, /\.postHeader\s*\{[\s\S]*?:global\(html\.ig-mobile-comment-open\) &[\s\S]*?visibility:\s*hidden/);
});

test('post header anchors avatar to top so caption expansion does not shift it', () => {
  const post = read('components/post/PostModal.module.scss');
  assert.match(post, /\.userInfo\s*\{[^}]*align-items:\s*flex-start/);
});
