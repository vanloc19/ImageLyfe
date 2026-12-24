import { installGroupAuth, protectGroupSocket } from './groupAuth.js';
import { handleGroupCalls } from './groupCall.service.js';
import { handleMessages } from './message.service.js';
import { handleCall } from './call.service.js';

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
