import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import { GroupConversation as Group, GroupMessage as Message, User } from '@imagelyfe/db';
import { claimAsset, attachAssets, deleteUploaded, uploadImage, uploadVideo, uploadAudio } from '@imagelyfe/media';
import { validId, groupError, requireGroupMember, memberView, emitGroupUsers } from '../services/groupAuth.js';

const memberFields = 'username fullName profilePicture';
const messagePopulate = [{ path: 'sender', select: memberFields }, { path: 'replyTo', select: 'text sender', populate: { path: 'sender', select: memberFields } }];
export function memberIds(value) {
  if (!Array.isArray(value)) throw groupError(400, 'Danh sách thành viên không hợp lệ');
  return [...new Set(value.map(validId))];
}
async function existingUsers(ids) {
  const users = await User.find({ _id: { $in: ids } }).select(memberFields);
  if (users.length !== ids.length) throw groupError(400, 'Thành viên không tồn tại');
  return users;
}
function groupName(name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) throw groupError(400, 'Tên nhóm cần từ 1 đến 100 ký tự');
  return name.trim();
}
export const messageView = message => ({
  _id: String(message._id),
  conversationId: String(message.conversationId),
  ...(message.clientMessageId ? {clientKey: message.clientMessageId} : {}),
  sender: memberView(message.sender),
  type: message.type || 'user',
  text: message.isRecalled ? '' : message.text,
  mediaUrl: message.isRecalled ? undefined : message.mediaUrl,
  mediaType: message.isRecalled ? undefined : message.mediaType,
  fileName: message.isRecalled ? undefined : message.fileName,
  isRecalled: Boolean(message.isRecalled),
  recalledAt: message.recalledAt || null,
  ...(message.call ? { call: message.call } : {}),
  replyTo: message.replyTo ? { _id: String(message.replyTo._id), text: message.replyTo.text, sender: memberView(message.replyTo.sender) } : undefined,
  readBy: (message.readBy || []).map(String),
  createdAt: message.createdAt,
});
function displayUserName(user) {
  if (!user) return 'Người dùng';
  return (user.fullName && String(user.fullName).trim()) || user.username || 'Người dùng';
}
async function emitSystemMessage(group, actorId, text, recipients) {
  try {
    if (mongoose.connection.readyState !== 1 && Message.create === mongoose.Model.create) {
      return null;
    }
    const recipientIds = (recipients || group.members || []).map(m => m._id || m);
    const created = await Message.create({
      conversationId: group._id,
      sender: actorId,
      type: 'system',
      text,
      readBy: recipientIds,
    });
    if (!created || !created._id) return null;
    const populated = await Message.findById(created._id).populate(messagePopulate);
    if (!populated) return null;
    const view = messageView(populated);
    await Group.updateOne({ _id: group._id }, { $max: { updatedAt: created.createdAt } }, { timestamps: false });
    group.updatedAt = created.createdAt;
    emitGroupUsers(recipients || group.members, 'group:message', { groupId: String(group._id), message: view });
    return view;
  } catch {
    return null;
  }
}
export async function groupView(group, userId) {
  const [lastMessage, unreadCount] = await Promise.all([
    Message.findOne({ conversationId: group._id, deletedFor: { $ne: userId } }).sort({ createdAt: -1, _id: -1 }).populate(messagePopulate),
    Message.countDocuments({ conversationId: group._id, deletedFor: { $ne: userId }, type: { $ne: 'system' }, readBy: { $ne: userId } }),
  ]);
  const muted = Array.isArray(group.mutedBy) && group.mutedBy.some(id => String(id) === String(userId));
  return {
    _id: String(group._id),
    name: group.name,
    creator: String(group.creator),
    members: group.members.map(memberView),
    updatedAt: group.updatedAt,
    unreadCount,
    muted,
    lastMessage: lastMessage ? messageView(lastMessage) : undefined,
  };
}
async function publishGroup(group) {
  await Promise.all(group.members.map(async member => emitGroupUsers([member._id], 'group:updated', { group: await groupView(group, member._id) })));
}
const handler = run => async (req, res) => {
  try {
    if (!req.user?._id) throw groupError(401, 'Vui lòng đăng nhập');
    return await run(req, res);
  } catch (error) {
    const status = error.uploadStatus || error.status;
    return res.status(status || 500).json({ message: status ? error.message : 'Không thể xử lý yêu cầu nhóm' });
  } finally {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
  }
};
export const authorizeGroup = async (req, res, next) => {
  try { await requireGroupMember(req.params.groupId, req.user._id); next(); }
  catch (error) { res.status(error.status || 500).json({ message: error.status ? error.message : 'Không thể kiểm tra nhóm' }); }
};
export const listGroups = handler(async (req, res) => {
  const groups = await Group.find({ members: req.user._id }).sort({ updatedAt: -1 }).populate('members', memberFields);
  res.json({ groups: await Promise.all(groups.map(group => groupView(group, req.user._id))) });
});
export const createGroup = handler(async (req, res) => {
  const name = groupName(req.body?.name);
  const ids = [...new Set([String(req.user._id), ...memberIds(req.body?.memberIds)])];
  if (ids.length < 2) throw groupError(400, 'Nhóm cần tối thiểu 2 thành viên');
  const users = await existingUsers(ids);
  const created = await Group.create({ name, creator: req.user._id, members: ids });
  const group = { _id: created._id, name, creator: req.user._id, members: users, updatedAt: created.updatedAt };
  await publishGroup(group);
  res.status(201).json({ group: await groupView(group, req.user._id) });
});
export const getGroup = handler(async (req, res) => res.json({ group: await groupView(await requireGroupMember(req.params.groupId, req.user._id), req.user._id) }));
export const renameGroup = handler(async (req, res) => {
  const existing = await requireGroupMember(req.params.groupId, req.user._id);
  if (String(existing.creator) !== String(req.user._id)) {
    throw groupError(403, 'Chỉ người tạo nhóm mới có quyền đổi tên nhóm');
  }
  const name = groupName(req.body?.name);
  const group = await Group.findOneAndUpdate(
    { _id: req.params.groupId, members: req.user._id, creator: req.user._id },
    { $set: { name } },
    { new: true, runValidators: true }
  ).populate('members', memberFields);
  if (!group) throw groupError(403, 'Chỉ người tạo nhóm mới có quyền đổi tên nhóm');
  const actor = group.members.find(m => String(m._id) === String(req.user._id)) || req.user;
  await emitSystemMessage(group, req.user._id, `${displayUserName(actor)} đã đổi tên nhóm thành "${name}"`, group.members);
  await publishGroup(group);
  res.json({ group: await groupView(group, req.user._id) });
});
export const addGroupMembers = handler(async (req, res) => {
  const before = await requireGroupMember(req.params.groupId, req.user._id);
  const existingIds = new Set(before.members.map(m => String(m._id || m)));
  const ids = memberIds(req.body?.memberIds);
  if (!ids.length) throw groupError(400, 'Chọn thành viên cần mời');
  const invitedUsers = await existingUsers(ids);
  const objectIds = ids.map(id => new mongoose.Types.ObjectId(id));
  const union = { $setUnion: ['$members', objectIds] };
  // Atomic set-union membership update without member count cap.
  const group = await Group.findOneAndUpdate({ _id: req.params.groupId, members: req.user._id }, [ { $set: { members: union, updatedAt: '$$NOW' } } ], { new: true }).populate('members', memberFields);
  if (!group) throw groupError(403, 'Bạn không phải thành viên nhóm');
  const newlyAdded = invitedUsers.filter(u => !existingIds.has(String(u._id)));
  if (newlyAdded.length > 0) {
    const actor = group.members.find(m => String(m._id) === String(req.user._id)) || req.user;
    const names = newlyAdded.map(displayUserName).join(', ');
    await emitSystemMessage(group, req.user._id, `${displayUserName(actor)} đã thêm ${names} vào nhóm`, group.members);
  }
  await publishGroup(group);
  res.json({ group: await groupView(group, req.user._id) });
});
export const removeGroupMember = handler(async (req, res) => {
  const existing = await requireGroupMember(req.params.groupId, req.user._id);
  if (String(existing.creator) !== String(req.user._id)) {
    throw groupError(403, 'Chỉ người tạo nhóm mới có quyền xóa thành viên khỏi nhóm');
  }
  const targetId = validId(req.params.memberId);
  if (targetId === String(req.user._id)) {
    throw groupError(400, 'Không thể tự xóa chính mình khỏi nhóm, hãy dùng chức năng Rời khỏi nhóm');
  }
  const targetMember = existing.members.find(m => String(m._id || m) === targetId);
  if (!targetMember) {
    throw groupError(404, 'Người dùng không phải thành viên nhóm');
  }
  const actor = existing.members.find(m => String(m._id || m) === String(req.user._id)) || req.user;
  const targetUser = typeof targetMember === 'object' && targetMember.username
    ? targetMember
    : await User.findById(targetId).select(memberFields);
  const group = await Group.findOneAndUpdate(
    { _id: req.params.groupId, creator: req.user._id, members: targetId },
    { $pull: { members: new mongoose.Types.ObjectId(targetId), mutedBy: new mongoose.Types.ObjectId(targetId) } },
    { new: true }
  ).populate('members', memberFields);
  if (!group) throw groupError(404, 'Không tìm thấy nhóm hoặc thành viên');
  emitGroupUsers([targetId], 'group:removed', { groupId: String(group._id), removedBy: String(req.user._id) });
  await emitSystemMessage(
    group,
    req.user._id,
    `${displayUserName(actor)} đã xóa ${displayUserName(targetUser)} khỏi nhóm`,
    group.members
  );
  await publishGroup(group);
  res.json({ group: await groupView(group, req.user._id) });
});
export const leaveGroup = handler(async (req, res) => {
  const existing = await requireGroupMember(req.params.groupId, req.user._id);
  const actorId = String(req.user._id);
  const actor = existing.members.find(m => String(m._id || m) === actorId) || req.user;
  const remaining = existing.members.filter(m => String(m._id || m) !== actorId);
  if (remaining.length === 0) {
    await Promise.all([
      Message.deleteMany({ conversationId: existing._id }),
      Group.deleteOne({ _id: existing._id }),
    ]);
    emitGroupUsers([actorId], 'group:left', { groupId: String(existing._id) });
    return res.json({ ok: true, deleted: true, groupId: String(existing._id) });
  }
  const update = {
    $pull: {
      members: new mongoose.Types.ObjectId(actorId),
      mutedBy: new mongoose.Types.ObjectId(actorId),
    },
  };
  if (String(existing.creator) === actorId) {
    const nextCreatorId = remaining[0]._id || remaining[0];
    update.$set = { creator: nextCreatorId };
  }
  const group = await Group.findOneAndUpdate(
    { _id: existing._id, members: req.user._id },
    update,
    { new: true }
  ).populate('members', memberFields);
  emitGroupUsers([actorId], 'group:left', { groupId: String(existing._id) });
  if (group) {
    await emitSystemMessage(
      group,
      req.user._id,
      `${displayUserName(actor)} đã rời khỏi nhóm`,
      group.members
    );
    await publishGroup(group);
  }
  res.json({ ok: true, groupId: String(existing._id) });
});
export const toggleGroupMute = handler(async (req, res) => {
  await requireGroupMember(req.params.groupId, req.user._id);
  const muted = Boolean(req.body?.muted);
  const update = muted
    ? { $addToSet: { mutedBy: req.user._id } }
    : { $pull: { mutedBy: req.user._id } };
  await Group.updateOne({ _id: req.params.groupId, members: req.user._id }, update);
  res.json({ ok: true, muted });
});
export const recallGroupMessage = handler(async (req, res) => {
  const group = await requireGroupMember(req.params.groupId, req.user._id);
  const messageId = validId(req.params.messageId);
  const existing = await Message.findOne({ _id: messageId, conversationId: group._id });
  if (!existing) throw groupError(404, 'Không tìm thấy tin nhắn');
  if (existing.type === 'system') throw groupError(400, 'Không thể thu hồi thông báo hệ thống');
  if (String(existing.sender) !== String(req.user._id)) {
    throw groupError(403, 'Bạn chỉ có thể thu hồi tin nhắn của mình');
  }
  const recalledAt = new Date();
  await Message.updateOne(
    { _id: messageId, conversationId: group._id },
    { $set: { isRecalled: true, recalledAt, text: '', mediaUrl: null, mediaType: null, mediaStorageKey: null, mediaProvider: null } }
  );
  if (existing.mediaStorageKey) await deleteUploaded(existing.mediaStorageKey).catch(() => console.warn('Chưa dọn được tệp nhóm đã thu hồi.'));
  emitGroupUsers(group.members, 'group:messageRecalled', {
    groupId: String(group._id),
    messageId: String(messageId),
    recalledAt,
  });
  res.json({ ok: true, messageId: String(messageId), recalledAt });
});
export const deleteGroupMessageForMe = handler(async (req, res) => {
  await requireGroupMember(req.params.groupId, req.user._id);
  const messageId = validId(req.params.messageId);
  const updated = await Message.updateOne(
    { _id: messageId, conversationId: req.params.groupId },
    { $addToSet: { deletedFor: req.user._id } }
  );
  if (!updated.matchedCount) throw groupError(404, 'Không tìm thấy tin nhắn');
  res.json({ ok: true, messageId: String(messageId) });
});
export const getGroupMessages = handler(async (req, res) => {
  await requireGroupMember(req.params.groupId, req.user._id);
  const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw groupError(400, 'Giới hạn trang cần từ 1 đến 50');
  const filter = { conversationId: req.params.groupId, deletedFor: { $ne: req.user._id } };
  if (req.query.before !== undefined) {
    const cursor = await Message.findOne({ _id: validId(req.query.before), conversationId: req.params.groupId });
    if (!cursor) throw groupError(400, 'Mốc trang không thuộc nhóm');
    filter.$or = [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }];
  }
  const rows = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).populate(messagePopulate);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse().map(messageView);
  res.json({ messages: page, hasMore, nextCursor: hasMore ? page[0]._id : null });
});
export const sendGroupMessage = handler(async (req, res) => {
  const group = await requireGroupMember(req.params.groupId, req.user._id);
  const text = req.body?.text ?? '';
  const { assetId, clientMessageId } = req.body || {};
  if ((assetId !== undefined && (typeof assetId !== 'string' || !assetId || req.file || !clientMessageId)) || (clientMessageId !== undefined && (typeof clientMessageId !== 'string' || !/^[\w:-]{8,128}$/.test(clientMessageId)))) throw groupError(400, 'Mã gửi không hợp lệ');
  if (clientMessageId) {
    const saved = await Message.findOne({sender:req.user._id,conversationId:group._id,clientMessageId}).populate(messagePopulate);
    if (saved) return res.json({message:messageView(saved)});
  }
  if (typeof text !== 'string' || text.length > 10000 || (!text.trim() && !req.file && !assetId)) throw groupError(400, 'Tin nhắn cần nội dung, tối đa 10000 ký tự');
  let reply;
  if (req.body?.replyTo) {
    reply = await Message.findOne({ _id: validId(req.body.replyTo), conversationId: group._id });
    if (!reply) throw groupError(400, 'Tin nhắn trả lời không thuộc nhóm');
  }
  let mediaUrl, mediaType, mediaProvider = null, mediaStorageKey = null;
  if (assetId) {
    const asset = await claimAsset(req.user._id,'group',clientMessageId,assetId);
    ({type:mediaType, secure_url:mediaUrl, provider:mediaProvider, storageKey:mediaStorageKey}=asset);
  } else if (req.file) {
    mediaType = ['image', 'video', 'audio'].find(type => req.file.mimetype.startsWith(`${type}/`));
    if (!mediaType || req.file.size > (mediaType === 'video' ? 100 : 10) * 1024 * 1024) throw groupError(400, 'Ảnh/audio tối đa 10MB, video tối đa 100MB');
    const uploaded = await ({ image: uploadImage, video: uploadVideo, audio: uploadAudio }[mediaType])(req.file.path, `messenger/groups/${mediaType}`);
    mediaUrl = uploaded.secure_url;
    mediaProvider = uploaded.provider;
    mediaStorageKey = uploaded.storageKey;
  }
  const created = await Message.create({ clientMessageId, conversationId: group._id, sender: req.user._id, text: text.trim(), replyTo: reply?._id, mediaUrl, mediaType, fileName: mediaType === 'file' ? String(req.body.fileName || '').slice(0, 200) : undefined, mediaProvider, mediaStorageKey, readBy: [req.user._id] });
  if (assetId) await attachAssets(req.user._id,clientMessageId,[assetId]);
  const message = messageView(await Message.findById(created._id).populate(messagePopulate));
  await Group.updateOne({ _id: group._id }, { $max: { updatedAt: created.createdAt } }, { timestamps: false });
  group.updatedAt = created.createdAt;
  emitGroupUsers(group.members, 'group:message', { groupId: String(group._id), message });
  res.status(201).json({ message });
});
export const markGroupRead = handler(async (req, res) => {
  const group = await requireGroupMember(req.params.groupId, req.user._id);
  const cursor = await Message.findOne({ _id: validId(req.body?.throughMessageId), conversationId: group._id });
  if (!cursor) throw groupError(400, 'Mốc đã đọc không thuộc nhóm');
  const result = await Message.updateMany({ conversationId: req.params.groupId, readBy: { $ne: req.user._id }, $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lte: cursor._id } }] }, { $addToSet: { readBy: req.user._id } });
  if (result.modifiedCount > 0) emitGroupUsers(group.members, 'group:read', { groupId: String(group._id), userId: String(req.user._id), throughMessageId: String(cursor._id) });
  res.json({ ok: true });
});
export const startGroupCall = handler(async (req, res) => {
  const group = await requireGroupMember(req.params.groupId, req.user._id);
  const { createGroupCall } = await import('../services/groupCall.service.js');
  res.json({ call: createGroupCall({ group, user: req.user, type: req.body?.type, inviteeIds: memberIds(req.body?.inviteeIds) }) });
});
export const activeGroupCall = handler(async (req, res) => {
  await requireGroupMember(req.params.groupId, req.user._id);
  const { getActiveGroupCall } = await import('../services/groupCall.service.js');
  res.json({ call: getActiveGroupCall(req.params.groupId) });
});
export const inviteGroupCall = handler(async (req, res) => {
  const group = await requireGroupMember(req.params.groupId, req.user._id);
  const { inviteToGroupCall } = await import('../services/groupCall.service.js');
  res.json({ call: inviteToGroupCall({ callId: req.params.callId, group, user: req.user, memberIds: memberIds(req.body?.memberIds) }) });
});
export const getGroupCallSfuToken = handler(async (req, res) => {
  await requireGroupMember(req.params.groupId, req.user._id);
  const { getActiveGroupCall } = await import('../services/groupCall.service.js');
  const active = getActiveGroupCall(req.params.groupId);
  if (!active || active.callId !== String(req.params.callId || '')) {
    throw groupError(404, 'Cuộc gọi không tồn tại hoặc đã kết thúc');
  }
  const { issueGroupCallSfuConfig } = await import('../services/sfuToken.service.js');
  res.json(issueGroupCallSfuConfig({ groupId: req.params.groupId, callId: active.callId, user: req.user }));
});
export const promoteDirectCall = handler(async (req, res) => {
  const { requireDirectSession } = await import('../services/call.service.js');
  const { createGroupCall, beginPromotion, assertCallAvailable } = await import('../services/groupCall.service.js');
  const direct = requireDirectSession(req.body?.directCallId, String(req.user._id));
  const name = groupName(req.body?.name);
  const ids = [...new Set([...direct.users, ...memberIds(req.body?.memberIds)])];
  assertCallAvailable(ids);
  const users = await existingUsers(ids);
  const created = await Group.create({ name, creator: req.user._id, members: ids });
  const group = { _id: created._id, name, creator: req.user._id, members: users, updatedAt: created.updatedAt };
  const call = createGroupCall({ group, user: req.user, type: direct.type, inviteeIds: ids.filter(id => id !== String(req.user._id)), pending: true });
  beginPromotion(call.callId, direct, req.user);
  await publishGroup(group);
  res.json({ call, group: await groupView(group, req.user._id) });
});
