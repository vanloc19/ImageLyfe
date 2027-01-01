import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Message, User } from '@imagelyfe/db';
import { authenticateGroupSocket, validId, groupError } from './groupAuth.js';
import { claimAsset, attachAssets, legacyUploads, uploadImage, uploadVideo, uploadAudio } from '@imagelyfe/media';

export const COMPOSER_MEDIA_LIMIT = 10 * 1024 * 1024;
export const COMPOSER_TRANSPORT_LIMIT = 15 * 1024 * 1024;
export function validateComposer(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw groupError(400, 'Tin nhắn không hợp lệ');
  const receiverId = validId(data.receiverId);
  if (typeof data.tempId !== 'string' || !data.tempId.trim() || data.tempId.length > 128) throw groupError(400, 'tempId không hợp lệ');
  const message = data.message ?? '';
  const { assetId, clientMessageId } = data;
  if (assetId !== undefined && (typeof assetId !== 'string' || !assetId || assetId.length > 128 || data.media !== undefined || clientMessageId !== data.tempId)) throw groupError(400, 'Tệp không hợp lệ');
  if (clientMessageId !== undefined && clientMessageId !== data.tempId) throw groupError(400, 'Mã gửi không hợp lệ');
  if (typeof message !== 'string' || message.length > 10000 || (!message.trim() && !data.media && !assetId)) throw groupError(400, 'Tin nhắn cần nội dung, tối đa 10000 ký tự');
  const replyTo = data.replyTo == null ? null : validId(data.replyTo);
  let buffer;
  if (data.media !== undefined) {
    if (typeof data.media !== 'string' || data.media.length > Math.ceil(COMPOSER_MEDIA_LIMIT / 3) * 4 + 128) throw groupError(400, 'Tệp tối đa 10MB');
    const match = /^data:(image\/(?:jpeg|png|gif|webp)|video\/(?:mp4|webm|quicktime)|audio\/(?:webm|ogg|mpeg|mp4|wav|aac))(?:;codecs=[\w.,-]+)?;base64,([A-Za-z0-9+/]+={0,2})$/.exec(data.media);
    if (!match || match[1].split('/')[0] !== data.mediaType || match[2].length % 4) throw groupError(400, 'Định dạng tệp không hợp lệ');
    buffer = Buffer.from(match[2], 'base64');
    if (!buffer.length || buffer.length > COMPOSER_MEDIA_LIMIT) throw groupError(400, 'Tệp không hợp lệ hoặc vượt 10MB');
    const mime = match[1], ascii = (offset, size) => buffer.toString('ascii', offset, offset + size);
    const magic = {
      'image/jpeg': buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255,
      'image/png': buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
      'image/gif': ['GIF87a', 'GIF89a'].includes(ascii(0, 6)),
      'image/webp': ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP',
      'audio/wav': ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE',
      'audio/ogg': ascii(0, 4) === 'OggS',
      'audio/mpeg': ascii(0, 3) === 'ID3' || (buffer[0] === 255 && (buffer[1] & 224) === 224),
      'audio/aac': buffer[0] === 255 && (buffer[1] & 246) === 240,
    };
    const valid = mime.endsWith('/webm') ? buffer.subarray(0, 4).equals(Buffer.from([26,69,223,163]))
      : /\/(mp4|quicktime)$/.test(mime) ? ascii(4, 4) === 'ftyp' : magic[mime];
    if (!valid) throw groupError(400, 'Nội dung tệp không khớp định dạng');
  } else if (data.mediaType !== undefined) throw groupError(400, 'Thiếu tệp đính kèm');
  return { receiverId, message, assetId, clientMessageId, tempId: data.tempId, replyTo, fileName: typeof data.fileName === 'string' ? data.fileName.slice(0, 200) : undefined, mediaType: buffer ? data.mediaType : null, buffer };
}

export function handleComposer(socket, sendMessage) {
  // ponytail: per-socket deduplication covers 100 sends; reconnect/restart needs durable idempotency.
  const sends = new Map();
  socket.on('composer:send', async (payload, ack) => {
    if (typeof ack !== 'function') return;
    let result;
    try {
      const user = await authenticateGroupSocket(socket);
      if (payload?.media !== undefined && !legacyUploads()) throw groupError(415,'Vui lòng tải tệp trực tiếp lên kho.');
      const data = validateComposer(payload);
      const key = `${user._id}:${data.tempId}`;
      if (sends.has(key)) result = await sends.get(key).promise;
      else {
        if (sends.size >= 100) {
          const completed = [...sends].find(([, entry]) => entry.done);
          if (!completed) throw groupError(429, 'Quá nhiều tin nhắn đang gửi');
          sends.delete(completed[0]);
        }
        const entry = { done: false };
        entry.promise = (async () => {
          const senderId = String(user._id);
          const receiver = await User.findById(data.receiverId).select('username profilePicture checkMark lastActive lastOnline');
          if (!receiver) throw groupError(400, 'Người nhận không tồn tại');
          const author = await User.findById(senderId).select('username fullName checkMark profilePicture lastActive lastOnline');
          if (!author) throw groupError(401, 'Người gửi không tồn tại');
          let reply = null;
          if (data.replyTo) {
            reply = await Message.findOne({ _id: data.replyTo, $or: [
              { senderId, receiverId: data.receiverId }, { senderId: data.receiverId, receiverId: senderId },
            ] }).populate('senderId', 'username fullName checkMark profilePicture').populate('receiverId', 'username fullName checkMark profilePicture');
            if (!reply) throw groupError(403, 'Tin nhắn trả lời không thuộc cuộc trò chuyện');
          }
          let mediaUrl = null;
          let mediaProvider = null;
          let mediaStorageKey = null;
          if (data.clientMessageId) {
            const saved = await Message.findOne({senderId,receiverId:data.receiverId,clientMessageId:data.clientMessageId}).select('_id senderId receiverId message mediaUrl mediaType createdAt isRead replyTo').lean();
            if (saved) return {ok:true,message:{...saved,author,tempId:data.tempId}};
          }
          if (data.assetId) {
            const asset = await claimAsset(senderId,'message',data.clientMessageId,data.assetId);
            data.mediaType = asset.type;
            mediaUrl = asset.secure_url;
            mediaProvider = asset.provider;
            mediaStorageKey = asset.storageKey;
          } else if (data.buffer) {
            await fs.mkdir('temp/composer', { recursive: true });
            const path = `temp/composer/${randomUUID()}`;
            try {
              await fs.writeFile(path, data.buffer);
              const upload = { image: uploadImage, video: uploadVideo, audio: uploadAudio }[data.mediaType];
              const uploaded = await upload(path, `messenger/${data.mediaType}`);
              mediaUrl = uploaded.secure_url;
              mediaProvider = uploaded.provider;
              mediaStorageKey = uploaded.storageKey;
              if (!mediaUrl) throw new Error('Upload returned no URL');
            } finally { await fs.unlink(path).catch(() => {}); }
          }
          const message = await sendMessage({ ...data, senderId }, { author, receiver, reply, mediaUrl, mediaProvider, mediaStorageKey });
          if (data.assetId) await attachAssets(senderId,data.clientMessageId,[data.assetId]);
          return { ok: true, message };
        })().catch(error => ({ ok: false, status: error.status || error.uploadStatus || 502, error: error.status || error.uploadStatus ? error.message : 'Gửi tin nhắn thất bại' }));
        sends.set(key, entry);
        result = await entry.promise;
        entry.done = true;
        if (!result.ok) sends.delete(key);
      }
    } catch (error) {
      result = { ok: false, status: error.status || 502, error: error.status ? error.message : 'Gửi tin nhắn thất bại' };
    }
    ack(result);
  });
}
