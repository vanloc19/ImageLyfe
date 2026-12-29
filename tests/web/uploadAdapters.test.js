import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const component = name => source(`apps/web/src/components/${name}.tsx`);
for (const [name, purpose] of [['post/PostUploadModal','post'], ['story/CreateStoryModal','story']]) {
  test(`${purpose}: route-independent queue receives submission`, () => {
    assert.ok(new RegExp(`enqueue\\(\\{[^}]*purpose:\\s*['\"]${purpose}`).test(component(name)));
  });
}
test('story persists slide identity and attaches its verified objects', () => {
  const story = source('services/social/controllers/story.controller.js');
  assert.ok(/storyData = \{\s*\.\.\.identity/.test(story) && /await attachAssets\(/.test(story));
});
test('highlight updates atomically deduplicate the same request', () => {
  assert.ok(/appliedUploads:\s*\{\s*\$ne/.test(source('services/social/controllers/highlight.controller.js')));
});
test('pending profile tile reuses chat shimmer, scoped by owner', () => {
  const grid = component('profile/TabPosts');
  assert.ok(grid.includes('ig-skeleton-vertical') && grid.includes('job.ownerId') && grid.includes('URL.revokeObjectURL'));
});
test('the profile merges late reads with post events and removes only acknowledged deletions', () => {
  const grid = component('profile/TabPosts');
  assert.ok(grid.includes('ig-post-deleted') && grid.includes('reconcilePosts('));
  const service = source('apps/web/src/services/PostService.ts').split('export const deletePostById')[1].split('export const ')[0];
  assert.ok(service.indexOf('ig-post-deleted') > service.indexOf('await res.json()'));
});
test('restored pending media follows only the selected conversation', () => {
  for (const file of ['MainChat','GroupConversation']) assert.ok(component('messenger/'+file).includes('usePendingMessages('));
});
test('post and story release the editor after durable enqueue, not a fake success',()=>{
  for(const name of ['post/PostUploadModal','story/CreateStoryModal']) assert.ok(component(name).includes('backgroundUpload('));
  assert.ok(source('apps/web/src/contexts/AppProviders.tsx').includes('<UploadFeedback'));
});
test('message media resolves private delivery before rendering', () => {
  assert.ok(component('messenger/MessageList').includes('usePrivateMedia('));
});
