import { randomUUID } from 'node:crypto';
import { retireDirectSession } from './call.service.js';
import { recordCallHistory } from './callHistory.service.js';
import { groupError, memberView, emitGroupUsers, authenticateGroupSocket, requireGroupMember, validId } from './groupAuth.js';

const calls = new Map();
const groups = new Map();
const busy = new Map();
const TTL = 60000;
const userId = user => String(user._id);
const publicCall = call => ({ callId: call.callId, groupId: call.groupId, groupName: call.groupName, type: call.type, participants: [...call.joined.values()].map(peer => ({ user: peer.user, micMuted: peer.micMuted, videoOff: peer.videoOff })) });
function updated(call) { emitGroupUsers([...call.members.keys()], 'group:call-updated', { call: publicCall(call) }); }
function failPromotion(call) {
  if (call.promotion && !call.promotion.complete) emitGroupUsers(call.promotion.users, 'group:call-promotion-failed', { directCallId: call.promotion.callId, callId: call.callId });
}
function removeCall(call, status) {
  if (call.finishedAt != null) return call.history;
  call.finishedAt = Date.now();
  failPromotion(call);
  for (const id of [...call.reserved.keys(), ...call.joined.keys()]) if (busy.get(id) === call.callId) busy.delete(id);
  calls.delete(call.callId); groups.delete(call.groupId);
  emitGroupUsers([...call.members.keys()], 'group:call-ended', { callId: call.callId });
  if (call.promotion && !call.promotion.complete) return;
  call.history = recordCallHistory({ ...call, members: [...call.members.keys()], status: call.connectedAt != null ? 'completed' : (status || (call.declined ? 'declined' : (call.missed ? 'missed' : 'cancelled'))) });
  return call.history;
}
export function expireGroupCalls(now = Date.now()) {
  const writes = [];
  for (const call of calls.values()) {
    if ((call.promotion && !call.promotion.complete && now >= call.promotion.expiresAt) || (!call.everJoined && now >= call.expiresAt) || now >= call.createdAt + 24 * 60 * 60 * 1000) { writes.push(removeCall(call, 'missed')); continue; }
    for (const [id, expiresAt] of call.reserved) {
      if (expiresAt > now) continue;
      call.reserved.delete(id);
      if (id !== String(call.caller._id)) call.missed = true;
      if (busy.get(id) === call.callId) busy.delete(id);
      emitGroupUsers([id], 'group:call-ended', { callId: call.callId });
    }
    if (!call.joined.size && (call.everJoined || !call.reserved.size)) writes.push(removeCall(call, 'missed'));
  }
  return Promise.all(writes);
}
const expiryTimer = setInterval(expireGroupCalls, 1000);
expiryTimer.unref();
function session(callId) {
  expireGroupCalls();
  const call = typeof callId === 'string' && calls.get(callId);
  if (!call) throw groupError(404, 'Cuộc gọi không tồn tại hoặc đã kết thúc');
  return call;
}
export function assertCallAvailable(ids) {
  expireGroupCalls();
  if (ids.some(id => busy.has(id))) throw groupError(409, 'Thành viên đang bận trong cuộc gọi khác');
}
function checkInvitees(call, ids) {
  if (!Array.isArray(ids)) throw groupError(400, 'Danh sách người mời không hợp lệ');
  const unique = [...new Set(ids.map(validId))];
  for (const id of unique) if (!call.members.has(id)) throw groupError(403, 'Người mời phải thuộc nhóm');
  const additions = unique.filter(id => !call.joined.has(id) && !call.reserved.has(id));
  if (additions.some(id => busy.has(id) && busy.get(id) !== call.callId)) throw groupError(409, 'Thành viên đang bận trong cuộc gọi khác');
  return additions;
}
function reserve(call, ids) {
  for (const id of ids) { call.reserved.set(id, Date.now() + TTL); busy.set(id, call.callId); }
}
function notifyInvites(call, ids, caller) {
  emitGroupUsers(ids, 'group:call-incoming', { call: publicCall(call), caller: memberView(caller) });
}
export function createGroupCall({ group, user, type, inviteeIds, pending = false }) {
  expireGroupCalls();
  if (!['audio', 'video'].includes(type)) throw groupError(400, 'Loại cuộc gọi không hợp lệ');
  const members = new Map(group.members.map(member => [String(member._id), memberView(member)]));
  if (!members.has(userId(user))) throw groupError(403, 'Bạn không phải thành viên nhóm');
  if (groups.has(String(group._id))) throw groupError(409, 'Nhóm đã có cuộc gọi đang diễn ra');
  const call = { callId: randomUUID(), groupId: String(group._id), groupName: group.name, type, caller: memberView(user), members, joined: new Map(), reserved: new Map(), rejoin: new Map(), createdAt: Date.now(), expiresAt: Date.now() + TTL, everJoined: false };
  const ids = checkInvitees(call, [userId(user), ...inviteeIds]);
  assertCallAvailable(ids);
  reserve(call, ids);calls.set(call.callId, call);groups.set(call.groupId, call.callId);
  if (!pending) notifyInvites(call, ids.filter(id => id !== userId(user)), user);
  return publicCall(call);
}
export const getActiveGroupCall = groupId => { expireGroupCalls();const call = calls.get(groups.get(String(groupId)));return call ? publicCall(call) : null; };
export function inviteToGroupCall({ callId, group, user, memberIds }) {
  const call = session(callId);
  if (call.groupId !== String(group._id)) throw groupError(403, 'Cuộc gọi không thuộc nhóm');
  const id = userId(user);
  if (!group.members.some(member => String(member._id) === id) || (!call.reserved.has(id) && !call.joined.has(id))) throw groupError(403, 'Bạn không tham gia cuộc gọi này');
  if (call.promotion && !call.promotion.complete) throw groupError(409, 'Đang chờ chuyển cuộc gọi');
  call.members = new Map(group.members.map(member => [String(member._id), memberView(member)]));
  const additions = checkInvitees(call, memberIds);
  reserve(call, additions);notifyInvites(call, additions, user);
  return publicCall(call);
}
export function beginPromotion(callId, direct, caller) {
  const call = session(callId);
  call.promotion = { ...direct, expiresAt: Date.now() + TTL, complete: false, caller };
  emitGroupUsers(direct.users, 'group:call-promote', { directCallId: direct.callId, call: publicCall(call) });
}
function actor(socket) {
  if (!socket.data?.groupUser || (socket.data.groupExpiresAt && socket.data.groupExpiresAt <= Date.now())) throw groupError(401, 'Vui lòng đăng nhập lại');
  return userId(socket.data.groupUser);
}
function owner(call, socket) {
  const id = actor(socket);
  if (call.joined.get(id)?.socketId !== socket.id) throw groupError(403, 'Socket không tham gia cuộc gọi');
  return id;
}
export function joinGroupCall(callId, socket) {
  const call = session(callId), id = actor(socket);
  if (!call.members.has(id)) throw groupError(403, 'Bạn không phải thành viên nhóm');
  const joined = call.joined.get(id);
  if (joined) {
    if (joined.socketId !== socket.id) throw groupError(409, 'Bạn đã tham gia ở cửa sổ khác');
    return publicCall(call);
  }
  if (!call.reserved.has(id)) {
    if (!(call.rejoin.get(id) > Date.now())) throw groupError(403, 'Lời mời không tồn tại hoặc đã hết hạn');
    if (busy.has(id) && busy.get(id) !== call.callId) throw groupError(409, 'Bạn đang bận trong cuộc gọi khác');
    busy.set(id, call.callId);
  }
  call.rejoin.delete(id);
  if (call.promotion && !call.promotion.complete && !call.promotion.users.includes(id)) throw groupError(409, 'Đang chờ chuyển cuộc gọi');
  call.reserved.delete(id);
  call.joined.set(id, { user: call.members.get(id), socketId: socket.id, micMuted: false, videoOff: call.type === 'audio' });call.everJoined = true;
  if (call.joined.size >= 2 && call.connectedAt == null) call.connectedAt = Date.now();
  if (call.promotion && !call.promotion.complete && call.promotion.users.every(peer => call.joined.has(peer))) {
    call.promotion.complete = true;
    retireDirectSession(call.promotion.callId);
    emitGroupUsers(call.promotion.users, 'group:call-promoted', { directCallId: call.promotion.callId, call: publicCall(call) });
    notifyInvites(call, [...call.reserved.keys()], call.promotion.caller);
  }
  updated(call);return publicCall(call);
}
export function leaveGroupCall(callId, socket) {
  const call = session(callId), id = actor(socket);
  if (call.joined.has(id)) owner(call, socket);
  else if (!call.reserved.has(id)) throw groupError(403, 'Bạn không tham gia cuộc gọi');
  call.joined.delete(id);call.reserved.delete(id);call.rejoin.delete(id);if (busy.get(id) === call.callId) busy.delete(id);
  if ((call.promotion && !call.promotion.complete && call.promotion.users.includes(id)) || (!call.joined.size && (call.everJoined || !call.reserved.size))) return removeCall(call);
  updated(call);
}
export function declineGroupCall(callId, socket) {
  const call = session(callId), id = actor(socket);
  if (call.joined.has(id)) throw groupError(409, 'Hãy rời cuộc gọi đang tham gia');
  if (!call.reserved.has(id)) throw groupError(403, 'Không có lời mời');
  call.declined = true;
  return leaveGroupCall(callId, socket);
}
export function updateGroupCall(callId, socket, payload) {
  const call = session(callId), id = owner(call, socket);
  if (typeof payload.micMuted !== 'boolean' || typeof payload.videoOff !== 'boolean') throw groupError(400, 'Trạng thái media không hợp lệ');
  Object.assign(call.joined.get(id), { micMuted: payload.micMuted, videoOff: payload.videoOff });updated(call);return publicCall(call);
}
export function signalGroupCall(callId, socket, payload) {
  const call = session(callId), from = owner(call, socket);
  const target = call.joined.get(validId(payload.to));
  if (!target || payload.to === from) throw groupError(403, 'Đích không tham gia cuộc gọi');
  const { description, candidate } = payload;
  if ((!description && !candidate) || (description && (!['offer','answer','rollback'].includes(description.type) || (description.type !== 'rollback' && typeof description.sdp !== 'string'))) || (candidate && (typeof candidate !== 'object' || Array.isArray(candidate)))) throw groupError(400, 'Tín hiệu không hợp lệ');
  const signal = { callId, from, ...(description ? { description } : {}), ...(candidate ? { candidate } : {}) };
  if (Buffer.byteLength(JSON.stringify(signal)) > 64 * 1024) throw groupError(400, 'Tín hiệu vượt quá 64KiB');
  return { ...signal, targetSocketId: target.socketId };
}
export function handleGroupCalls(socket, io) {
  const operations = {
    'group:call-join': joinGroupCall, 'group:call-leave': leaveGroupCall, 'group:call-decline': declineGroupCall,
    'group:call-state': updateGroupCall,
    'group:call-signal': (callId, socket, payload) => { const { targetSocketId, ...signal } = signalGroupCall(callId, socket, payload);io.sockets.sockets.get(targetSocketId)?.emit('group:call-signal', signal); },
  };
  for (const [event, operation] of Object.entries(operations)) socket.on(event, async (payload, ack) => {
    try {
      if (!payload || typeof payload !== 'object') throw groupError(400, 'Dữ liệu không hợp lệ');
      const user = await authenticateGroupSocket(socket);
      const call = session(payload.callId);
      await requireGroupMember(call.groupId, user._id);
      const result = operation(payload.callId, socket, payload);
      // Cleanup is synchronous; persistence retries must not delay a leave/decline ACK.
      if (typeof ack === 'function') ack({ ok: true, ...(result && typeof result.then !== 'function' ? { call: result } : {}) });
    } catch (error) { if (typeof ack === 'function') ack({ ok: false, message: error.status ? error.message : 'Không thể xử lý cuộc gọi' }); }
  });
  const release = () => {
    for (const call of calls.values()) {
      const peer = [...call.joined.values()].find(peer => peer.socketId === socket.id);
      if (peer) {
        const id = peer.user._id;
        call.joined.delete(id);call.rejoin.set(id, Date.now() + TTL);if (busy.get(id) === call.callId) busy.delete(id);
        if ((call.promotion && !call.promotion.complete && call.promotion.users.includes(id)) || (!call.joined.size && (call.everJoined || !call.reserved.size))) removeCall(call);else updated(call);
      }
    }
  };
  socket.data.onGroupAuthExpired = release;
  socket.on('disconnect', release);
}
