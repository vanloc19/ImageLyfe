import User from '../models/user.model.js';
import { randomUUID } from 'node:crypto';
import { authenticateGroupSocket, emitGroupUsers, groupError, validId } from './groupAuth.js';
import { recordCallHistory } from './callHistory.service.js';

const directSessions = new Map();
const finishedSessions = new Map();
const RING_TTL = 60000;
const MAX_DURATION = 24 * 60 * 60 * 1000;

export function deliverPendingDirectCall(socket, userId) {
  const uid = String(userId || '');
  if (!uid) return;
  const now = Date.now();
  for (const session of directSessions.values()) {
    if (!session.active && session.finishedAt == null && session.expiresAt > now && session.users[1] === uid) {
      socket.emit('incomingCall', {
        callerId: session.caller._id,
        directCallId: session.callId,
        callType: session.type,
        callerName: session.caller.username || '',
        callerFullName: session.caller.fullName || session.caller.username || '',
        callerProfilePicture: session.caller.profilePicture || '',
      });
      break;
    }
  }
}
function currentDirect(id) {
  const session = directSessions.get(id);
  if (session && session.expiresAt <= Date.now()) { void finish(session, session.connectedAt == null ? 'missed' : 'completed'); return null; }
  return session;
}
export function requireDirectSession(id, userId) {
  const session = currentDirect(id);
  if (!session) throw groupError(404, 'Không tìm thấy cuộc gọi trực tiếp');
  if (!session.users.includes(userId)) throw groupError(403, 'Bạn không tham gia cuộc gọi này');
  if (!session.active) throw groupError(409, 'Cuộc gọi chưa được chấp nhận');
  return session;
}
// Promotion transfers ownership to the group lifecycle without producing a second direct history row.
export function retireDirectSession(id) { directSessions.delete(id); }
async function finish(session, status, from) {
  if (session.finishedAt == null) {
    session.finishedAt = Date.now(); session.status = status;
    const durationSeconds = session.connectedAt == null ? 0 : Math.min(86400, Math.max(0, Math.floor((session.finishedAt - session.connectedAt) / 1000)));
    directSessions.delete(session.callId); finishedSessions.set(session.callId, session);
    emitGroupUsers(session.users, 'callEnded', {
      directCallId: session.callId,
      ...(from ? { from } : {}),
      status,
      durationSeconds,
      callType: session.type,
      callerId: session.users[0],
    });
  }
  return recordCallHistory(session);
}
export async function expireDirectCalls(now = Date.now()) {
  const writes = [];
  for (const session of directSessions.values()) if (session.expiresAt <= now) writes.push(finish(session, session.connectedAt == null ? 'missed' : 'completed'));
  for (const [id, session] of finishedSessions) if (session.finishedAt + 5 * 60 * 1000 <= now) finishedSessions.delete(id);
  await Promise.all(writes);
}
const expiryTimer = setInterval(() => { void expireDirectCalls(); }, 1000);
expiryTimer.unref();
function peerId(payload, actor) {
  const peer = payload.peerId ?? payload.to ?? (payload.callerId === actor ? payload.calleeId : payload.callerId) ?? payload.calleeId;
  return peer === undefined ? undefined : validId(peer);
}
function resolve(payload, actor, { finished = false } = {}) {
  const peer = peerId(payload, actor);
  if (peer === actor) throw groupError(400, 'Người nhận không hợp lệ');
  const session = payload.directCallId
    ? currentDirect(payload.directCallId) || (finished && finishedSessions.get(payload.directCallId))
    : [...directSessions.values()].find(call => call.users.includes(actor) && peer && call.users.includes(peer));
  if (!session) throw groupError(404, 'Không tìm thấy cuộc gọi trực tiếp');
  if (!session.users.includes(actor) || (peer && !session.users.includes(peer))) throw groupError(403, 'Bạn không tham gia cuộc gọi này');
  for (const key of ['peerId', 'to', 'callerId', 'calleeId']) {
    if (payload[key] !== undefined && (!session.users.includes(validId(payload[key])) || (['peerId', 'to'].includes(key) && payload[key] === actor))) throw groupError(403, 'Người tham gia không khớp cuộc gọi');
  }
  return session;
}
function ready(session, io) {
  const isReady = session.active && session.joined.size === 2;
  if (isReady) for (const socketId of session.joined.values()) io.sockets.sockets.get(socketId)?.emit('direct:ready', { directCallId: session.callId });
  return isReady;
}
export const handleCall = (socket, io) => {
  const operation = (event, run) => socket.on(event, async (payload, ack) => {
    try {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw groupError(400, 'Dữ liệu không hợp lệ');
      const user = await authenticateGroupSocket(socket);
      void expireDirectCalls();
      const result = await run(payload, String(user._id), user);
      if (typeof ack === 'function') ack({ ok: true, ...result });
    } catch (error) { if (typeof ack === 'function') ack({ ok: false, message: error.status ? error.message : 'Không thể xử lý cuộc gọi' }); }
  });
  operation('callUser', async (payload, callerId, user) => {
    const calleeId = validId(payload.calleeId);
    if (callerId === calleeId || !['audio', 'video'].includes(payload.callType)) throw groupError(400, 'Cuộc gọi không hợp lệ');
    if (!await User.findById(calleeId).select('_id')) throw groupError(404, 'Người nhận không tồn tại');
    if ([...directSessions.values()].some(session => session.users.includes(callerId) || session.users.includes(calleeId))) throw groupError(409, 'Người dùng đang bận trong cuộc gọi');
    const directCallId = randomUUID();
    directSessions.set(directCallId, {
      callId: directCallId,
      users: [callerId, calleeId],
      caller: {
        _id: callerId,
        username: user.username,
        fullName: user.fullName || user.username || '',
        profilePicture: user.profilePicture,
      },
      type: payload.callType,
      active: false,
      joined: new Map(),
      connected: new Set(),
      expiresAt: Date.now() + RING_TTL,
    });
    emitGroupUsers([callerId], 'direct:created', { directCallId });
    emitGroupUsers([calleeId], 'incomingCall', {
      callerId,
      directCallId,
      callType: payload.callType,
      callerName: user.username || '',
      callerFullName: user.fullName || user.username || '',
      callerProfilePicture: user.profilePicture || '',
    });
    return { directCallId };
  });
  operation('direct:session', (payload, actor) => {
    const session = resolve(payload, actor);
    if (!session.active) throw groupError(409, 'Cuộc gọi chưa được chấp nhận');
    return { directCallId: session.callId };
  });
  operation('direct:join', (payload, actor) => {
    const session = resolve(payload, actor);
    if (actor !== session.users[0] && !session.active) throw groupError(409, 'Cuộc gọi chưa được chấp nhận');
    const previous = session.joined.get(actor);
    if (previous && previous !== socket.id) throw groupError(409, 'Bạn đã tham gia ở cửa sổ khác');
    session.joined.set(actor, socket.id);
    return { directCallId: session.callId, ready: ready(session, io) };
  });
  operation('direct:connected', (payload, actor) => {
    const session = resolve(payload, actor);
    if (!session.active || session.joined.size !== 2 || session.joined.get(actor) !== socket.id) throw groupError(403, 'Socket không tham gia cuộc gọi');
    session.connected.add(actor);
    if (session.connected.size === 2 && session.connectedAt == null) {
      session.connectedAt = Date.now();
      // ponytail: authenticated direct calls last at most 24 hours; longer calls need heartbeat renewal.
      session.expiresAt = Date.now() + MAX_DURATION;
    }
    return { directCallId: session.callId };
  });
  operation('acceptCall', (payload, actor) => {
    const session = resolve(payload, actor);
    if (session.users[1] !== actor || (payload.callerId && payload.callerId !== session.users[0]) || (payload.calleeId && payload.calleeId !== actor)) throw groupError(403, 'Chỉ người nhận được chấp nhận cuộc gọi');
    if (!session.active) {
      session.active = true; session.expiresAt = Date.now() + RING_TTL;
      emitGroupUsers([session.users[0]], 'callAccepted', { calleeId: actor, directCallId: session.callId });
      emitGroupUsers([actor], 'callHandledElsewhere', { directCallId: session.callId, handledBySocketId: socket.id, action: 'accepted' });
      ready(session, io);
    }
    return { directCallId: session.callId };
  });
  operation('rejectCall', async (payload, actor) => {
    const session = resolve(payload, actor, { finished: true });
    if (session.users[1] !== actor || session.active || (payload.callerId && payload.callerId !== session.users[0]) || (payload.calleeId && payload.calleeId !== actor)) throw groupError(403, 'Chỉ người nhận được từ chối cuộc gọi đang chờ');
    if (session.finishedAt == null) {
      emitGroupUsers([session.users[0]], 'callRejected', { calleeId: actor, directCallId: session.callId });
      emitGroupUsers([actor], 'callHandledElsewhere', { directCallId: session.callId, handledBySocketId: socket.id, action: 'declined' });
    }
    void finish(session, 'declined', actor);
    return { directCallId: session.callId };
  });
  operation('endCall', async (payload, actor) => {
    const session = resolve(payload, actor, { finished: true });
    void finish(session, session.connectedAt != null ? 'completed' : (!session.active && actor === session.users[1] ? 'declined' : 'cancelled'), actor);
    return { directCallId: session.callId };
  });
  const signals = { answerCall: ['callAnswered', 'signal'], iceCandidate: ['iceCandidate', 'candidate'], 'webrtc-offer': ['webrtc-offer', 'offer'], 'webrtc-answer': ['webrtc-answer', 'answer'], 'webrtc-ice-candidate': ['webrtc-ice-candidate', 'candidate'] };
  for (const [event, [outgoing, key]] of Object.entries(signals)) operation(event, (payload, actor) => {
    const session = resolve(payload, actor);
    const targetId = session.users.find(id => id !== actor), targetSocket = session.joined.get(targetId);
    if (!session.active || session.joined.get(actor) !== socket.id || !targetSocket) throw groupError(403, 'Socket không tham gia cuộc gọi');
    const value = payload[key];
    if (!value || typeof value !== 'object' || Array.isArray(value) || Buffer.byteLength(JSON.stringify(value)) > 64 * 1024) throw groupError(400, 'Tín hiệu không hợp lệ hoặc vượt quá 64KiB');
    if (['offer', 'answer'].includes(key) && (value.type !== key || typeof value.sdp !== 'string')) throw groupError(400, 'Mô tả tín hiệu không hợp lệ');
    io.sockets.sockets.get(targetSocket)?.emit(outgoing, { directCallId: session.callId, from: actor, [key]: value });
    return { directCallId: session.callId };
  });
  for (const [event, flagKey] of [['videoStatusChanged', 'disabled'], ['micStatusChanged', 'muted'], ['screenShareStatusChanged', 'sharing']]) {
    operation(event, (payload, actor) => {
      const session = resolve(payload, actor);
      const targetId = session.users.find(id => id !== actor);
      const targetSocket = session.joined.get(targetId);
      if (targetSocket) {
        io.sockets.sockets.get(targetSocket)?.emit(event, {
          directCallId: session.callId,
          from: actor,
          [flagKey]: Boolean(payload[flagKey]),
        });
      }
      return { directCallId: session.callId };
    });
  }
  const release = async () => {
    const writes = [];
    for (const session of directSessions.values()) if ([...session.joined.values()].includes(socket.id)) writes.push(finish(session, session.connectedAt == null ? 'cancelled' : 'completed'));
    await Promise.all(writes);
  };
  const previousExpiry = socket.data.onGroupAuthExpired;
  socket.data.onGroupAuthExpired = () => { previousExpiry?.(); void release(); };
  socket.on('disconnect', release);
};
