// ExpectedSource: shared-upload spec: resume, ageing and retry classifications
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('MP4 muxing offsets the first playback-driven frame even when it starts after zero',()=>{
  const source=fs.readFileSync('apps/web/src/utils/videoOptimize.ts','utf8');
  assert.ok(/new Muxer\(\{[^;]+firstTimestampBehavior:\s*['"]offset['"]/.test(source));
});
const path='apps/web/src/upload/policy.ts';
const policy=fs.existsSync(path)?await import('../../'+path):{};
test('canvas crops and posters decode locally without a data: fetch under CSP',async t=>{
  t.mock.method(globalThis,'fetch',()=>{throw new Error('unexpected network call');});
  const image=await policy.previewSrcToFile('data:image/jpeg;base64,/9j/','cover');
  assert.equal(image.type,'image/jpeg');
  assert.deepEqual([...await image.bytes()],[255,216,255]);
});
test('resume omits completed parts, including last short slice',()=>{
  assert.ok(policy.remaining);
  const MiB=1024**2;
  assert.deepEqual(policy.remaining([{n:1,etag:'saved'},{n:2,url:'two'},{n:3,url:'three'}],17*MiB).map(x=>[x.start,x.end]),[[8*MiB,16*MiB],[16*MiB,17*MiB]]);
});
test('429 waits; unsupported or exhausted uploads stop; temporary failures retry',()=>{
  assert.ok(policy.retryDelay);
  assert.equal(policy.retryDelay(429,0,'5'),5000);
  for(const code of [413,415,507,401]) assert.equal(policy.retryDelay(code,0),null);
  assert.ok(policy.retryDelay(503,1)>policy.retryDelay(503,0));
});
test('post preflight checks every file using metadata already measured by the editor',()=>{
  const photo={type:'image/jpeg',size:100}, video={type:'video/quicktime',size:300};
  const imageMeta={width:100,height:100,duration:0}, videoMeta={width:1920,height:1080,duration:60};
  assert.doesNotThrow(()=>policy.validatePostFiles([photo,video],[imageMeta,videoMeta]));
  for(const bad of [{...photo,size:0},{...photo,type:'audio/mp4'}, {...photo,type:'image/svg+xml'}])
    assert.throws(()=>policy.validatePostFiles([photo,bad],[imageMeta,imageMeta]),/tệp|ảnh/i);
  assert.throws(()=>policy.validatePostFiles([video],[imageMeta]),/video/i);
  assert.throws(()=>policy.validatePostFiles([photo],[{...imageMeta,width:0}]),/ảnh/i);
});
test('progress uses total prepared bytes, not the current carousel item alone',()=>{
  assert.equal(typeof policy.byteProgress,'function');
  const files=[{size:60},{size:10},{size:30}];
  assert.equal(policy.byteProgress(files,0,60),60);
  assert.equal(policy.byteProgress(files,1,5),65);
  assert.equal(policy.byteProgress(files,2,30),100);
  assert.equal(policy.retryDelay(429,0,'0'),0);
});
test('restored transfer reports its first sample even when it equals the disk checkpoint',()=>{
  const source=fs.readFileSync('apps/web/src/upload/engine.ts','utf8');
  const progress=source.split('const progress = (bytes: number) => {')[1].split('const result=await retry')[0];
  assert.doesNotMatch(progress,/job\.percent !== percent/);
  assert.match(progress,/show\(job, 'uploading', percent\)/);
});
test('profile shows only a number, without restarting at zero after encoding',()=>{
  const label=policy.postProgress;
  assert.equal(label({status:'queued'}),'0%');
  assert.equal(label({status:'uploading',percent:37}),'37%');
  assert.equal(label({status:'encoding',encodingPercent:42}),'21%');
  assert.equal(label({status:'preparing',encodingPercent:50}),'25%');
  assert.equal(label({status:'uploading',encodingPercent:100,percent:0}),'50%');
  assert.equal(label({status:'uploading',encodingPercent:100,percent:60}),'80%');
  assert.equal(label({status:'offline',percent:37}),'37%');
  assert.equal(label({status:'uploading',percent:100}),'99%');
  assert.equal(label({status:'publishing'}),'100%');
  const grid=fs.readFileSync('apps/web/src/components/profile/TabPosts.tsx','utf8');
  assert.match(grid,/items-center justify-center[^]*ig-skeleton-vertical[^]*postProgress\(job\)/);
});
test('video encoding finishes on the final media event and reports actual frame time',()=>{
  const source=fs.readFileSync('apps/web/src/utils/videoOptimize.ts','utf8');
  assert.match(source,/addEventListener\(['"]ended['"], finish/);
  assert.match(source,/removeEventListener\(['"]ended['"], finish/);
  assert.ok(source.includes('onProgress?.('));
  assert.ok(fs.readFileSync('apps/web/src/upload/engine.ts','utf8').includes('skipPoster:'));
});
test('recent voice precedes post, aged video cannot starve',()=>{
  assert.ok(policy.priority);
  const video={purpose:'post',created:0,files:[{size:50000000,type:'video/mp4'}]};
  const voice={purpose:'message',created:1,files:[{size:1024,type:'audio/webm'}]};
  assert.ok(policy.priority(voice)>policy.priority(video));
  assert.ok(policy.priority({...voice,created:600000})<policy.priority(video));
});
