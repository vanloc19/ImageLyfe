import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = file => readFileSync(`apps/web/src/${file}`, 'utf8');
test('closing a failed post asks for confirmation and only discards its saved job',()=>{
  const feedback=read('upload/UploadFeedback.tsx');
  assert.ok(feedback.includes('DiscardDialog') && feedback.includes('discardFailedPost('));
  const discard=read('upload/engine.ts').split('export async function discardFailedPost(')[1]?.split('export ')[0];
  assert.ok(discard?.includes('getSessionUserId()') && discard.includes('disk.remove(') && discard.includes('hide('));
  assert.ok(!discard.includes('disk.purge('));
  const admission=read('upload/engine.ts').split('export async function enqueue(')[1].split('type Feedback')[0];
  assert.ok(admission.includes('navigator.locks.request') && admission.includes('!previous?.error'), 'a stale retry must not recreate a discarded job');
});
test('post preflight feedback has no progress or keep-tab hint and only success times out',()=>{
  const engine=read('upload/engine.ts').split('export function backgroundUpload(')[1].split('export async function')[0];
  assert.doesNotMatch(read('upload/UploadFeedback.tsx'),/postProgress|progressText/);
  assert.doesNotMatch(read('components/common/LoadingOverlay.tsx'),/progressText/);
  assert.doesNotMatch(read('components/common/LoadingOverlay.tsx'),/Vui lòng giữ tab này/);
  assert.doesNotMatch(engine,/const timer = window.setTimeout\(remove/);
  assert.match(read('components/common/LoadingOverlay.tsx'),/styles\.errorRing}><X /);
  assert.match(read('upload/UploadFeedback.tsx'),/status !== 'success'[\s\S]*?setTimeout[\s\S]*?SUCCESS_HOLD_MS/);
});

test('shared operation and legacy upload checks use the same 1.2s hold', () => {
  assert.match(read('components/common/LoadingOverlay.tsx'), /SUCCESS_HOLD_MS = 1200/);
  for (const path of ['post/PostUploadModal', 'story/CreateStoryModal', 'navigation/ReportProblemModal',
    'profile/UploadAvatarModal', 'setting/AccountContent', 'post/PostModal', 'story/AddStorySection', 'story/HighlightEditorModal']) {
    assert.match(read(`components/${path}.tsx`), /, SUCCESS_HOLD_MS\);/, path);
  }
});
test('tile retry clears only the matching error without showing another post spinner',()=>{
  const start=read('upload/engine.ts').split('export function backgroundUpload(')[1].split('void Promise.allSettled')[0];
  assert.match(start,/items\.filter\([\s\S]*?ownerId[\s\S]*?purpose[\s\S]*?ids\.includes\(ids\[0\]\)/);
  assert.match(start,/purpose === 'story' \|\| acknowledgePost/);
});
test('only initial post admission acknowledges valid media; restore and publication never show a second tick',()=>{
  const engine=read('upload/engine.ts');
  const submit=read('components/post/PostUploadModal.tsx').split('const handleSubmit = async')[1].split('const formData')[0];
  assert.match(submit,/validatePostFiles\([\s\S]*?await enqueue\([\s\S]*?backgroundUpload\('post'.*true\)/);
  assert.doesNotMatch(engine.split('async function run(')[1].split('async function execute(')[0],/useFeedback/);
  assert.match(engine,/purpose === 'post' && failure/);
  assert.ok(read('upload/transport.ts').includes('result.assetId !== session.id'));
  assert.match(engine,/backgroundUpload\(job.purpose,\[pending\],undefined,\[job.id\]\)/);
});
test('gateway dev watcher includes service controllers and workspace models',()=>{
  const config=JSON.parse(readFileSync('apps/gateway/package.json','utf8'));
  for(const dir of ['../../services','../../packages']) assert.ok(config.nodemonConfig?.watch?.includes(dir),dir);
});
test('avatar and highlight mutations share the operation overlay; chat remains inline',()=>{
  for(const file of ['profile/UploadAvatarModal','story/HighlightEditorModal','story/AddStorySection']) assert.ok(read(`components/${file}.tsx`).includes('ActionOverlay'),file);
  for(const file of ['MessengerWorkspace','MessageList','GroupConversation']) assert.doesNotMatch(read(`components/messenger/${file}.tsx`),/<(?:Loading|Action)Overlay/);
});
test('profile and account avatars use the shared delivery preset',()=>{
  for(const file of ['profile/ProfileView','setting/AccountContent']) assert.ok(read(`components/${file}.tsx`).includes('getOptimizedImageUrl(user.profilePicture'),file);
});
test('restored failures can retry and direct chat checks the active owner after publication',()=>{
  const engine=read('upload/engine.ts');
  assert.doesNotMatch(engine,/resolve\(\{completedElsewhere:true\}\)/);
  assert.match(engine,/disk\.restore[\s\S]*?backgroundUpload\(/);
  assert.match(read('components/messenger/GroupConversation.tsx'),/await enqueue\([\s\S]*?getSessionUserId\(\) !== myId/);
});
test('pending voice is inline and existing private media is not re-signed per new message',()=>{
  const list=read('components/messenger/MessageList.tsx');
  assert.ok(list.split('msg.mediaType === "audio" ? (')[1]?.split(') : msg.mediaType')[0].slice(0,650).includes('ig-skeleton-vertical'));
  assert.ok(read('upload/usePrivateMedia.ts').includes('expiresAt'));
});
test('a changed account cannot submit a file after measuring its dimensions',()=>{
  for(const name of ['MessengerWorkspace','GroupConversation']) {
    const src=read(`components/messenger/${name}.tsx`).split('await getMediaDimensions(')[1];
    assert.ok(/getSessionUserId\(\) !== (myId|userId)/.test(src.split('await enqueue(')[0]),name);
  }
});
test('queue admission is exclusive before the first asynchronous disk operation',()=>{
  const src=read('upload/engine.ts').split('export async function enqueue(')[1];
  assert.ok(src.split('await disk.load')[0].includes('admitting.add('));
  assert.ok(src.includes('admitting.delete('));
});
test('profile prefetch uses the same avatar and thumbnail sizes as rendering',()=>{
  const src=read('utils/profilePrefetch.ts');
  assert.ok(src.includes('getOptimizedImageUrl(res.user.profilePicture') && src.includes('getOptimizedImageUrl(url'));
});
test('generic modal guard and story reconciliation live above routes',()=>{
  const root=read('contexts/AppProviders.tsx');
  assert.ok(root.includes('observeDialogs') && root.includes('ig-story-created'));
});
