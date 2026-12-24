let socketIO = null;

export function setChatIO(io) {
  socketIO = io;
}

export function getChatIO() {
  if (!socketIO) {
    throw new Error('Socket.io chưa được khởi tạo!');
  }
  return socketIO;
}
