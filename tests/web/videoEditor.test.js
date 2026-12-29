import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as policy from '../../apps/web/src/upload/policy.ts';

const source = path => readFileSync(`apps/web/src/${path}`, 'utf8');
const steps = 'components/post/upload/steps/';

test('long Reel sources can select later segments, but never more than 180 seconds', () => {
  const video = {type:'video/mp4', size:100};
  const validate = (trimStart, trimEnd) => policy.validatePostFiles([video], [{width:640,height:480,duration:400,trimStart,trimEnd}]);
  assert.throws(() => validate(0,180.01), /3 phút/);
  for (const range of [[-1,20],[30,30],[100,NaN],[390,410],[0,0]]) assert.throws(() => validate(...range));
  assert.doesNotThrow(() => validate(220,400));
  assert.deepEqual(policy.reelTrim(0, 400, 'end'), {trimStart:220,trimEnd:400});
  assert.deepEqual(policy.reelTrim(10, 400, 'start'), {trimStart:10,trimEnd:190});
  assert.deepEqual(policy.reelTrim(10, 25, 'start'), {trimStart:10,trimEnd:25});
});

test('initial and appended media retain their original aspect; only a drag reveals the grid', () => {
  for (const file of ['components/post/PostUploadModal.tsx','components/story/CreateStoryModal.tsx']) {
    const modal = source(file);
    assert.equal(modal.match(/\.map\(\(\) => "original"\)/g)?.length >= 2, true);
    assert.equal(modal.match(/\.map\(originalAspect\)/g)?.length, 2);
  }
  assert.equal(policy.originalAspect({width:1920,height:1080}),16/9);
  assert.equal(policy.originalAspect({width:900,height:1600}),9/16);
  const crop = source(steps+'CropStep.tsx');
  assert.match(crop, /isDragging && \(\s*<div className=\{styles.cropGrid/);
  assert.ok(crop.indexOf('setIsDragging(true)') > crop.indexOf('const handlePointerMove'));
});

test('editor preview surrounds use panel colors, including the narrow caption layout', () => {
  for (const step of ['Filter','Caption','StoryMusic','Crop']) {
    const css = source(`${steps}${step}Step.module.scss`);
    assert.ok(!/background-color: #(?:262b31|0c1014)/.test(css),step);
    if (step === 'Crop') assert.ok(!css.includes('#262b31'));
  }
});

test('presentation delay belongs to post feedback, not queue execution or Story', () => {
  const ui = source('upload/UploadFeedback.tsx');
  assert.match(ui, /const checking = item\?\.purpose === 'post' && item.status === 'success' && current.length > 0 && acknowledged !== item/);
  assert.match(ui, /setAcknowledged\(item\), 2000/);
  assert.match(ui, /acknowledged === item \? 2400 : SUCCESS_HOLD_MS/);
  assert.doesNotMatch(source('upload/engine.ts'), /setTimeout\([^;]*, (2000|2400|SUCCESS_HOLD_MS)\)/);
});

test('untouched Story slides use the original File rather than fetching a blob URL under CSP', () => {
  const story = source('components/story/CreateStoryModal.tsx');
  assert.match(story, /if \(!area\) return null;\s*return cropImageFromPixels/);
  assert.match(story, /let uploadFile = original;[\s\S]*if \(kind === "image" && croppedMediaPreviews\[i\]\)/);
});

test('Story without music keeps original sound in both upload paths', () => {
  const story = source('components/story/CreateStoryModal.tsx');
  assert.equal(story.match(/muteAudio: Boolean\(cfg.selectedMusic && cfg.muteOriginalAudio\)/g)?.length, 2);
});

test('a missing AAC encoder must not silently remove an existing audio track', () => {
  const video = source('utils/videoOptimize.ts');
  assert.ok(!video.includes('muteAudio || typeof AudioEncoder'));
  assert.ok(video.includes('getPrimaryAudioTrack()'));
  assert.ok(video.includes('addAudioChunkRaw('));
  assert.ok(video.includes('Không thể giữ âm thanh gốc'));
});
