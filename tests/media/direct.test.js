// ExpectedSource: shared-upload spec, decimal ceilings and R2 multipart policy
import test from 'node:test';
import assert from 'node:assert/strict';
import * as media from '@imagelyfe/media';
import * as db from '@imagelyfe/db';
const MiB = 1024**2;
test('9.5 decimal GB is the last R2 byte, pending counts', () => {
  assert.equal(media.isPoolFull({provider:'r2'}, {storageBytes:9499999999,pendingBytes:1},1),'storage');
});
test('direct multipart starts at 16 MiB; rejects invalid chat sizes, types and client-selected pool', () => {
  assert.ok(media.uploadPlan);
  const plan=(size,extra={})=>media.uploadPlan({purpose:'post',mime:'video/mp4',size,...extra});
  assert.equal(plan(16*MiB-1).parts,0);
  assert.equal(plan(16*MiB).parts,2);
  assert.equal(plan(16*MiB+1).parts,3);
  assert.throws(()=>plan(11*MiB,{purpose:'group'}));
  assert.throws(()=>plan(1024,{mime:'image/svg+xml'}));
  assert.throws(()=>plan(1024,{pool:2}));
  assert.throws(()=>plan(0));
});
test('session identity unique across restarts and TTL never deletes attached asset metadata',()=>{
  assert.ok(db.UploadAsset);
  const indexes=db.UploadAsset.schema.indexes();
  assert.ok(indexes.some(([k,o])=>k.owner && k.request && k.slot && o.unique));
  assert.ok(indexes.some(([k,o])=>k.purgeAt && o.expireAfterSeconds===0));
});
