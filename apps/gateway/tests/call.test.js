import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';
import Message from '../models/messenger.model.js';
import GroupMessage from '../models/groupMessage.model.js';
import Group from '../models/groupConversation.model.js';
import { handleCall, requireDirectSession } from '../server/call.service.js';
import * as direct from '../server/call.service.js';
import { createGroupCall, joinGroupCall, leaveGroupCall, declineGroupCall, expireGroupCalls, beginPromotion, getActiveGroupCall } from '../server/groupCall.service.js';
import { setGroupIO } from '../server/groupAuth.js';

const id = n => n.toString(16).padStart(24, '0');
const users = [1, 2, 3].map(n => ({ _id: id(n), username: `synthetic-${n}`, profilePicture: '' }));
const events = [], directRows = [], groupRows = [];
const original = { user: User.findById, directCreate: Message.create, groupCreate: GroupMessage.create, update: Group.updateOne };
User.findById = key => ({ select: async () => users.find(user => user._id === String(key)) });
let failures = 0;
const insert = rows => async data => {
  if (failures > 0) { failures--; throw new Error('Synthetic transient persistence failure'); }
  if (rows.some(row => row.call.id === data.call.id)) throw Object.assign(new Error('Duplicate call'), { code: 11000 });
  const row = { ...data, _id: id(100 + directRows.length + groupRows.length), createdAt: new Date() };
  rows.push(row); return row;
};
Message.create = insert(directRows); GroupMessage.create = insert(groupRows);
Group.updateOne = async () => ({});
const io = {
  to: rooms => ({ emit: (event, payload) => events.push({ rooms, event, payload }) }),
  sockets: { sockets: new Map() },
};
setGroupIO(io); process.env.JWT_SECRET = 'synthetic-call-test-secret';
let counter = 0;
function socket(n, authenticated = true) {
  const handlers = {};
  const s = { id: `popup-${++counter}`, data: {}, handshake: { auth: authenticated ? { token: jwt.sign({ id: users[n]._id }, process.env.JWT_SECRET) } : {} }, on: (event, fn) => { handlers[event] = fn; } };
  s.emit = (event, payload) => events.push({ rooms: s.id, event, payload });
  io.sockets.sockets.set(s.id, s);
  handleCall(s, io, new Map());
  s.run = async (event, payload = {}) => { let reply; await handlers[event](payload, result => { reply = result; }); return reply; };
  return s;
}
async function start() {
  const caller = socket(0), callee = socket(1);
  const started = await caller.run('callUser', { callerId: users[2]._id, calleeId: users[1]._id, callType: 'audio', call: { status: 'completed' } });
  assert.equal(started?.ok, true); assert.ok(started.directCallId);
  return { caller, callee, directCallId: started.directCallId };
}
const peer = (call, n) => ({ directCallId: call.directCallId, peerId: users[n]._id });
after(() => { User.findById = original.user; Message.create = original.directCreate; GroupMessage.create = original.groupCreate; Group.updateOne = original.update; });

test('anonymous call controls and signaling never emit', async () => {
  const anonymous = socket(2, false), before = events.length;
  for (const event of ['callUser', 'acceptCall', 'rejectCall', 'endCall', 'answerCall', 'iceCandidate', 'webrtc-offer', 'webrtc-answer', 'webrtc-ice-candidate']) {
    const result = await anonymous.run(event, { callerId: users[0]._id, calleeId: users[1]._id, to: users[0]._id, from: users[1]._id, callType: 'audio', signal: {}, candidate: {} });
    assert.equal(result?.ok, false, event);
  }
  assert.equal(events.length, before);
});

test('authenticated callee alone accepts/declines and joined socket alone signals', async () => {
  const call = await start(), stranger = socket(2), otherTab = socket(0);
  assert.equal((await stranger.run('acceptCall', peer(call, 0))).ok, false);
  assert.equal((await call.caller.run('acceptCall', peer(call, 1))).ok, false);
  assert.equal((await call.caller.run('rejectCall', peer(call, 1))).ok, false);
  assert.equal((await call.caller.run('direct:join', peer(call, 1))).ready, false);
  assert.equal((await call.callee.run('acceptCall', peer(call, 0))).ok, true);
  assert.equal((await call.callee.run('direct:join', peer(call, 0))).ready, true);
  assert.equal((await otherTab.run('webrtc-offer', { ...peer(call, 1), to: users[1]._id, offer: { type: 'offer', sdp: 's' } })).ok, false);
  assert.equal((await call.caller.run('webrtc-offer', { ...peer(call, 1), to: users[2]._id, offer: { type: 'offer', sdp: 's' } })).ok, false);
  assert.equal((await call.caller.run('webrtc-offer', { ...peer(call, 1), to: users[1]._id, from: users[2]._id, offer: { type: 'offer', sdp: 's' } })).ok, true);
  const emitted = events.filter(event => event.event === 'webrtc-offer').at(-1);
  assert.equal(emitted.rooms, call.callee.id); assert.equal(emitted.payload.from, users[0]._id); assert.equal(emitted.payload.directCallId, call.directCallId);
  assert.equal((await call.callee.run('rejectCall', peer(call, 0))).ok, false, 'accepted call is no longer ringing');
  await call.caller.run('endCall', peer(call, 1));
});

test('both connected reports start duration; opener disconnect does not end popup; popup disconnect persists once', async () => {
  const realNow = Date.now; let now = realNow(); Date.now = () => now;
  try {
    const call = await start(); await call.callee.run('acceptCall', peer(call, 0));
    const popup = socket(0); await popup.run('direct:join', peer(call, 1)); await call.callee.run('direct:join', peer(call, 0));
    await call.caller.run('disconnect'); assert.ok(requireDirectSession(call.directCallId, users[0]._id));
    await popup.run('direct:connected', peer(call, 1)); now += 5000;
    await call.callee.run('direct:connected', peer(call, 0)); now += 3500;
    failures = 1; await popup.run('disconnect');
    await call.callee.run('endCall', peer(call, 0)); await popup.run('endCall', peer(call, 1));
    const rows = directRows.filter(row => row.call.id === call.directCallId); assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].call, { id: call.directCallId, type: 'audio', status: 'completed', durationSeconds: 3 });
    assert.equal(rows[0].senderId, users[0]._id, 'client callerId cannot forge history author');
    const notifications = events.filter(event => event.event === 'receiveMessage' && event.payload.call?.id === call.directCallId); assert.equal(notifications.length, 1);
    const recents = events.filter(event => event.event === 'updateRecentChat' && event.payload.lastMessage.call?.id === call.directCallId); assert.equal(recents.length, 2);
    assert.equal(recents[0].payload.user._id, users[1]._id); assert.equal(recents[1].payload.user._id, users[0]._id);
  } finally { Date.now = realNow; }
});

test('decline, cancellation and timeout record distinct outcomes without client-forged history', async () => {
  const declined = await start(); await declined.callee.run('rejectCall', peer(declined, 0)); await declined.callee.run('rejectCall', peer(declined, 0));
  assert.equal(directRows.find(row => row.call.id === declined.directCallId).call.status, 'declined');
  const cancelled = await start(); await cancelled.caller.run('endCall', peer(cancelled, 1));
  assert.equal(directRows.find(row => row.call.id === cancelled.directCallId).call.status, 'cancelled');
  const missed = await start(); assert.equal(typeof direct.expireDirectCalls, 'function');
  await direct.expireDirectCalls(Date.now() + 61000); await direct.expireDirectCalls(Date.now() + 61000);
  const rows = directRows.filter(row => row.call.id === missed.directCallId); assert.equal(rows.length, 1); assert.equal(rows[0].call.status, 'missed'); assert.equal(rows[0].call.durationSeconds, 0);
  assert.ok(events.some(event => event.event === 'callEnded' && event.payload.directCallId === missed.directCallId));
});

test('group call records only final end and duration starts with two joined participants', async () => {
  const realNow = Date.now; let now = realNow(); Date.now = () => now;
  try {
    const group = { _id: id(77), name: 'Synthetic', members: users };
    const call = createGroupCall({ group, user: users[0], type: 'video', inviteeIds: [users[1]._id] });
    const a = { id: 'group-a', data: { groupUser: users[0] } }, b = { id: 'group-b', data: { groupUser: users[1] } };
    joinGroupCall(call.callId, a); now += 9000; joinGroupCall(call.callId, b); now += 6500;
    await leaveGroupCall(call.callId, b); assert.equal(groupRows.filter(row => row.call.id === call.callId).length, 0);
    now += 3000; await leaveGroupCall(call.callId, a);
    const rows = groupRows.filter(row => row.call.id === call.callId); assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].call, { id: call.callId, type: 'video', status: 'completed', durationSeconds: 9 });
    assert.equal(rows[0].sender, users[0]._id);
    assert.ok(events.some(event => event.event === 'group:message' && event.payload.groupId === group._id && event.payload.message.call?.id === call.callId));
    const idle = createGroupCall({ group, user: users[0], type: 'audio', inviteeIds: [users[1]._id] });
    await expireGroupCalls(now + 61000); assert.equal(groupRows.find(row => row.call.id === idle.callId).call.status, 'missed');
    const unanswered = createGroupCall({ group, user: users[0], type: 'audio', inviteeIds: [users[1]._id] });
    joinGroupCall(unanswered.callId, a); await expireGroupCalls(now + 61000); await leaveGroupCall(unanswered.callId, a);
    assert.equal(groupRows.find(row => row.call.id === unanswered.callId).call.status, 'missed', 'unanswered invitation expires while caller remains joined');
    const rejected = createGroupCall({ group, user: users[0], type: 'audio', inviteeIds: [users[1]._id] });
    await declineGroupCall(rejected.callId, b); await leaveGroupCall(rejected.callId, a);
    assert.equal(groupRows.find(row => row.call.id === rejected.callId).call.status, 'declined');
    const promoted = createGroupCall({ group, user: users[0], type: 'audio', inviteeIds: [users[1]._id], pending: true });
    beginPromotion(promoted.callId, { callId: 'synthetic-direct-promotion', users: users.slice(0, 2).map(user => user._id) }, users[0]);
    await expireGroupCalls(now + 61000); assert.equal(getActiveGroupCall(group._id), null);
    assert.equal(groupRows.filter(row => row.call.id === promoted.callId).length, 0, 'failed promotion must not invent a group call');
  } finally { Date.now = realNow; }
});

test('both message models enforce optional sparse unique call IDs and bounded metadata', () => {
  for (const Model of [Message, GroupMessage]) {
    assert.ok(Model.schema.path('call.id'));
    assert.ok(Model.schema.indexes().some(([keys, options]) => keys['call.id'] === 1 && options.unique && options.sparse));
    const base = Model === Message ? { senderId: users[0]._id, receiverId: users[1]._id } : { conversationId: id(77), sender: users[0]._id };
    assert.equal(new Model(base).validateSync(), undefined);
    assert.ok(new Model({ ...base, call: { id: 'synthetic', type: 'unknown', status: 'completed', durationSeconds: -1 } }).validateSync());
  }
});
