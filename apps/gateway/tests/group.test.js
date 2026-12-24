import test from 'node:test';
import assert from 'node:assert/strict';
import Group from '../models/groupConversation.model.js';
import Message from '../models/groupMessage.model.js';
import User from '../models/user.model.js';
import { createGroup, getGroup, addGroupMembers, sendGroupMessage, getGroupMessages, markGroupRead } from '../controllers/group.controller.js';
import { authenticateGroupSocket, rejectReservedRoom, setGroupIO } from '../server/groupAuth.js';
import * as groupController from '../controllers/group.controller.js';
import jwt from 'jsonwebtoken';

const id = n => n.toString(16).padStart(24, '0');
const me = {_id:id(1),username:'one'};
const group = {_id:id(10),name:'Synthetic',creator:id(1),members:[me,{_id:id(2),username:'two'}],updatedAt:new Date()};
const query = value => ({select(){return this;},populate(){return this;},sort(){return this;},limit(){return this;},lean(){return Promise.resolve(value);},then(resolve,reject){return Promise.resolve(value).then(resolve,reject);}});
const req = (body={},params={groupId:id(10)}) => ({user:me,body,params,query:{}});
async function invoke(handler, request) { const res={code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}}; await handler(request,res);return res; }

test('group API validates identity, deduplicates members, and enforces membership', async () => {
 User.find=()=>query([me,{_id:id(2)}]);
 Group.create=async data=>({...group,...data});
 Group.findById=()=>query(group);
 Message.countDocuments=async()=>0; Message.findOne=()=>query(null);
 let result=await invoke(createGroup,req({name:'Synthetic',memberIds:[id(1),id(2),id(2)]}));
 assert.equal(result.code,201); assert.equal(result.body.group.members.length,2);
 const outsider={...req(),user:{_id:id(3)}};
 for(const handler of [getGroup,addGroupMembers,sendGroupMessage,getGroupMessages,markGroupRead]) assert.equal((await invoke(handler,outsider)).code,403);
 assert.equal((await invoke(getGroup,req({}, {groupId:'bad'}))).code,400);
 const largeIds=Array.from({length:120},(_,n)=>id(n+2));
 User.find=()=>query([me,...largeIds.map(_id=>({_id,username:`u-${_id}`}))]);
 const largeGroup=await invoke(createGroup,req({name:'Large',memberIds:largeIds}));
 assert.equal(largeGroup.code,201); assert.equal(largeGroup.body.group.members.length,121);
});

test('message rejects empty/oversized text, foreign reply and invalid media with cleanup', async () => {
 Group.findById=()=>query(group); Message.findOne=()=>query(null);
 for(const body of [{text:''},{text:'x'.repeat(10001)},{text:'ok',replyTo:id(99)}]) assert.equal((await invoke(sendGroupMessage,req(body))).code,400);
 const fs=await import('node:fs/promises');
 const path=new URL('../temp/group-test-upload',import.meta.url); await fs.mkdir(new URL('../temp/',import.meta.url),{recursive:true});await fs.writeFile(path,'synthetic');
 const request=req({text:'ok'});request.file={path,mimetype:'audio/mpeg',size:10*1024*1024+1};
 assert.equal((await invoke(sendGroupMessage,request)).code,400);await assert.rejects(fs.stat(path),{code:'ENOENT'});
});

test('atomic member invitation uses database set-union without member count ceiling', async () => {
 Group.findById=()=>query(group);User.find=()=>query([{_id:id(3)}]);
 let filter, updatePipeline;
 Group.findOneAndUpdate=(f,u)=>{filter=f;updatePipeline=u;return query({...group,members:[...group.members,{_id:id(3),username:'three'}]});};
 const res=await invoke(addGroupMembers,req({memberIds:[id(3)]}));
 assert.equal(res.code,200);
 assert.equal(filter.$expr,undefined);
 assert.equal(filter.members,id(1));
 assert.ok(Array.isArray(updatePipeline) && updatePipeline[0].$set.members.$setUnion);
 Group.findOneAndUpdate=()=>query(null);
 assert.equal((await invoke(addGroupMembers,req({memberIds:[id(3)]}))).code,403);
});

test('stable cursor orders duplicate timestamps and read marker remains group-scoped', async () => {
 Group.findById=()=>query(group);
 const stamp=new Date();const cursor={_id:id(20),createdAt:stamp,conversationId:id(10)};
 Message.findOne=()=>query(cursor);
 let filter;Message.find=f=>{filter=f;return query([{...cursor,_id:id(19),sender:me,text:'older',readBy:[]}]);};
 const request=req();request.query={before:id(20),limit:'1'};
 const result=await invoke(getGroupMessages,request);assert.equal(result.code,200);assert.equal(filter.$or[1]._id.$lt,id(20));assert.equal(result.body.messages[0]._id,id(19));
 Message.updateMany=async f=>{filter=f;return {modifiedCount:1};};
 assert.equal((await invoke(markGroupRead,req({throughMessageId:id(20)}))).code,200);assert.equal(filter.conversationId,id(10));assert.ok(filter.$or);
});

test('member-only rename validates name and publishes updated group', async () => {
 assert.equal(typeof groupController.renameGroup,'function');
 Group.findById=()=>query(group);
 let writes=0, filter, update;
 Group.findOneAndUpdate=(f,u)=>{writes++;filter=f;update=u;return query({...group,name:u.$set.name});};
 Message.findOne=()=>query(null);Message.countDocuments=async()=>0;
 const events=[];setGroupIO({to:()=>({emit:(event,payload)=>events.push({event,payload})})});
 try {
  assert.equal((await invoke(groupController.renameGroup,{...req({name:'Other'}),user:{_id:id(3)}})).code,403);
  assert.equal((await invoke(groupController.renameGroup,{...req({name:'Other'}),user:{_id:id(2)}})).code,403);
  for(const name of [undefined,'   ','x'.repeat(101),7]) assert.equal((await invoke(groupController.renameGroup,req({name}))).code,400);
  assert.equal(writes,0);
  const result=await invoke(groupController.renameGroup,req({name:'  Renamed  '}));
  assert.equal(result.code,200);assert.equal(result.body.group.name,'Renamed');
  assert.equal(filter._id,id(10));assert.equal(filter.members,id(1));assert.deepEqual(update,{$set:{name:'Renamed'}});
  assert.equal(events.length,2);assert.ok(events.every(({event,payload})=>event==='group:updated'&&payload.group.name==='Renamed'));
 } finally {setGroupIO(null);}
});

test('only group creator can remove members and leaving updates group cleanly', async () => {
 Group.findById=()=>query(group);
 Message.findOne=()=>query(null);Message.countDocuments=async()=>0;
 const events=[];setGroupIO({to:()=>({emit:(event,payload)=>events.push({event,payload})})});
 try {
  assert.equal((await invoke(groupController.removeGroupMember,{...req({},{groupId:id(10),memberId:id(1)}),user:{_id:id(2)}})).code,403);
  assert.equal((await invoke(groupController.removeGroupMember,{...req({},{groupId:id(10),memberId:id(1)}),user:me})).code,400);
  Group.findOneAndUpdate=()=>query({...group,members:[me]});
  const removed=await invoke(groupController.removeGroupMember,{...req({},{groupId:id(10),memberId:id(2)}),user:me});
  assert.equal(removed.code,200);
  assert.ok(events.some(e=>e.event==='group:removed'));
  const left=await invoke(groupController.leaveGroup,{...req({},{groupId:id(10)}),user:{_id:id(2)}});
  assert.equal(left.code,200);
  assert.ok(events.some(e=>e.event==='group:left'));
 } finally {setGroupIO(null);}
});

test('send emits message without per-member group refresh queries', async () => {
 Group.findById=()=>query(group);
 const message={_id:id(30),conversationId:id(10),sender:me,text:'Hello',readBy:[id(1)],createdAt:new Date()};
 Message.create=async()=>message;Message.findById=()=>query(message);Group.updateOne=async()=>({modifiedCount:1});
 let refreshQueries=0;Message.findOne=()=>{refreshQueries++;return query(null);};Message.countDocuments=async()=>{refreshQueries++;return 0;};
 const events=[];setGroupIO({to:()=>({emit:(event,payload)=>events.push({event,payload})})});
 try {
  const result=await invoke(sendGroupMessage,req({text:'Hello'}));assert.equal(result.code,201);
  assert.equal(refreshQueries,0);assert.deepEqual(events.map(item=>item.event),['group:message']);assert.equal(events[0].payload.message.text,'Hello');
 } finally {setGroupIO(null);}
});

test('read broadcasts only when the database changes a read marker', async () => {
 Group.findById=()=>query(group);Message.findOne=()=>query({_id:id(30),conversationId:id(10),createdAt:new Date()});
 const events=[];setGroupIO({to:()=>({emit:event=>events.push(event)})});
 try {
  for(const modifiedCount of [0,1]) {
   Message.updateMany=async()=>({modifiedCount});
   assert.equal((await invoke(markGroupRead,req({throughMessageId:id(30)}))).code,200);
   assert.equal(events.length,modifiedCount);
  }
  assert.deepEqual(events,['group:read']);
 } finally {setGroupIO(null);}
});

test('reserved rooms and expired authentication are denied',async()=>{
 assert.equal(rejectReservedRoom(['joinUserRoom','group:user:'+id(1)]),true);
 assert.equal(rejectReservedRoom(['userOnline','group:user:'+id(1)]),true);
 assert.equal(rejectReservedRoom(['joinUserRoom',id(1)]),false);
 process.env.JWT_SECRET='synthetic-test-only';
 const socket={handshake:{auth:{token:jwt.sign({id:id(1)},process.env.JWT_SECRET,{expiresIn:-1})}},data:{}};
 await assert.rejects(authenticateGroupSocket(socket),error=>error.status===401);
});
