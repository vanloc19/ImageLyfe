import test from 'node:test';
import assert from 'node:assert/strict';
import {UploadAsset, Post, Highlight, Message, GroupMessage, GroupConversation} from '@imagelyfe/db';
import {readPrivate, resolveAssets} from '@imagelyfe/media';
import {createHighlight} from '@imagelyfe/social';
const query = value => ({select(){return this;},lean:async()=>value});
const request='request-001';

test('POST /posts/create accepts a direct JSON manifest without multipart and replays the same post', async t => {
  const { default: express } = await import('express');
  const { default: jwt } = await import('jsonwebtoken');
  const { randomUUID } = await import('node:crypto');
  const { createRouter } = await import('@imagelyfe/social');
  const { User } = await import('@imagelyfe/db');
  const { mediaMaskMiddleware } = await import('@imagelyfe/common');
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = randomUUID();
  t.after(() => { if (previous === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previous; });
  const id = '1'.repeat(24), user = { id, _id:id, isPrivate:true, followers:[] };
  t.mock.method(User, 'findById', () => ({ ...user, select: async () => user }));
  t.mock.method(User, 'findByIdAndUpdate', async () => {});
  t.mock.method(UploadAsset, 'findOne', q => query(q.owner === id && q.request === request && q.purpose === 'post' && q._id === 'photo' ? {
    type:'image', url:'https://media.invalid/photo.jpg', provider:'imagekit', storageKey:'ik:1:photo',
  } : null));
  t.mock.method(UploadAsset, 'updateMany', async () => ({modifiedCount:1}));
  let saved;
  t.mock.method(Post, 'findOne', q => ({populate: () => query(q.author === id && q.clientRequestId === request ? saved : null)}));
  t.mock.method(Post.prototype, 'save', async function () { await this.validate(); saved = this.toObject(); });
  const app = express();
  app.use(express.json(), mediaMaskMiddleware, createRouter({io:{to:()=>({emit(){}})},ensureVirtualMessengerSeeded:async()=>{}}));
  const server = app.listen(0,'127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve,reject) => server.once('listening',resolve).once('error',reject));
  const send = body => fetch(`http://127.0.0.1:${server.address().port}/posts/create`, {
    method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({id},process.env.JWT_SECRET,{expiresIn:60})}`},body:JSON.stringify(body),
  });
  const base = {caption:'QA',taggedUsers:[],clientRequestId:request};
  assert.equal((await send(base)).status,400);
  for (const status of [201,200]) {
    const response=await send({...base,assets:[{assetId:'photo',ready:true}]});
    assert.equal(response.status,status);
    const {post}=await response.json();
    assert.equal(post._id,String(saved._id));
    assert.equal(post.fileUrl,'https://media.invalid/photo.jpg');
    assert.equal(post.media[0].storageKey,undefined);
  }
  assert.equal(Post.prototype.save.mock.callCount(),1);
});

test('HTTP: music requires an admin and replaying music or a Highlight edit does not duplicate it', async t => {
  const {default: express} = await import('express');
  const {default: jwt} = await import('jsonwebtoken');
  const {randomUUID} = await import('node:crypto');
  const {createRouter} = await import('@imagelyfe/social');
  const {User, StoryMusic} = await import('@imagelyfe/db');
  const owner = '1'.repeat(24), album = '2'.repeat(24);
  const previous = {JWT_SECRET:process.env.JWT_SECRET, MEDIA_ADMIN_IDS:process.env.MEDIA_ADMIN_IDS};
  t.after(() => {
    for (const [key,value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  process.env.JWT_SECRET = randomUUID();
  process.env.MEDIA_ADMIN_IDS = owner;
  t.mock.method(User, 'findById', id => ({select: async () => ({_id:id})}));
  t.mock.method(UploadAsset, 'findOne', q => query(q.owner === owner && q.request === request && q.purpose === q._id ? {
    type:q.purpose === 'music' ? 'audio' : 'image', url:`https://media.invalid/${q._id}`, storageKey:`fixture:${q._id}`,
  } : null));
  t.mock.method(UploadAsset, 'updateMany', async () => ({modifiedCount:1}));
  let music, doc = {owner,__v:0,items:[{media:'existing',mediaType:'image'}],appliedUploads:[]};
  t.mock.method(StoryMusic, 'findOne', async q => q.uploader === owner && q.clientRequestId === request ? music : null);
  t.mock.method(StoryMusic, 'create', async row => (music = row));
  t.mock.method(Highlight, 'findById', async () => structuredClone(doc));
  t.mock.method(Highlight, 'findOneAndUpdate', async (q, update) => {
    if (doc.appliedUploads.includes(q.appliedUploads.$ne)) return null;
    doc = {...doc, ...update.$set, __v:doc.__v+1, appliedUploads:[update.$addToSet.appliedUploads]};
    return doc;
  });
  t.mock.method(Highlight, 'findOne', async q => doc.appliedUploads.includes(q.appliedUploads) ? doc : null);
  const app = express();
  app.use(express.json(),createRouter({io:{},ensureVirtualMessengerSeeded:async()=>{}}));
  const server = app.listen(0,'127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve,reject) => server.once('listening',resolve).once('error',reject));
  const send = (purpose,id=owner) => fetch(`http://127.0.0.1:${server.address().port}` + (purpose==='music' ? '/admin/upload' : `/highlights/${album}`), {
    method:purpose==='music' ? 'POST' : 'PATCH',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt.sign({id},process.env.JWT_SECRET,{expiresIn:60})}`},
    body:JSON.stringify({clientRequestId:request,assets:[{assetId:purpose}],singer:'QA',nameMusic:'Sample',image:'https://media.invalid/cover'}),
  });
  assert.equal((await send('music','3'.repeat(24))).status,403);
  assert.equal((await send('music')).status,201);
  assert.equal((await send('music')).status,200);
  assert.equal(StoryMusic.create.mock.callCount(),1);
  assert.equal(music.media,'https://media.invalid/music');
  for(let i=0;i<2;i++) {
    const response = await send('highlight');
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).highlight.items.map(x=>x.media),['existing','https://media.invalid/highlight']);
  }
  assert.equal(doc.__v,1);
});
test('post deletion releases each direct object and poster once, after detaching the post',async t=>{
  const {deletePostById}=await import('@imagelyfe/social');
  t.mock.method(globalThis,'fetch',async()=>{throw new Error('Unexpected provider request');});
  const {User,Share,Story,ArchivedStorie}=await import('@imagelyfe/db');
  const cleaned=[];
  for(const model of [Share,Story,ArchivedStorie]) t.mock.method(model,'deleteMany',async filter=>{cleaned.push(filter);});
  const owner='1'.repeat(24),postId='2'.repeat(24);
  let removed=false;
  const keys=[];
  const media=[{storageKey:'r2:2:file',posterStorageKey:'ik:1:poster',type:'video'},{storageKey:'ik:2:image',type:'image'}];
  t.mock.method(User,'findById',async()=>({_id:owner,isPrivate:true}));
  t.mock.method(User,'findByIdAndUpdate',async()=>{});
  t.mock.method(User,'bulkWrite',async()=>{});
  t.mock.method(Post,'findById',()=>({populate:async()=>({author:{_id:owner},...media[0],media,deleteOne:async()=>{removed=true;}})}));
  t.mock.method(UploadAsset,'findOne',q=>{keys.push([removed,q.storageKey]);return query({state:'removed'});});
  const res={status(code){this.code=code;return this;},json(){}};
  await deletePostById({user:{id:owner},params:{postId}},res);
  assert.equal(res.code,200);
  assert.deepEqual(keys,[[true,'r2:2:file'],[true,'ik:1:poster'],[true,'ik:2:image']]);
  assert.deepEqual(cleaned,[{postId},{sharedPostId:postId},{sharedPostId:postId}]);
});
test('deleting a Highlight releases its direct objects and posters after a version-checked removal',async t=>{
  const {deleteHighlight}=await import('@imagelyfe/social');
  const owner='1'.repeat(24),id='2'.repeat(24);
  const doc={owner,__v:3,items:[{storageKey:'r2:2:file',posterStorageKey:'ik:1:cover'}]};
  let removed=false;const keys=[];
  t.mock.method(Highlight,'findById',async()=>doc);
  t.mock.method(Highlight,'findOneAndDelete',async q=>{removed=q.__v===3 && q.owner===owner && q._id===id;return removed?doc:null;});
  t.mock.method(Highlight,'findByIdAndDelete',async()=>doc);
  t.mock.method(UploadAsset,'findOne',q=>{assert.ok(removed);keys.push(q.storageKey);return query(null);});
  const res={status(code){this.code=code;return this;},json(){}};
  await deleteHighlight({user:{_id:owner},params:{id}},res);
  assert.equal(res.code,200);assert.deepEqual(keys.sort(),['ik:1:cover','r2:2:file']);
});
test('a stale album deletion releases nothing; an existing post keeps shared media', async t=>{
  const {deleteHighlight}=await import('@imagelyfe/social');
  const owner='1'.repeat(24),id='2'.repeat(24),doc={owner,__v:2,items:[{storageKey:'shared'}]};
  t.mock.method(Highlight,'findById',async()=>doc);
  t.mock.method(Highlight,'findByIdAndDelete',async()=>doc);
  let current=false;
  t.mock.method(Highlight,'findOneAndDelete',async()=>current?doc:null);
  t.mock.method(UploadAsset,'findOne',()=>query({state:'attached',storageKey:'shared'}));
  t.mock.method(Post,'exists',async()=>true);
  t.mock.method(UploadAsset,'updateOne',async()=>({modifiedCount:0}));
  const req={user:{_id:owner},params:{id}},res={status(n){this.code=n;return this;},json(){}};
  await deleteHighlight(req,res);
  assert.equal(res.code,409);assert.equal(UploadAsset.findOne.mock.callCount(),0);
  current=true;await deleteHighlight(req,res);
  assert.equal(res.code,200);assert.equal(Post.exists.mock.callCount(),1);assert.equal(UploadAsset.updateOne.mock.callCount(),0);
});
test('a Highlight cannot publish an unowned URL as an existing post', async t=>{
  t.mock.method(Highlight,'findOne',()=>null);
  t.mock.method(Post,'find',()=>query([]));
  t.mock.method(Highlight,'create',async()=>({}));
  const res={status(n){this.code=n;return this;},json(){}};
  await createHighlight({user:{id:'000000000000000000000001',_id:'000000000000000000000001'},body:{assets:[],clientRequestId:request,items:[{media:'https://example.invalid/photo.jpg'}]}},res);
  assert.equal(res.code,403);assert.equal(Highlight.create.mock.callCount(),0);
});
test('verified video and poster stay ordered and scoped to owner, purpose and request', async t=>{
  t.mock.method(UploadAsset,'findOne',filter=>query(filter.owner==='one'&&filter.purpose==='post'&&filter.request===request ? {type:filter._id==='video'?'video':'image',url:filter._id,storageKey:'s:'+filter._id}:null));
  const body={assets:[{assetId:'video',posterAssetId:'poster'},{assetId:'photo'}],clientRequestId:request};
  const [video,image]=await resolveAssets('one','post',body);
  assert.equal(video.posterStorageKey,'s:poster');assert.equal(image.secure_url,'photo');
  await assert.rejects(resolveAssets('other','post',body),{uploadStatus:403});
});
test('private reads check recipient visibility or current group membership before signing',async t=>{
  let purpose='message';
  t.mock.method(UploadAsset,'findOne',()=>query({purpose,storageKey:'s'}));
  t.mock.method(Message,'findOne',q=>{assert.equal(q.deletedFor.$ne,'viewer');assert.equal(q.isRecalled.$ne,true);assert.equal(q.$or[1].receiverId,'viewer');return query(null);});
  t.mock.method(GroupMessage,'findOne',()=>query({conversationId:'g'}));
  t.mock.method(GroupConversation,'exists',async q=>{assert.equal(q.members,'viewer');return null;});
  await assert.rejects(readPrivate('viewer','file'),{uploadStatus:403});purpose='group';
  await assert.rejects(readPrivate('viewer','file'),{uploadStatus:403});
});
