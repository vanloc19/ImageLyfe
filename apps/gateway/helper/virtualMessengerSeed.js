import mongoose from 'mongoose';
import User from '../models/user.model.js';
import Note from '../models/note.model.js';
import { VIRTUAL_USERS, getVirtualUserByIdentifier } from './realisticEngagement.js';
import { VIRTUAL_STORY_CREATORS } from './virtualStories.js';

const PERMANENT_NOTE_EXPIRES_AT = new Date('2099-12-31T23:59:59.000Z');
const PERMANENT_NOTE_COUNT = 42;
// Pre-computed bcrypt hash placeholder for virtual accounts (not used for login)
const VIRTUAL_PASSWORD_HASH = '$2b$10$VirtualMessengerSeededAccountOnlyPlaceholderHash';

const PERMANENT_NOTE_TEXTS = [
  'Cà phê sáng tiếp năng lượng ☕✨',
  'Trời hôm nay đẹp quá trời 🌤️',
  'Cuối tuần này đi đâu chơi nhỉ 🤔',
  'Đang chill cùng playlist lo-fi 🎧',
  'Ai đi trà sữa không nè 🧋',
  'Vừa xong deadline, nhẹ cả người 🎉',
  'Nhớ Đà Lạt những ngày mưa 🌲',
  'Hôm nay mood cực kỳ tốt 💖',
  'Tập gym xong thấy tỉnh hẳn 💪',
  'Góc nhỏ bình yên giữa tuần 🌸',
  'Thèm bún đậu mắm tôm quá 🥢',
  'Sống chậm lại một nhịp 🌿',
  'Vừa xem xong bộ phim siêu hay 🎬',
  'Sài Gòn chiều nay kẹt xe nhẹ 🛵',
  'Mỗi ngày một niềm vui nhỏ ✨',
  'Đọc sách và thưởng trà chiều 📚🍵',
  'Hít hà không khí se lạnh 🍂',
  'Lên đồ đi dạo phố thôi nào 👗',
  'Cần lắm một chuyến đi biển 🌊',
  'Nghe nhạc quên hết muộn phiền 🎶',
  'Tối nay ăn gì cho ngon ta 🍜',
  'Bánh ngọt cho ngày thêm dịu dàng 🍰',
  'Chụp vài tấm film lưu kỷ niệm 🎞️',
  'Năng lượng tích cực cho tuần mới 🌷',
  'Cảm ơn vì những điều tử tế 🤍',
  'Ngủ sớm hôm nay… chắc thế 😴',
  'Ai thức khuya điểm danh nào 🌙',
  'Chạy bộ buổi sáng đón nắng ☀️',
  'Mèo nhà mình vừa làm đổ ly nước 🐱',
  'Đang tìm quán cafe mới để ngồi 💻',
  'Mùa này mặc gì cũng thấy xinh 🎀',
  'Một chút bình yên sau giờ làm 🕯️',
  'Hôm nay tự thưởng ly matcha 🍵',
  'Chuyến đi ngẫu hứng bao giờ cũng vui 🚗',
  'Nhắn tin rủ hội bạn đi ăn thôi 👯',
  'Giữ nụ cười luôn rạng rỡ nhé 😊',
  'Khám phá góc phố quen thuộc 📷',
  'Đợi hoàng hôn buông xuống biển 🌅',
  'Âm nhạc là liều thuốc tốt nhất 🎸',
  'Chúc mọi người ngày mới suôn sẻ ✨',
  'Vừa học thêm được điều thú vị 💡',
  'Không gian yên tĩnh thật dễ chịu ☁️',
];

let seedPromise = null;

function collectVirtualCreators() {
  const byUsername = new Map();
  const ordered = [...VIRTUAL_USERS, ...VIRTUAL_STORY_CREATORS];
  for (const creator of ordered) {
    if (!creator?.username || byUsername.has(creator.username)) continue;
    byUsername.set(creator.username, creator);
  }
  return [...byUsername.values()];
}

async function runSeed() {
  if (
    mongoose.connection.readyState !== 1 ||
    process.env.NODE_ENV === 'test' ||
    typeof User.bulkWrite !== 'function' ||
    typeof Note.bulkWrite !== 'function'
  ) {
    return;
  }

  const creators = collectVirtualCreators();
  if (creators.length === 0) return;

  const usernames = creators.map((c) => c.username);
  const existingUsers = await User.find({ username: { $in: usernames } })
    .select('_id username profilePicture fullName checkMark')
    .lean();
  const existingMap = new Map(existingUsers.map((u) => [u.username, u]));

  const now = Date.now();
  const userOps = [];
  for (let idx = 0; idx < creators.length; idx++) {
    const c = creators[idx];
    const existing = existingMap.get(c.username);
    const activeAgoMs = ((idx * 11 + 3) % 180) * 60 * 1000;
    const recentTs = new Date(now - activeAgoMs);

    if (!existing) {
      const emailSlug = c.username.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
      userOps.push({
        updateOne: {
          filter: { username: c.username },
          update: {
            $setOnInsert: {
              username: c.username,
              fullName: c.fullName || c.username,
              email: `${emailSlug}@virtual.ig.local`,
              password: VIRTUAL_PASSWORD_HASH,
              profilePicture: c.profilePicture || '',
              bio: c.bio || '',
              checkMark: Boolean(c.checkMark),
              gender: c.gender === 'women' ? 'female' : 'male',
              lastActive: recentTs,
              lastOnline: recentTs,
            },
          },
          upsert: true,
        },
      });
    } else if (
      (c.profilePicture && existing.profilePicture !== c.profilePicture) ||
      Boolean(c.checkMark) !== Boolean(existing.checkMark)
    ) {
      userOps.push({
        updateOne: {
          filter: { _id: existing._id },
          update: {
            $set: {
              ...(c.profilePicture ? { profilePicture: c.profilePicture } : {}),
              checkMark: Boolean(c.checkMark),
            },
          },
        },
      });
    }
  }

  if (userOps.length > 0) {
    await User.bulkWrite(userOps, { ordered: false }).catch(() => {});
  }

  const targetUsernames = creators.slice(0, PERMANENT_NOTE_COUNT).map((c) => c.username);
  const seededNoteUsers = await User.find({ username: { $in: targetUsernames } })
    .select('_id username')
    .lean();
  const idByUsername = new Map(seededNoteUsers.map((u) => [u.username, u._id]));
  const authorIds = [...idByUsername.values()];

  const existingNotes = await Note.find({ author: { $in: authorIds } })
    .select('author expiresAt')
    .lean();
  const noteByAuthor = new Map(existingNotes.map((n) => [String(n.author), n]));

  const noteOps = [];
  for (let i = 0; i < targetUsernames.length; i++) {
    const uname = targetUsernames[i];
    const authorId = idByUsername.get(uname);
    if (!authorId) continue;
    const content = PERMANENT_NOTE_TEXTS[i % PERMANENT_NOTE_TEXTS.length];
    const currentNote = noteByAuthor.get(String(authorId));
    const currentExpiry = currentNote?.expiresAt ? new Date(currentNote.expiresAt).getTime() : 0;

    if (!currentNote || currentExpiry < PERMANENT_NOTE_EXPIRES_AT.getTime() - 86400000) {
      noteOps.push({
        updateOne: {
          filter: { author: authorId },
          update: {
            $set: {
              audience: 'everyone',
              expiresAt: PERMANENT_NOTE_EXPIRES_AT,
            },
            $setOnInsert: {
              author: authorId,
              content,
            },
          },
          upsert: true,
        },
      });
    }
  }

  if (noteOps.length > 0) {
    await Note.bulkWrite(noteOps, { ordered: false }).catch(() => {});
  }
}

export function ensureVirtualMessengerSeeded() {
  if (
    mongoose.connection.readyState !== 1 ||
    process.env.NODE_ENV === 'test' ||
    typeof User.bulkWrite !== 'function' ||
    typeof Note.bulkWrite !== 'function'
  ) {
    return Promise.resolve();
  }
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

export async function ensureVirtualUserDoc(identifier) {
  if (!identifier || mongoose.connection.readyState !== 1) return null;
  const vUser = getVirtualUserByIdentifier(identifier);
  if (!vUser?.username) return null;

  const existing = await User.findOne({ username: vUser.username });
  if (existing) return existing;

  const safeEmailLocal = vUser.username.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  try {
    return await User.create({
      username: vUser.username,
      fullName: vUser.fullName || vUser.username,
      email: `${safeEmailLocal}@virtual.ig.local`,
      password: VIRTUAL_PASSWORD_HASH,
      profilePicture: vUser.profilePicture || '',
      bio: vUser.bio || '',
      checkMark: Boolean(vUser.checkMark),
      gender: vUser.gender === 'women' ? 'female' : 'male',
      isOnline: false,
      isPrivate: false,
      authType: 'local',
    });
  } catch {
    return await User.findOne({ username: vUser.username });
  }
}
