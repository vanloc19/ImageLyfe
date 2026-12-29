import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Static contracts for mobile crop-stage sizing and mobile comment chrome hiding.
const read = (p) => fs.readFileSync(new URL(`../../apps/web/src/${p}`, import.meta.url), 'utf8');

test('only the inner crop frame follows the selected ratio, not the mobile editor', () => {
  const tsx = read('components/post/upload/steps/CropStep.tsx');
  assert.match(tsx, /frameW: sh \* targetAspect, frameH: sh/);
  assert.match(tsx, /frameW: sw, frameH: sw \/ targetAspect/);

  const cropScss = read('components/post/upload/steps/CropStep.module.scss');
  assert.doesNotMatch(cropScss, /\.cropContent\s*\{[^}]*aspect-ratio:/);
  assert.match(cropScss, /\.cropImageContainer\s*\{[^}]*overflow:\s*hidden/);
  assert.doesNotMatch(cropScss, /\.cropImageContainer\s*\{[^}]*overflow:\s*visible/);

  const uploadScss = read('components/post/upload/UploadPost.module.scss');
  assert.doesNotMatch(uploadScss, /&\.stepCrop\s*\{[^}]*height:\s*auto/);
  assert.match(uploadScss, /@media \(max-width: 768px\)\s*\{[\s\S]*?&\.stepSelect,\s*&\.stepCrop,\s*&\.stepFilter,\s*&\.stepCaption\s*\{[^}]*width: 100%;[^}]*height: 100dvh;/);
  assert.match(uploadScss, /safe-area-inset-bottom/);
  for (const step of ['Filter', 'Caption', 'StoryMusic']) {
    const css = read(`components/post/upload/steps/${step}Step.module.scss`);
    assert.doesNotMatch(css, /flex: 0 0 50vh|min-height: 260px/);
    assert.match(css, /var\(--upload-preview/);
  }
});

test('mobile creation opens the form first; only an explicit import opens the device picker', () => {
  const select = read('components/post/upload/steps/SelectStep.tsx');
  assert.match(select, /accept="image\/\*,video\/\*"/);
  assert.match(select, /multiple/);
  assert.doesNotMatch(select, /useEffect|capture=/);
  for (const entry of ['navigation/NavigationSidebar', 'story/StoryBar']) {
    assert.doesNotMatch(read(`components/${entry}.tsx`), /useComposerPicker/);
  }
});

test('mobile grid uses the draft previews and selects the matching crop without uploading', () => {
  const flow = read('components/post/upload/UploadPostFlow.tsx');
  assert.match(flow, /isMobile && stepToRender === "crop"/);
  assert.match(flow, /mediaPreviews\?\.map/);
  assert.match(flow, /aria-pressed=\{[^}]*currentIndex/);
  assert.match(flow, /onSelectIndex\?\.\(/);
  assert.match(read('components/post/upload/UploadPost.module.scss'), /grid-template-columns: repeat\(4,/);
});

test('root class ig-mobile-comment-open toggles for mobile sheet mount only', () => {
  const tsx = read('components/post/CommentList.tsx');
  assert.match(tsx, /const mobileSheetOpen = Boolean\(onClose\)/);
  assert.match(tsx, /classList\.add\("ig-mobile-comment-open"\)/);
  assert.match(tsx, /classList\.remove\("ig-mobile-comment-open"\)/);
});

test('mobile header, bottom nav and post header stay in place under comment backdrop', () => {
  const header = read('components/feed/HomeClient.module.scss');
  const nav = read('components/navigation/NavigationSidebar.module.scss');
  const post = read('components/post/PostModal.module.scss');
  // No translate/visibility hide: returning chrome flashed on sheet close.
  assert.doesNotMatch(header, /ig-mobile-comment-open[\s\S]{0,200}translateY\(-100%\)/);
  assert.doesNotMatch(nav, /ig-mobile-comment-open[\s\S]{0,200}translate3d\(0,\s*100%/);
  assert.doesNotMatch(post, /ig-mobile-comment-open[\s\S]{0,200}visibility:\s*hidden/);
  assert.match(header, /ig-mobile-comment-open[\s\S]{0,200}pointer-events:\s*none/);
  assert.match(nav, /ig-mobile-comment-open[\s\S]{0,200}pointer-events:\s*none/);
});

test('mobile comment backdrop is a light dim and scroll-lock events cannot flip chrome', () => {
  const home = read('components/feed/HomeClient.tsx');
  const postModal = read('components/post/PostModal.tsx');
  const reels = read('components/reels/ReelsView.tsx');
  for (const src of [home, postModal, reels]) {
    assert.match(src, /backgroundColor: "rgba\(0, 0, 0, 0\.38\)"/);
    assert.doesNotMatch(src, /rgba\((?:12, 16, 20|0, 0, 0), 0\.(?:84|88|94)\)/);
  }
  assert.match(home, /classList\.contains\("ig-mobile-comment-open"\)/);
});

test('post header anchors avatar to top so caption expansion does not shift it', () => {
  const post = read('components/post/PostModal.module.scss');
  assert.match(post, /\.userInfo\s*\{[^}]*align-items:\s*flex-start/);
});
