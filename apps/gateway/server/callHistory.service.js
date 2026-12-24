import Message from '../models/messenger.model.js';
import GroupMessage from '../models/groupMessage.model.js';
import Group from '../models/groupConversation.model.js';
import User from '../models/user.model.js';
import { emitGroupUsers, memberView } from './groupAuth.js';

const pending = new Map();
const RETRY_WINDOW = 5 * 60 * 1000;
const callView = record => ({
  id: record.callId, type: record.type, status: record.status,
  durationSeconds: record.connectedAt == null ? 0 : Math.min(86400, Math.max(0, Math.floor((record.finishedAt - record.connectedAt) / 1000))),
});
async function publish(job) {
  const { record, call } = job;
  if (!job.message) {
    try {
      job.message = await (record.groupId ? GroupMessage : Message).create(record.groupId
        ? { conversationId: record.groupId, sender: record.caller._id, text: '', call, readBy: [record.caller._id] }
        : { senderId: record.users[0], receiverId: record.users[1], message: '', call, isRead: false });
    } catch (error) {
      // The sparse unique index is the final cross-process/retry idempotency boundary.
      if (error.code === 11000) return;
      throw error;
    }
  }
  const message = job.message;
  if (record.groupId) {
    await Group.updateOne({ _id: record.groupId }, { $max: { updatedAt: message.createdAt } }, { timestamps: false });
    emitGroupUsers(record.members, 'group:message', { groupId: record.groupId, message: {
      _id: String(message._id), conversationId: record.groupId, sender: memberView(record.caller),
      text: '', readBy: [String(record.caller._id)], createdAt: message.createdAt, call,
    } });
    return;
  }
  const receiver = await User.findById(record.users[1]).select('username profilePicture');
  const author = memberView(record.caller);
  emitGroupUsers(record.users, 'receiveMessage', {
    _id: message._id, message: '', senderId: record.users[0], receiverId: record.users[1],
    createdAt: message.createdAt, isRead: false, author, replyTo: null, mediaUrl: null, mediaType: null, call,
  });
  emitGroupUsers([record.users[0]], 'messageSent', { messageId: message._id, status: 'sent' });
  for (const [index, id] of record.users.entries()) {
    const other = index === 0 ? (receiver ? memberView(receiver) : { _id: record.users[1] }) : author;
    emitGroupUsers([id], 'updateRecentChat', {
      user: other,
      lastMessage: { _id: message._id, message: '', isOwnMessage: index === 0, createdAt: message.createdAt, isRead: false, call },
    });
  }
}
function attempt(key, job) {
  if (job.running) return job.running;
  job.running = publish(job).then(() => { pending.delete(key); return true; }, () => {
    if (!job.loggedFailure) {
      job.loggedFailure = true;
      console.error('Call history persistence/notification failed; retrying for up to five minutes', { scope: job.record.groupId ? 'group' : 'direct' });
    }
    return false;
  }).finally(() => { job.running = null; });
  return job.running;
}
// Only call services supply this server-owned snapshot; no socket payload is accepted here.
export function recordCallHistory(record) {
  const key = `${record.groupId ? 'group' : 'direct'}:${record.callId}`;
  let job = pending.get(key);
  if (!job) {
    job = { record, call: callView(record), retryUntil: Date.now() + RETRY_WINDOW };
    pending.set(key, job);
  }
  return attempt(key, job);
}
const retryTimer = setInterval(() => {
  for (const [key, job] of pending) {
    if (Date.now() >= job.retryUntil) {
      pending.delete(key);
      console.error('Call history retry window exhausted', { scope: job.record.groupId ? 'group' : 'direct' });
    } else void attempt(key, job);
  }
}, 1000);
retryTimer.unref();
// ponytail: live calls/retry snapshots are process-local; durable recovery needs a persisted session/outbox.
