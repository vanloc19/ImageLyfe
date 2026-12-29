// ExpectedSource: shared-upload spec: only verified ordered media, idempotent creation
import test from 'node:test';
import assert from 'node:assert/strict';
import {Post, Story, StoryMusic, Highlight} from '@imagelyfe/db';
import * as media from '@imagelyfe/media';
test('domain writes have durable unique publication keys that skip legacy records',()=>{
  for(const model of [Post,Story,StoryMusic,Highlight]) assert.ok(model.schema.indexes().some(([k,o])=>k.clientRequestId&&o.unique&&o.partialFilterExpression),model.modelName);
});
test('reject invalid or empty manifests before provider lookups',async()=>{
  assert.ok(media.resolveAssets);
  for(const assets of [[],Array(11).fill({assetId:'a'}),[{url:'https://example.org'}]])await assert.rejects(()=>media.resolveAssets('owner','post',{assets,clientRequestId:'12345678'}));
});
