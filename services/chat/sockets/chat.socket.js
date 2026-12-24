import { installGroupAuth, protectGroupSocket } from '../services/groupAuth.js';
import { handleGroupCalls } from '../services/groupCall.service.js';
import { handleMessages } from '../services/message.service.js';
import { handleCall } from '../services/call.service.js';

export function installChatAuth(io) {
  installGroupAuth(io);
}

export function setupChatSocket(socket, io) {
  protectGroupSocket(socket);
  handleGroupCalls(socket, io);
}

export function registerSocket(socket, io, onlineUsers) {
  handleMessages(socket, io, onlineUsers);
  handleCall(socket, io);
}
