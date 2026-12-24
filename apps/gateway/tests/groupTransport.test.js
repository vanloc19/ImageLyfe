import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import Group from '../models/groupConversation.model.js';
import Message from '../models/groupMessage.model.js';
import User from '../models/user.model.js';
import groupRoutes from '../routes/group.routes.js';
import { installGroupAuth, protectGroupSocket, emitGroupUsers } from '../server/groupAuth.js';
import { handleGroupCalls, createGroupCall, getActiveGroupCall } from '../server/groupCall.service.js';

const require = createRequire(import.meta.url);
const clientPath = process.env.SOCKET_IO_CLIENT_PATH || '../../../apps/web/node_modules/socket.io-client';
const { io: client } = require(clientPath);
const id=n=>n.toString(16).padStart(24,'0');
const users=Array.from({length:4},(_,n)=>({_id:id(n+1),username:`synthetic-${n}`}));
const group={_id:id(1000),name:'Transport',creator:id(1),members:users.slice(0,3),updatedAt:new Date()};
const query=value=>({select(){return this;},populate(){return this;},sort(){return this;},then(resolve,reject){return Promise.resolve(value).then(resolve,reject);}});
const nextEvent=(socket,event)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(`Missing ${event}`)),1500);socket.once(event,payload=>{clearTimeout(timer);resolve(payload);});});

test('real HTTP and Socket.IO preserve private JWT rooms, membership and signaling ownership',async()=>{
 process.env.JWT_SECRET='synthetic-transport-only';
 User.findById=userId=>query(users.find(user=>user._id===userId));
 User.find=filter=>query(users.filter(user=>filter._id.$in.includes(user._id)));
 Group.findById=()=>query(group);
 Message.countDocuments=async()=>0;Message.findOne=()=>query(null);
 const history=[];
 Message.create=async data=>{const row={...data,_id:id(2000+history.length),createdAt:new Date()};history.push(row);return row;};
 Group.updateOne=async()=>({modifiedCount:1});
 const app=express();app.use(cookieParser());app.use(express.json());app.use('/api/messenger/groups',groupRoutes);
 const server=createServer(app);const io=new Server(server);installGroupAuth(io);
 io.on('connection',socket=>{
   protectGroupSocket(socket);handleGroupCalls(socket,io);
   socket.on('error',()=>{});
   socket.on('joinUserRoom',room=>socket.join(room));
   socket.on('userOnline',room=>socket.join(room));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${server.address().port}`;
 const token=user=>jwt.sign({id:user._id},process.env.JWT_SECRET,{expiresIn:60});
 const clients=[];
 try {
   for (const user of [users[0],users[1],users[3],null]) { const socket=client(url,{transports:['websocket'],auth:user?{token:token(user)}:{},forceNew:true});clients.push(socket);await nextEvent(socket,'connect'); }
   const [a,b,outsider,anonymous]=clients;
   const call=createGroupCall({group,user:users[0],type:'video',inviteeIds:[id(2)]});
   for(const socket of [outsider,anonymous]) { const result=await socket.timeout(1500).emitWithAck('group:call-join',{callId:call.callId});assert.equal(result.ok,false); }
   const incoming=nextEvent(a,'synthetic:private');let leaks=0;outsider.on('synthetic:private',()=>leaks++);anonymous.on('synthetic:private',()=>leaks++);
   outsider.emit('joinUserRoom',`group:user:${id(1)}`);anonymous.emit('userOnline',`group:user:${id(1)}`);
   // Acknowledged writes establish packet ordering without arbitrary sleep-based checks.
   await outsider.timeout(1500).emitWithAck('group:call-join',{callId:call.callId});
   await anonymous.timeout(1500).emitWithAck('group:call-join',{callId:call.callId});
   assert.equal([...io.sockets.adapter.rooms.get(`group:user:${id(1)}`)].length,1);
   emitGroupUsers([id(1)],'synthetic:private',{verified:true});assert.equal((await incoming).verified,true);assert.equal(leaks,0);
   for(const socket of [a,b]) assert.equal((await socket.timeout(1500).emitWithAck('group:call-join',{callId:call.callId})).ok,true);
   let signalLeaks=0;outsider.on('group:call-signal',()=>signalLeaks++);
   outsider.emit('joinUserRoom',b.id);
   await outsider.timeout(1500).emitWithAck('group:call-join',{callId:call.callId});
   const signal=nextEvent(b,'group:call-signal');
   assert.equal((await a.timeout(1500).emitWithAck('group:call-signal',{callId:call.callId,to:id(2),from:id(4),description:{type:'offer',sdp:'synthetic-sdp'}})).ok,true);
   assert.equal((await signal).from,id(1));assert.equal(signalLeaks,0);
   assert.equal((await a.timeout(1500).emitWithAck('group:call-signal',{callId:call.callId,to:id(4),candidate:{candidate:'synthetic'}})).ok,false);
   let response=await fetch(`${url}/api/messenger/groups/${group._id}`,{headers:{Authorization:`Bearer ${token(users[0])}`}});assert.equal(response.status,200);assert.equal((await response.json()).group._id,group._id);
   response=await fetch(`${url}/api/messenger/groups/${group._id}`,{headers:{Authorization:`Bearer ${token(users[3])}`}});assert.equal(response.status,403);
   response=await fetch(`${url}/api/messenger/groups/${group._id}`);assert.equal(response.status,401);
   response=await fetch(`${url}/api/messenger/groups/${group._id}/messages`,{method:'POST',headers:{Authorization:`Bearer ${token(users[0])}`,'Content-Type':'application/json'},body:JSON.stringify({text:' '.repeat(3)})});assert.equal(response.status,400);
   response=await fetch(`${url}/api/messenger/groups/${group._id}/messages?limit=51`,{headers:{Authorization:`Bearer ${token(users[0])}`}});assert.equal(response.status,400);
   assert.equal((await b.timeout(1500).emitWithAck('group:call-leave',{callId:call.callId})).ok,true);
   assert.equal((await a.timeout(1500).emitWithAck('group:call-leave',{callId:call.callId})).ok,true);assert.equal(getActiveGroupCall(group._id),null);
 } finally { clients.forEach(socket=>socket.disconnect());await new Promise(resolve=>io.close(resolve)); }
});
