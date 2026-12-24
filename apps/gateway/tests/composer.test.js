import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';
import Message from '../models/messenger.model.js';
import { handleMessages } from '../server/message.service.js';
import { validateComposer, COMPOSER_MEDIA_LIMIT, COMPOSER_TRANSPORT_LIMIT } from '../server/composer.service.js';
import { sendGroupMessage } from '../controllers/group.controller.js';
import Group from '../models/groupConversation.model.js';
import GroupMessage from '../models/groupMessage.model.js';
import fs from 'node:fs/promises';

for (const n of [1,2,3]) { const sfx=n===1?'':`_${n}`;
  process.env[`IMAGEKIT_URL_ENDPOINT${sfx}`]=`https://ik.imagekit.io/imagelyfe${n===1?'':n}`;
  process.env[`IMAGEKIT_PRIVATE_KEY${sfx}`]=`pk${n}`;
  process.env[`R2_ACCESS_KEY_ID${sfx}`]=`ak${n}`; process.env[`R2_SECRET_ACCESS_KEY${sfx}`]=`sk${n}`;
  process.env[`R2_ENDPOINT${sfx}`]=`https://acct${n}.r2.cloudflarestorage.com`; process.env[`R2_BUCKET${sfx}`]=`imagelyfe-media`;
  process.env[`R2_PUBLIC_URL${sfx}`]=`https://r2-${n}.imagelyfe.example`;
}
let uploadFail=false, uploads=0;
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,init={})=>{
  const u=String(url);
  if(u.includes('r2.cloudflarestorage.com')||u.includes('upload.imagekit.io')){
    uploads++;
    if(uploadFail) throw new Error('synthetic upload failure');
    if(u.includes('upload.imagekit.io')) return new Response(JSON.stringify({url:'https://ik.imagekit.io/imagelyfe/synthetic.jpg',fileId:'synthetic-file'}),{status:200});
    return new Response('',{status:200});
  }
  return realFetch(url,init);
};
const id = n => n.toString(16).padStart(24, '0');
const query = value => ({ select(){return this;}, populate(){return this;}, then(resolve,reject){return Promise.resolve(value).then(resolve,reject);} });
const base = { receiverId: id(2), message: 'hello', tempId: 'synthetic' };
const dataURL = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;

test('composer validates IDs, bounds, MIME/magic and recorder audio', () => {
  for (const patch of [{receiverId:'bad'}, {replyTo:'bad'}, {tempId:''}, {message:'x'.repeat(10001)}, {message:''}, {media:'https://invalid',mediaType:'image'}, {media:dataURL('image/png','not png'),mediaType:'image'}, {mediaType:'audio'}]) assert.throws(() => validateComposer({...base,...patch}));
  const media = dataURL('audio/webm;codecs=opus', [26,69,223,163,0]);
  assert.equal(validateComposer({...base,media,mediaType:'audio'}).buffer.length,5);
  assert.throws(() => validateComposer({...base,media,mediaType:'video'}));
  const bytes = Buffer.alloc(COMPOSER_MEDIA_LIMIT); bytes.set([26,69,223,163]);
  assert.equal(validateComposer({...base,media:dataURL('video/webm',bytes),mediaType:'video'}).buffer.length,COMPOSER_MEDIA_LIMIT);
  assert.ok(Buffer.byteLength(JSON.stringify({...base,media:dataURL('video/webm',bytes)})) < COMPOSER_TRANSPORT_LIMIT);
  assert.throws(() => validateComposer({...base,media:dataURL('video/webm',Buffer.alloc(COMPOSER_MEDIA_LIMIT+1)),mediaType:'video'}));
});

test('authenticated composer acknowledges once, rejects foreign replies and deduplicates in-flight and saved sends', async () => {
  process.env.JWT_SECRET = 'synthetic-only';
  const me = {_id:id(1),username:'synthetic'};
  User.findById = key => query({...me,_id:key});
  let writes=0, failCreate=false; uploads=0; uploadFail=false;
  Message.findOne = () => query(null);
  Message.create = async data => { writes++; if(failCreate) throw new Error('synthetic DB failure'); await Promise.resolve(); return {...data,_id:id(10),createdAt:new Date()}; };
  const handlers={}, events=[];
  let failRecent=false;
  const socket={handshake:{auth:{token:jwt.sign({id:id(1)},process.env.JWT_SECRET)}},data:{},on:(name,fn)=>{handlers[name]=fn;},to:()=>({emit:(name,payload)=>events.push({name,payload})}),emit:(name,payload)=>{if(failRecent&&name==='updateRecentChat')throw new Error('synthetic emit failure');events.push({name,payload});}};
  handleMessages(socket,{},new Map());
  async function send(payload) {let calls=0,result;await handlers['composer:send'](payload,value=>{calls++;result=value;});assert.equal(calls,1);return result;}
  assert.equal((await send({...base,replyTo:id(99)})).ok,false); assert.equal(writes,0);
  socket.handshake.auth.token='invalid';assert.equal((await send(base)).ok,false);assert.equal(writes,0);
  socket.handshake.auth.token=jwt.sign({id:id(1)},process.env.JWT_SECRET);
  const results=await Promise.all([send({...base,senderId:id(99)}),send(base)]);
  assert.ok(results.every(result=>result.ok));assert.equal(writes,1);assert.equal(results[0].message.senderId,id(1));
  assert.equal((await send(base)).message._id,id(10));assert.equal(writes,1);
  assert.equal(events.filter(event=>event.name==='receiveMessage').length,2);
  failRecent=true;
  const originalError=console.error;console.error=()=>{};
  try {assert.equal((await send({...base,tempId:'post-save'})).ok,true);} finally {console.error=originalError;}
  assert.equal(writes,2);
  failRecent=false;failCreate=true;
  assert.equal((await send({...base,tempId:'failure'})).ok,false);
  failCreate=false;assert.equal((await send({...base,tempId:'failure'})).ok,true);
  const audio=await send({...base,tempId:'audio',mediaType:'audio',media:dataURL('audio/webm',[26,69,223,163,0])});
  assert.equal(audio.ok,true);assert.equal(audio.message.mediaType,'audio');assert.equal(uploads,1);
  let replyFilter;
  Message.findOne = filter => {replyFilter=filter;return query({_id:id(12),senderId:{_id:id(2)},receiverId:{_id:id(1)},message:'reply'});};
  assert.equal((await send({...base,tempId:'reply',replyTo:id(12)})).ok,true);
  assert.deepEqual(replyFilter.$or,[{senderId:id(1),receiverId:id(2)},{senderId:id(2),receiverId:id(1)}]);
  const beforeUploadFailure=writes;
  uploadFail=true;
  assert.equal((await send({...base,tempId:'upload-failure',mediaType:'audio',media:dataURL('audio/ogg','OggSsynthetic')})).ok,false);
  assert.equal(writes,beforeUploadFailure);
  assert.deepEqual(await fs.readdir('temp/composer'),[]);
});

test('group accepts audio through existing uploader and rejects over 10MB', async () => {
  const me={_id:id(1),username:'synthetic'}, group={_id:id(3),members:[me]};
  Group.findById=()=>query(group);Group.updateOne=async()=>({modifiedCount:1});
  let saved;
  GroupMessage.create=async data=>{saved=data;return {...data,_id:id(4),createdAt:new Date()};};
  GroupMessage.findById=()=>query({...saved,_id:id(4),sender:me,readBy:[id(1)],createdAt:new Date()});
  uploadFail=false; uploads=0;
  await fs.mkdir('temp/composer',{recursive:true});
  const path='temp/composer/group-audio-test';await fs.writeFile(path,'synthetic');
  const req={user:me,params:{groupId:id(3)},body:{text:''},file:{path,mimetype:'audio/webm',size:9}};
  const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await sendGroupMessage(req,res);assert.equal(res.code,201);assert.equal(saved.mediaType,'audio');
  await assert.rejects(fs.stat(path),{code:'ENOENT'});
  req.file.size=COMPOSER_MEDIA_LIMIT+1;await sendGroupMessage(req,res);assert.equal(res.code,400);
});
