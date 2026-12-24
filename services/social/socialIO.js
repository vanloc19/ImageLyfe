let socketIO = null;

export function setSocialIO(io) {
  socketIO = io;
}

export function getSocialIO() {
  if (!socketIO) {
    throw new Error('Socket.io chưa được khởi tạo!');
  }
  return socketIO;
}
