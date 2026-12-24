import Note from '../models/note.model.js';
import User from '../models/user.model.js';
import Message from '../models/messenger.model.js';
import { getIO } from '../middlewares/socket.middleware.js';
import { ensureVirtualMessengerSeeded } from '../helper/virtualMessengerSeed.js';

const AUTHOR_FIELDS = 'username fullName profilePicture checkMark';
const ALLOWED_AUDIENCES = new Set(['mutual', 'close_friends', 'everyone']);
const NOTE_TTL_MS = 24 * 60 * 60 * 1000;

function serializeNote(doc) {
  if (!doc || !doc.author) return null;
  const author = doc.author;
  return {
    _id: String(doc._id),
    content: doc.content,
    audience: doc.audience || 'mutual',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    expiresAt: doc.expiresAt,
    author: {
      _id: String(author._id),
      username: author.username,
      fullName: author.fullName || '',
      profilePicture: author.profilePicture || '',
      checkMark: Boolean(author.checkMark),
    },
  };
}

export const getNotes = async (req, res) => {
  try {
    await ensureVirtualMessengerSeeded().catch(() => {});
    const userId = String(req.user._id);
    const now = new Date();

    const [currentUser, activeNotes, recentPartners] = await Promise.all([
      User.findById(userId).select('followers following').lean(),
      Note.find({ expiresAt: { $gt: now } })
        .sort({ updatedAt: -1 })
        .populate('author', AUTHOR_FIELDS)
        .lean(),
      Message.aggregate([
        { $match: { $or: [{ senderId: req.user._id }, { receiverId: req.user._id }] } },
        {
          $group: {
            _id: {
              $cond: [{ $eq: ['$senderId', req.user._id] }, '$receiverId', '$senderId'],
            },
          },
        },
      ]),
    ]);

    const followerSet = new Set((currentUser?.followers || []).map(String));
    const followingSet = new Set((currentUser?.following || []).map(String));
    const partnerSet = new Set(recentPartners.map((p) => String(p._id)));

    let ownNote = null;
    const notes = [];

    for (const doc of activeNotes) {
      const serialized = serializeNote(doc);
      if (!serialized) continue;
      const authorId = serialized.author._id;
      if (authorId === userId) {
        ownNote = serialized;
        continue;
      }
      const isMutual = followerSet.has(authorId) && followingSet.has(authorId);
      const isConnected = isMutual || partnerSet.has(authorId);
      if (serialized.audience === 'everyone' || isConnected) {
        notes.push(serialized);
      }
    }

    return res.json({ ownNote, notes });
  } catch (error) {
    console.error('Lỗi khi lấy danh sách ghi chú:', error);
    return res.status(500).json({ message: 'Không thể tải ghi chú' });
  }
};

export const upsertNote = async (req, res) => {
  try {
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!rawContent) {
      return res.status(400).json({ message: 'Nội dung ghi chú không được để trống' });
    }
    if ([...rawContent].length > 60) {
      return res.status(400).json({ message: 'Ghi chú tối đa 60 ký tự' });
    }

    const audience = ALLOWED_AUDIENCES.has(req.body?.audience)
      ? req.body.audience
      : 'mutual';
    const expiresAt = new Date(Date.now() + NOTE_TTL_MS);

    const updated = await Note.findOneAndUpdate(
      { author: req.user._id },
      { $set: { content: rawContent, audience, expiresAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
      .populate('author', AUTHOR_FIELDS)
      .lean();

    const note = serializeNote(updated);

    try {
      getIO().emit('note:updated', { note });
    } catch {
      // Socket may not be initialized in isolated test runs
    }

    return res.status(200).json({ note });
  } catch (error) {
    console.error('Lỗi khi lưu ghi chú:', error);
    return res.status(500).json({ message: 'Không thể chia sẻ ghi chú' });
  }
};

export const deleteNote = async (req, res) => {
  try {
    await Note.findOneAndDelete({ author: req.user._id });
    try {
      getIO().emit('note:deleted', { authorId: String(req.user._id) });
    } catch {
      // Socket optional
    }
    return res.json({ ok: true });
  } catch (error) {
    console.error('Lỗi khi xóa ghi chú:', error);
    return res.status(500).json({ message: 'Không thể xóa ghi chú' });
  }
};
