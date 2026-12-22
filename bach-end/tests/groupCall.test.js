import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroupCall, inviteToGroupCall, joinGroupCall, leaveGroupCall, declineGroupCall, signalGroupCall, updateGroupCall, expireGroupCalls, getActiveGroupCall, handleGroupCalls, beginPromotion } from '../server/groupCall.service.js';
import Group from '../models/groupConversation.model.js';
import User from '../models/user.model.js';
import Message from '../models/messenger.model.js';
import GroupMessage from '../models/groupMessage.model.js';
// Call history is exercised without opening a MongoDB connection.
Message.create = GroupMessage.create = async data => ({ ...data, _id: 'synthetic-history', createdAt: new Date() });
Group.updateOne = async () => ({});
import { requireDirectSession, handleCall } from '../server/call.service.js';
import { setGroupIO } from '../server/groupAuth.js';
const id=n=>n.toString(16).padStart(24,'0');
const users=Array.from({length:9},(_,n)=>({_id:id(n+1),username:`synthetic-${n}`}));
let groupNumber=100;
const group=()=>({_id:id(groupNumber++),name:'Synthetic',members:users});
const socket=n=>({id:`socket-${n}`,data:{groupUser:users[n-1]}});

test('unlimited joined/reserved slots, atomic invitations and one user call',()=>{
 const g=group();const call=createGroupCall({group:g,user:users[0],type:'video',inviteeIds:users.slice(1,6).map(u=>u._id)});
 assert.equal(call.participants.length,0);
 assert.throws(()=>createGroupCall({group:g,user:users[6],type:'audio',inviteeIds:[]}),{status:409});
 assert.throws(()=>createGroupCall({group:group(),user:users[1],type:'audio',inviteeIds:[]}),{status:409});
 // Inviting beyond 6 participants succeeds with no upper cap.
 inviteToGroupCall({callId:call.callId,group:g,user:users[0],memberIds:[users[6]._id,users[7]._id,users[8]._id]});
 joinGroupCall(call.callId,socket(1));
 assert.equal(joinGroupCall(call.callId,socket(1)).participants.length,1);
 assert.throws(()=>joinGroupCall(call.callId,{...socket(1),id:'another-tab'}),{status:409});
 for(let n=2;n<=9;n++) joinGroupCall(call.callId,socket(n));
 assert.equal(getActiveGroupCall(g._id).participants.length,9);
 for(let n=9;n>=2;n--) leaveGroupCall(call.callId,socket(n));
 expireGroupCalls(Date.now()+61000);assert.equal(getActiveGroupCall(g._id).participants.length,1);
 leaveGroupCall(call.callId,socket(1));assert.equal(getActiveGroupCall(g._id),null);
});

test('signals derive actor, bind owner sockets and validate target/payload',()=>{
 const g=group();const call=createGroupCall({group:g,user:users[0],type:'audio',inviteeIds:[users[1]._id]});
 joinGroupCall(call.callId,socket(1));
 assert.throws(()=>signalGroupCall(call.callId,socket(1),{to:users[1]._id,description:{type:'offer',sdp:'s'}}),{status:403});
 joinGroupCall(call.callId,socket(2));
 const signal=signalGroupCall(call.callId,socket(1),{to:users[1]._id,from:users[8]._id,description:{type:'offer',sdp:'s'}});
 assert.equal(signal.from,users[0]._id);assert.equal(signal.targetSocketId,'socket-2');
 assert.throws(()=>signalGroupCall(call.callId,{...socket(1),id:'forged'}, {to:users[1]._id,candidate:{candidate:'s'}}),{status:403});
 assert.throws(()=>signalGroupCall(call.callId,socket(1),{to:users[1]._id,description:{type:'offer',sdp:'x'.repeat(65536)}}),{status:400});
 assert.throws(()=>updateGroupCall(call.callId,socket(1),{micMuted:'false',videoOff:false}),{status:400});
 assert.equal(updateGroupCall(call.callId,socket(1),{micMuted:true,videoOff:true}).participants[0].micMuted,true);
 leaveGroupCall(call.callId,socket(2));leaveGroupCall(call.callId,socket(1));
});

test('initial expiry, expired reservation and promotion timeout preserve direct pair',()=>{
 const g=group();const call=createGroupCall({group:g,user:users[0],type:'audio',inviteeIds:[users[1]._id],pending:true});
 beginPromotion(call.callId,{callId:'verified-direct',users:[users[0]._id,users[1]._id],type:'audio'},users[0]);
 joinGroupCall(call.callId,socket(1));
 expireGroupCalls(Date.now()+61000);
 assert.equal(getActiveGroupCall(g._id),null);
 assert.throws(()=>joinGroupCall(call.callId,socket(2)),{status:404});
 const idle=group();createGroupCall({group:idle,user:users[0],type:'audio',inviteeIds:[]});expireGroupCalls(Date.now()+61000);assert.equal(getActiveGroupCall(idle._id),null);
});

test('actual socket handlers reauthorize membership and release disconnect owner',async()=>{
 const g=group();const call=createGroupCall({group:g,user:users[0],type:'audio',inviteeIds:[]});
 Group.findById=()=>({populate:async()=>g});User.findById=()=>({select:async()=>users[0]});
 const handlers={};const s={...socket(1),handshake:{auth:{}},on:(e,fn)=>handlers[e]=fn};
 handleGroupCalls(s,{to:()=>({emit(){}})});
 let ack;await handlers['group:call-join']({callId:call.callId},r=>{ack=r;});assert.equal(ack.ok,false);
 // A verified token is required on every write, not just at handshake.
 const jwt=await import('jsonwebtoken');process.env.JWT_SECRET='synthetic';s.handshake.auth.token=jwt.default.sign({id:users[0]._id},process.env.JWT_SECRET);
 await handlers['group:call-join']({callId:call.callId},r=>{ack=r;});assert.equal(ack.ok,true);
 await handlers.disconnect();assert.equal(getActiveGroupCall(g._id),null);
});

test('promotion completes only after both original authenticated peers join',()=>{
 const g=group();const call=createGroupCall({group:g,user:users[0],type:'video',inviteeIds:[users[1]._id,users[2]._id],pending:true});
 beginPromotion(call.callId,{callId:'verified-direct-two',users:[users[0]._id,users[1]._id],type:'video'},users[0]);
 assert.throws(()=>joinGroupCall(call.callId,socket(3)),{status:409});
 joinGroupCall(call.callId,socket(1));
 assert.throws(()=>joinGroupCall(call.callId,socket(3)),{status:409});
 joinGroupCall(call.callId,socket(2));assert.equal(joinGroupCall(call.callId,socket(3)).participants.length,3);
 for(const n of [3,2,1]) leaveGroupCall(call.callId,socket(n));
});

test('disconnect allows explicit rejoin without reserving capacity; last joined user cancels ringing invitations', async () => {
 const g=group();const call=createGroupCall({group:g,user:users[0],type:'video',inviteeIds:[users[1]._id,users[2]._id]});
 const handlers={};const a={...socket(1),on:(event,fn)=>handlers[event]=fn};
 handleGroupCalls(a,{});joinGroupCall(call.callId,a);joinGroupCall(call.callId,socket(2));
 handlers.disconnect();
 assert.equal(joinGroupCall(call.callId,{...socket(1),id:'reconnected'}).participants.length,2);
 leaveGroupCall(call.callId,{...socket(1),id:'reconnected'});
 leaveGroupCall(call.callId,socket(2));
 assert.equal(getActiveGroupCall(g._id),null,'Last participant ends even with an unanswered invitation');
});

test('direct session identity cannot be forged and only verified pair can promote',async()=>{
 const handlers={}; const emissions=[];
 User.findById=()=>({select:async()=>users[0]});
 const jwt=await import('jsonwebtoken');process.env.JWT_SECRET='synthetic';
 const s={...socket(1),handshake:{auth:{token:jwt.default.sign({id:users[0]._id},process.env.JWT_SECRET)}},on:(e,fn)=>handlers[e]=fn};
 const io={to:room=>({emit:(event,payload)=>emissions.push({room,event,payload})})};
 setGroupIO(io);handleCall(s,io,new Map());
 await handlers.callUser({callerId:users[8]._id,calleeId:users[1]._id,callType:'audio'});
 const created=emissions.find(e=>e.event==='direct:created');assert.ok(created);
 assert.throws(()=>requireDirectSession(created.payload.directCallId,users[0]._id),{status:409});
 const remote={};const r={...socket(2),handshake:{auth:{token:jwt.default.sign({id:users[1]._id},process.env.JWT_SECRET)}},on:(e,fn)=>remote[e]=fn};
 User.findById=id=>({select:async()=>users.find(u=>u._id===id)});handleCall(r,io,new Map());
 await remote.acceptCall({callerId:users[0]._id,calleeId:users[1]._id,directCallId:created.payload.directCallId});
 assert.deepEqual(requireDirectSession(created.payload.directCallId,users[0]._id).users,[users[0]._id,users[1]._id]);
 assert.throws(()=>requireDirectSession(created.payload.directCallId,users[8]._id),{status:403});
 let result; await remote['direct:session']({peerId:users[0]._id},r=>{result=r;});assert.equal(result.directCallId,created.payload.directCallId);
 await remote.endCall({callerId:users[1]._id,calleeId:users[0]._id,endedBy:users[1]._id});assert.throws(()=>requireDirectSession(created.payload.directCallId,users[0]._id),{status:404});
 await handlers.callUser({calleeId:users[1]._id,callType:'audio'});
 const second=emissions.filter(e=>e.event==='direct:created').at(-1).payload.directCallId;
 await remote.acceptCall({callerId:users[0]._id,directCallId:second});
 await remote['direct:session']({peerId:users[0]._id},()=>{});
 await remote['direct:join']({directCallId:second,peerId:users[0]._id},()=>{});
 await remote.disconnect();assert.throws(()=>requireDirectSession(second,users[0]._id),{status:404});
});
