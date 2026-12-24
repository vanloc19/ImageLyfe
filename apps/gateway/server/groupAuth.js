import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';
import Group from '../models/groupConversation.model.js';

export const groupError = (status, message) => Object.assign(new Error(message), { status });
export function validId(value) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) throw groupError(400, 'ID không hợp lệ');
  return value.toLowerCase();
}
export const memberView = user => ({ _id: String(user._id), username: user.username, fullName: user.fullName || '', profilePicture: user.profilePicture });
export const groupRoom = id => `group:user:${id}`;
export const rejectReservedRoom = ([event, room]) => ['joinUserRoom', 'userOnline'].includes(event) && String(room).startsWith('group:');
let groupIO;
export const setGroupIO = io => { groupIO = io; };
export function emitGroupUsers(ids, event, payload) {
  if (!groupIO) return;
  groupIO.to([...new Set(ids.map(id => groupRoom(String(id._id ?? id))))]).emit(event, payload);
}
export async function requireGroupMember(groupId, userId) {
  validId(groupId);
  const group = await Group.findById(groupId).populate('members', 'username fullName profilePicture');
  if (!group) throw groupError(404, 'Không tìm thấy nhóm');
  if (!group.members.some(member => String(member._id ?? member) === String(userId))) throw groupError(403, 'Bạn không phải thành viên nhóm');
  return group;
}
export async function authenticateGroupSocket(socket) {
  try {
    const decoded = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
    validId(decoded.id);
    const user = await User.findById(decoded.id).select('username profilePicture');
    if (!user) throw new Error('Missing user');
    socket.data.groupUser = user;
    socket.data.groupExpiresAt = decoded.exp ? decoded.exp * 1000 : null;
    return user;
  } catch {
    throw groupError(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
  }
}
export function installGroupAuth(io) {
  setGroupIO(io);
  io.use(async (socket, next) => {
    try {
      const user = await authenticateGroupSocket(socket);
      socket.join(groupRoom(user._id));
    } catch {
      // Legacy anonymous direct sockets remain supported, but never join private group rooms.
    }
    next();
  });
}
export function protectGroupSocket(socket) {
  socket.use((packet, next) => next(rejectReservedRoom(packet) ? groupError(403, 'Phòng riêng được máy chủ quản lý') : undefined));
  if (socket.data.groupExpiresAt) {
    const timer = setTimeout(() => {
      socket.leave(groupRoom(socket.data.groupUser._id));
      socket.data.onGroupAuthExpired?.();
      delete socket.data.groupUser;
    }, Math.max(0, Math.min(socket.data.groupExpiresAt - Date.now(), 2147483647)));
    timer.unref();
    socket.once('disconnect', () => clearTimeout(timer));
  }
}
