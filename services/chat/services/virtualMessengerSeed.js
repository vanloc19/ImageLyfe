// Virtual messenger seed: User half comes from @imagelyfe/user, Note half is owned by the chat service.
import mongoose from 'mongoose';
import { User, Note } from '@imagelyfe/db';
import { seedVirtualUsers, collectVirtualCreators } from '@imagelyfe/user';
import { isVirtualUserDoc } from '@imagelyfe/common';

const PERMANENT_NOTE_EXPIRES_AT = new Date('2099-12-31T23:59:59.000Z');
const PERMANENT_NOTE_COUNT = 42;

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

async function runSeed() {
  if (
    mongoose.connection.readyState !== 1 ||
    process.env.NODE_ENV === 'test' ||
    typeof User.bulkWrite !== 'function' ||
    typeof Note.bulkWrite !== 'function'
  ) {
    return;
  }

  await seedVirtualUsers();

  const creators = collectVirtualCreators();
  if (creators.length === 0) return;

  const targetUsernames = creators.slice(0, PERMANENT_NOTE_COUNT).map((c) => c.username);
  const seededNoteUsers = await User.find({ username: { $in: targetUsernames } })
    .select('_id username isFake isVirtual')
    .lean();
  const idByUsername = new Map(seededNoteUsers.filter(isVirtualUserDoc).map((u) => [u.username, u._id]));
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
