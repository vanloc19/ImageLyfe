import mongoose from "mongoose";
import { REAL_VIRTUAL_VIDEOS, buildFaceAvatarFromVideoUrl } from "./realVirtualVideos.js";
import { toVirtualPostPublicId, isLegacyVirtualPostId, isPublicVirtualPostIdShape } from "./virtualPostIds.js";
import {
  buildPersonaBio,
  buildIndexedBio,
  buildVirtualCreatedAt,
  buildVirtualCaption,
  buildUniqueCaptionVariant,
  computeVirtualBaseLikes,
  computeVirtualCommentCount,
  buildContextualComment,
  buildContextualReply,
  detectContentTopic,
  normalizeCaptionKey,
  buildVirtualCommentCreatedAt,
  randomNonRoundLikeCount,
} from "./virtualContentQuality.js";

// Deterministic string hash & Mulberry32 PRNG so virtual users, posts, and 100k seed comments stay 100% stable across refreshes
function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr) {
  let a = hashString(String(seedStr)) || 1;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// 60 curated Vietnamese community personas (used for feed posts & small engagement)
const PERSONA_SPECS = [
  { username: "khanhlinh.daily", fullName: "Nguyễn Khánh Linh", gender: "women", checkMark: false, bio: "Cà phê sáng & những góc phố bình yên ☕✨" },
  { username: "minhkhoi.99", fullName: "Trần Minh Khôi", gender: "men", checkMark: false, bio: "Chụp ảnh dạo | Sài Gòn - Đà Lạt 📷" },
  { username: "thaovy.corner", fullName: "Lê Thảo Vy", gender: "women", checkMark: false, bio: "Sống chậm lại một nhịp 🌿" },
  { username: "hoangnam.film", fullName: "Phạm Hoàng Nam", gender: "men", checkMark: false, bio: "35mm & street stories 🎞️" },
  { username: "ngocanh.vibes", fullName: "Vũ Ngọc Ánh", gender: "women", checkMark: false, bio: "Foodie & travel addict 🍜✈️" },
  { username: "quocbao.dev", fullName: "Đặng Quốc Bảo", gender: "men", checkMark: false, bio: "Code, coffee and weekend rides 💻🏍️" },
  { username: "maiphuong_04", fullName: "Bùi Mai Phương", gender: "women", checkMark: false, bio: "Bookstore & matcha lover 🍵📚" },
  { username: "tuananh.nguyen", fullName: "Nguyễn Tuấn Anh", gender: "men", checkMark: false, bio: "Hà Nội mùa thu đẹp nhất 🍂" },
  { username: "hathu.studio", fullName: "Đỗ Hà Thu", gender: "women", checkMark: true, bio: "Visual designer & lifestyle ✨" },
  { username: "giabao_tran", fullName: "Trần Gia Bảo", gender: "men", checkMark: false, bio: "Chạy bộ mỗi sáng 🏃‍♂️" },
  { username: "myduyen.21", fullName: "Hồ Mỹ Duyên", gender: "women", checkMark: false, bio: "Nắng gió biển xanh 🌊" },
  { username: "ducmanh.le", fullName: "Lê Đức Mạnh", gender: "men", checkMark: false, bio: "Minimalist living." },
  { username: "baotram.art", fullName: "Ngô Bảo Trâm", gender: "women", checkMark: false, bio: "Sketchbook & rainy days 🎨" },
  { username: "thanhdat_pt", fullName: "Dương Thanh Đạt", gender: "men", checkMark: false, bio: "Gym • Nutrition • Consistency 💪" },
  { username: "yennhi.pham", fullName: "Phạm Yến Nhi", gender: "women", checkMark: false, bio: "Mỗi ngày một niềm vui nhỏ 🌸" },
  { username: "hoangphuc.sg", fullName: "Lý Hoàng Phúc", gender: "men", checkMark: false, bio: "Sài Gòn không vội." },
  { username: "kimngan_diary", fullName: "Mai Kim Ngân", gender: "women", checkMark: false, bio: "Skincare & cozy home 🕯️" },
  { username: "vietanh.ho", fullName: "Hồ Việt Anh", gender: "men", checkMark: false, bio: "Acoustic guitar & late nights 🎸" },
  { username: "lanphuong.98", fullName: "Trương Lan Phương", gender: "women", checkMark: false, bio: "Tìm kiếm những quán cafe mới ☕" },
  { username: "nhatminh.vo", fullName: "Võ Nhật Minh", gender: "men", checkMark: false, bio: "Tech & photography 📸" },
  { username: "phuongthao.2k", fullName: "Cao Phương Thảo", gender: "women", checkMark: false, bio: "Sunshine on my mind ☀️" },
  { username: "trungduc_bui", fullName: "Bùi Trung Đức", gender: "men", checkMark: false, bio: "Du lịch bụi khắp Việt Nam 🗺️" },
  { username: "thanhhuyen.hn", fullName: "Đinh Thanh Huyền", gender: "women", checkMark: false, bio: "Baking & flowers 🧁🌷" },
  { username: "huyhoang_k", fullName: "Phan Huy Hoàng", gender: "men", checkMark: false, bio: "Coffee first, talk later." },
  { username: "minhthu.notes", fullName: "Nguyễn Minh Thư", gender: "women", checkMark: false, bio: "Lưu giữ thanh xuân 📷" },
  { username: "quanghuy.01", fullName: "Trần Quang Huy", gender: "men", checkMark: false, bio: "UI/UX & motion ✨" },
  { username: "tuyetnhi_le", fullName: "Lê Tuyết Nhi", gender: "women", checkMark: false, bio: "Đà Lạt trong tim 🌲" },
  { username: "khangduy.vu", fullName: "Vũ Khang Duy", gender: "men", checkMark: false, bio: "Football & sneakers ⚽👟" },
  { username: "ngocdiep.97", fullName: "Hoàng Ngọc Diệp", gender: "women", checkMark: false, bio: "Tự do và bình yên ☁️" },
  { username: "phuocthinh.do", fullName: "Đỗ Phước Thịnh", gender: "men", checkMark: false, bio: "Music producer 🎧" },
  { username: "diemmy.travel", fullName: "Huỳnh Diễm My", gender: "women", checkMark: false, bio: "Check-in mọi cung đường 🚗" },
  { username: "anhkiet_96", fullName: "Ngô Anh Kiệt", gender: "men", checkMark: false, bio: "Architecture & light 🏛️" },
  { username: "kieuoanh.vn", fullName: "Đặng Kiều Oanh", gender: "women", checkMark: false, bio: "Yêu bếp & mèo 🐱" },
  { username: "tanphat.nguyen", fullName: "Nguyễn Tấn Phát", gender: "men", checkMark: false, bio: "Keep moving forward." },
  { username: "linhchi.02", fullName: "Phạm Linh Chi", gender: "women", checkMark: false, bio: "Pastel skies & iced latte 🧋" },
  { username: "hoanglong_b", fullName: "Trần Hoàng Long", gender: "men", checkMark: false, bio: "Camping & mountains ⛰️" },
  { username: "bichngoc.99", fullName: "Võ Bích Ngọc", gender: "women", checkMark: false, bio: "Đọc sách và viết lách ✍️" },
  { username: "minhquan.dn", fullName: "Lê Minh Quân", gender: "men", checkMark: false, bio: "Đà Nẵng đáng sống 🌊" },
  { username: "thuhien_c", fullName: "Cao Thu Hiền", gender: "women", checkMark: false, bio: "Healthy & happy 🥗" },
  { username: "tiendung.95", fullName: "Nguyễn Tiến Dũng", gender: "men", checkMark: false, bio: "Classic cars & espresso ☕" },
  { username: "khanhvy.ly", fullName: "Lý Khánh Vy", gender: "women", checkMark: false, bio: "Weekend mood ✨" },
  { username: "giakhanh_p", fullName: "Phan Gia Khánh", gender: "men", checkMark: false, bio: "Film maker in progress 🎬" },
  { username: "quynhnhu.03", fullName: "Trương Quỳnh Như", gender: "women", checkMark: false, bio: "Chụp ảnh film 🎞️" },
  { username: "duythanh.hn", fullName: "Mai Duy Thành", gender: "men", checkMark: false, bio: "Hà Nội phố cổ." },
  { username: "hongnhung_24", fullName: "Đỗ Hồng Nhung", gender: "women", checkMark: false, bio: "Sunset chaser 🌅" },
  { username: "trungkien.le", fullName: "Lê Trung Kiên", gender: "men", checkMark: false, bio: "Product & design 🛠️" },
  { username: "vananh.studio", fullName: "Nguyễn Vân Anh", gender: "women", checkMark: true, bio: "Photographer & creative director 📸" },
  { username: "hoangson_t", fullName: "Trần Hoàng Sơn", gender: "men", checkMark: false, bio: "Night runner 🌃" },
  { username: "thaonhi.88", fullName: "Bùi Thảo Nhi", gender: "women", checkMark: false, bio: "Gia đình & những chuyến đi ❤️" },
  { username: "ducthinh.vu", fullName: "Vũ Đức Thịnh", gender: "men", checkMark: false, bio: "Sống hết mình mỗi ngày." },
  { username: "myhanh.99", fullName: "Phạm Mỹ Hạnh", gender: "women", checkMark: false, bio: "Bánh ngọt và trà chiều 🍰" },
  { username: "hoangkhang_n", fullName: "Nguyễn Hoàng Khang", gender: "men", checkMark: false, bio: "Đơn giản là hạnh phúc." },
  { username: "thanhthuy.00", fullName: "Hồ Thanh Thủy", gender: "women", checkMark: false, bio: "Ocean breeze 🐚" },
  { username: "minhthuan.sg", fullName: "Đặng Minh Thuận", gender: "men", checkMark: false, bio: "Streetwear & sneakers 👟" },
  { username: "camtu.tran", fullName: "Trần Cẩm Tú", gender: "women", checkMark: true, bio: "Hoa cỏ mùa xuân 🌼" },
  { username: "xuanbach_97", fullName: "Lê Xuân Bách", gender: "men", checkMark: false, bio: "Cycling & nature 🚴" },
  { username: "ngoclan.01", fullName: "Hoàng Ngọc Lan", gender: "women", checkMark: false, bio: "Tận hưởng từng khoảnh khắc ✨" },
  { username: "phuongnam.ho", fullName: "Hồ Phương Nam", gender: "men", checkMark: false, bio: "Mê xê dịch 🧭" },
  { username: "trucquynh_v", fullName: "Võ Trúc Quỳnh", gender: "women", checkMark: false, bio: "Lo-fi & chill 🎶" },
  { username: "baolong.dn", fullName: "Ngô Bảo Long", gender: "men", checkMark: false, bio: "Bình minh trên biển 🌅" },
];

export const STORY_FEATURED_WOMEN_COUNT = 36;
export const STORY_VIDEO_START_INDEX = STORY_FEATURED_WOMEN_COUNT; // 36..71 (36 exclusive Story videos)
export const HIGHLIGHT_VIDEO_START_INDEX = STORY_FEATURED_WOMEN_COUNT * 2; // 72..107 (36 exclusive Highlight videos)
export const EXTRA_REEL_VIDEO_START_INDEX = STORY_FEATURED_WOMEN_COUNT * 3; // 108..end (exclusive Reels/Posts)

let virtualWomenSeq = 0;
export const VIRTUAL_USERS = PERSONA_SPECS.map((spec, idx) => {
  const num = String(idx + 1).padStart(2, "0");
  const portraitIdx = (idx % 68) + 1;
  let profilePicture = `https://randomuser.me/api/portraits/${spec.gender}/${portraitIdx}.jpg`;
  let primaryRealVideoIndex = null;
  let storyRealVideoIndex = null;
  let highlightRealVideoIndex = null;
  if (spec.gender === "women" && REAL_VIRTUAL_VIDEOS.length > 0) {
    const seq = virtualWomenSeq++;
    if (seq < STORY_FEATURED_WOMEN_COUNT && seq < REAL_VIRTUAL_VIDEOS.length) {
      primaryRealVideoIndex = seq;
      profilePicture =
        REAL_VIRTUAL_VIDEOS[primaryRealVideoIndex].avatarUrl ||
        buildFaceAvatarFromVideoUrl(REAL_VIRTUAL_VIDEOS[primaryRealVideoIndex].url, 2);
      if (STORY_VIDEO_START_INDEX + seq < REAL_VIRTUAL_VIDEOS.length) {
        storyRealVideoIndex = STORY_VIDEO_START_INDEX + seq;
      }
      if (HIGHLIGHT_VIDEO_START_INDEX + seq < REAL_VIRTUAL_VIDEOS.length) {
        highlightRealVideoIndex = HIGHLIGHT_VIDEO_START_INDEX + seq;
      }
    }
  }
  return {
    _id: `vuser_${num}`,
    id: `vuser_${num}`,
    username: spec.username,
    fullName: spec.fullName,
    gender: spec.gender,
    profilePicture,
    primaryRealVideoIndex,
    storyRealVideoIndex,
    highlightRealVideoIndex,
    bio: buildPersonaBio({ _id: `vuser_${num}`, username: spec.username, bio: spec.bio }),
    checkMark: spec.checkMark,
    isVerified: spec.checkMark,
    isFake: true,
    isVirtual: true,
  };
});

// Extended 2,400 deterministic realistic Vietnamese community accounts for high-volume comment threads
const SURNAMES = [
  { text: "Nguyễn", slug: "nguyen" },
  { text: "Trần", slug: "tran" },
  { text: "Lê", slug: "le" },
  { text: "Phạm", slug: "pham" },
  { text: "Huỳnh", slug: "huynh" },
  { text: "Hoàng", slug: "hoang" },
  { text: "Phan", slug: "phan" },
  { text: "Vũ", slug: "vu" },
  { text: "Võ", slug: "vo" },
  { text: "Đặng", slug: "dang" },
  { text: "Bùi", slug: "bui" },
  { text: "Đỗ", slug: "do" },
  { text: "Hồ", slug: "ho" },
  { text: "Ngô", slug: "ngo" },
  { text: "Dương", slug: "duong" },
  { text: "Lý", slug: "ly" },
];

const WOMEN_GIVEN = [
  { text: "Khánh Linh", slug: "khanhlinh" },
  { text: "Thảo Vy", slug: "thaovy" },
  { text: "Ngọc Ánh", slug: "ngocanh" },
  { text: "Mai Phương", slug: "maiphuong" },
  { text: "Hà Thu", slug: "hathu" },
  { text: "Mỹ Duyên", slug: "myduyen" },
  { text: "Bảo Trâm", slug: "baotram" },
  { text: "Yến Nhi", slug: "yennhi" },
  { text: "Kim Ngân", slug: "kimngan" },
  { text: "Lan Phương", slug: "lanphuong" },
  { text: "Phương Thảo", slug: "phuongthao" },
  { text: "Thanh Huyền", slug: "thanhhuyen" },
  { text: "Minh Thư", slug: "minhthu" },
  { text: "Tuyết Nhi", slug: "tuyetnhi" },
  { text: "Ngọc Diệp", slug: "ngocdiep" },
  { text: "Diễm My", slug: "diemmy" },
  { text: "Kiều Oanh", slug: "kieuoanh" },
  { text: "Linh Chi", slug: "linhchi" },
  { text: "Bích Ngọc", slug: "bichngoc" },
  { text: "Thu Hiền", slug: "thuhien" },
  { text: "Khánh Vy", slug: "khanhvy" },
  { text: "Quỳnh Như", slug: "quynhnhu" },
  { text: "Hồng Nhung", slug: "hongnhung" },
  { text: "Vân Anh", slug: "vananh" },
  { text: "Thảo Nhi", slug: "thaonhi" },
  { text: "Mỹ Hạnh", slug: "myhanh" },
  { text: "Thanh Thủy", slug: "thanhthuy" },
  { text: "Cẩm Tú", slug: "camtu" },
  { text: "Ngọc Lan", slug: "ngoclan" },
  { text: "Trúc Quỳnh", slug: "trucquynh" },
];

const MEN_GIVEN = [
  { text: "Minh Khôi", slug: "minhkhoi" },
  { text: "Hoàng Nam", slug: "hoangnam" },
  { text: "Quốc Bảo", slug: "quocbao" },
  { text: "Tuấn Anh", slug: "tuananh" },
  { text: "Gia Bảo", slug: "giabao" },
  { text: "Đức Mạnh", slug: "ducmanh" },
  { text: "Thành Đạt", slug: "thanhdat" },
  { text: "Hoàng Phúc", slug: "hoangphuc" },
  { text: "Việt Anh", slug: "vietanh" },
  { text: "Nhật Minh", slug: "nhatminh" },
  { text: "Trung Đức", slug: "trungduc" },
  { text: "Huy Hoàng", slug: "huyhoang" },
  { text: "Quang Huy", slug: "quanghuy" },
  { text: "Khang Duy", slug: "khangduy" },
  { text: "Phước Thịnh", slug: "phuocthinh" },
  { text: "Anh Kiệt", slug: "anhkiet" },
  { text: "Tấn Phát", slug: "tanphat" },
  { text: "Hoàng Long", slug: "hoanglong" },
  { text: "Minh Quân", slug: "minhquan" },
  { text: "Tiến Dũng", slug: "tiendung" },
  { text: "Gia Khánh", slug: "giakhanh" },
  { text: "Duy Thành", slug: "duythanh" },
  { text: "Trung Kiên", slug: "trungkien" },
  { text: "Hoàng Sơn", slug: "hoangson" },
  { text: "Đức Thịnh", slug: "ducthinh" },
  { text: "Hoàng Khang", slug: "hoangkhang" },
  { text: "Minh Thuận", slug: "minhthuan" },
  { text: "Xuân Bách", slug: "xuanbach" },
  { text: "Phương Nam", slug: "phuongnam" },
  { text: "Bảo Long", slug: "baolong" },
];

const HANDLE_SUFFIXES = [
  ".daily",
  "_sg",
  ".hn",
  ".99",
  "_01",
  ".02",
  ".2k3",
  "_dn",
  ".vibes",
  ".art",
  ".98",
  "_04",
  ".official",
  ".notes",
  "_97",
  ".2k",
  "_96",
  ".vn",
  "_00",
  ".95",
];

const EXTENDED_BIOS = [
  "Sống trọn từng khoảnh khắc ✨",
  "Coffee & quiet mornings ☕",
  "Photography | Travel | Music 📷🎶",
  "Đang tìm kiếm những điều tích cực 🌿",
  "Work hard, stay humble.",
  "Yêu cái đẹp & sự tử tế ❤️",
  "Sài Gòn - Hà Nội ✈️",
  "Keep it simple.",
  "Lưu lại vài mẩu chuyện nhỏ 📝",
  "Cuối tuần thích đi loanh quanh 🚲",
];

const EXTENDED_USER_COUNT = 2400;
const usedHandleSet = new Set(VIRTUAL_USERS.map((u) => u.username.toLowerCase()));

let extendedWomenSeq = virtualWomenSeq; // continues from 30
let extraReelCursor = EXTRA_REEL_VIDEO_START_INDEX; // starts at 108

export const EXTENDED_USERS = Array.from({ length: EXTENDED_USER_COUNT }, (_, idx) => {
  const num = String(idx + 1).padStart(4, "0");
  const isWomen = idx % 2 === 0;
  const givenPool = isWomen ? WOMEN_GIVEN : MEN_GIVEN;
  const surname = SURNAMES[(idx * 7 + 3) % SURNAMES.length];
  const given = givenPool[(idx * 13 + Math.floor(idx / 11)) % givenPool.length];
  const suffix = HANDLE_SUFFIXES[(idx * 5 + Math.floor(idx / 29)) % HANDLE_SUFFIXES.length];

  const baseHandle =
    idx % 3 === 0
      ? `${given.slug}${suffix}`
      : idx % 3 === 1
      ? `${given.slug}.${surname.slug}`
      : `${surname.slug}_${given.slug}${suffix.replace(".", "")}`;

  let username = baseHandle;
  let dup = 2;
  while (usedHandleSet.has(username.toLowerCase())) {
    username = `${baseHandle}${dup}`;
    dup++;
  }
  usedHandleSet.add(username.toLowerCase());

  const portraitIdx = (idx % 95) + 1;
  const gender = isWomen ? "women" : "men";
  let primaryRealVideoIndex = null;
  let storyRealVideoIndex = null;
  let highlightRealVideoIndex = null;
  let profilePicture = `https://randomuser.me/api/portraits/${gender}/${portraitIdx}.jpg`;

  if (isWomen && REAL_VIRTUAL_VIDEOS.length > 0) {
    if (extendedWomenSeq < STORY_FEATURED_WOMEN_COUNT) {
      const seq = extendedWomenSeq++;
      if (seq < REAL_VIRTUAL_VIDEOS.length) {
        primaryRealVideoIndex = seq;
        profilePicture =
          REAL_VIRTUAL_VIDEOS[primaryRealVideoIndex].avatarUrl ||
          buildFaceAvatarFromVideoUrl(REAL_VIRTUAL_VIDEOS[primaryRealVideoIndex].url, 2);
      }
      if (STORY_VIDEO_START_INDEX + seq < REAL_VIRTUAL_VIDEOS.length) {
        storyRealVideoIndex = STORY_VIDEO_START_INDEX + seq;
      }
      if (HIGHLIGHT_VIDEO_START_INDEX + seq < REAL_VIRTUAL_VIDEOS.length) {
        highlightRealVideoIndex = HIGHLIGHT_VIDEO_START_INDEX + seq;
      }
    } else if (extraReelCursor < REAL_VIRTUAL_VIDEOS.length) {
      primaryRealVideoIndex = extraReelCursor++;
      profilePicture =
        REAL_VIRTUAL_VIDEOS[primaryRealVideoIndex].avatarUrl ||
        buildFaceAvatarFromVideoUrl(REAL_VIRTUAL_VIDEOS[primaryRealVideoIndex].url, 2);
    }
  }

  return {
    _id: `vuser_e${num}`,
    id: `vuser_e${num}`,
    username,
    fullName: `${surname.text} ${given.text}`,
    gender,
    profilePicture,
    primaryRealVideoIndex,
    storyRealVideoIndex,
    highlightRealVideoIndex,
    bio: buildIndexedBio(idx, `vuser_e${num}`),
    checkMark: idx % 97 === 0,
    isVerified: idx % 97 === 0,
    isFake: true,
    isVirtual: true,
  };
});

export const ALL_COMMENTERS = [...VIRTUAL_USERS, ...EXTENDED_USERS];

const ALL_VIRTUAL_USERS_BY_KEY = new Map();
for (const u of ALL_COMMENTERS) {
  ALL_VIRTUAL_USERS_BY_KEY.set(u._id.toLowerCase(), u);
  ALL_VIRTUAL_USERS_BY_KEY.set(u.username.toLowerCase(), u);
}

// 38 verified CORS-safe (200 | video/mp4 | Access-Control-Allow-Origin: *) 720p MP4 clips
const VERIFIED_VIDEO_POOL = [
  { url: "https://assets.mixkit.co/videos/41573/41573-720.mp4", topic: "lifestyle", caption: "Một đoạn clip ngắn lưu lại khoảnh khắc cuối tuần 🔥🎬" },
  { url: "https://assets.mixkit.co/videos/42929/42929-720.mp4", topic: "travel", caption: "Trốn phố vài ngày để nạp lại năng lượng 🏔️✨" },
  { url: "https://assets.mixkit.co/videos/34563/34563-720.mp4", topic: "nature", caption: "Góc quay cực chill giữa thiên nhiên trong lành 🌿🎥" },
  { url: "https://assets.mixkit.co/videos/4006/4006-720.mp4", topic: "travel", caption: "Sóng biển rì rào nghe xong là muốn xách ba lô đi liền 🌊☀️" },
  { url: "https://assets.mixkit.co/videos/4640/4640-720.mp4", topic: "coffee", caption: "Cà phê sáng chuẩn gu, khởi đầu ngày mới đầy năng lượng ☕✨" },
  { url: "https://assets.mixkit.co/videos/52035/52035-720.mp4", topic: "lifestyle", caption: "Năng lượng tích cực cho một ngày thật rực rỡ 💫" },
  { url: "https://assets.mixkit.co/videos/39784/39784-720.mp4", topic: "travel", caption: "Đường phố lên đèn đẹp như thước phim điện ảnh 🌃🎞️" },
  { url: "https://assets.mixkit.co/videos/43288/43288-720.mp4", topic: "lifestyle", caption: "Lưu giữ vài giây bình yên giữa nhịp sống hối hả 🎶" },
  { url: "https://assets.mixkit.co/videos/4078/4078-720.mp4", topic: "nature", caption: "Hoàng hôn nhuộm vàng cả bầu trời chiều nay 🌅" },
  { url: "https://assets.mixkit.co/videos/1193/1193-720.mp4", topic: "nature", caption: "Tiếng mưa rơi ngoài hiên cùng bản nhạc lo-fi 🌧️🎧" },
  { url: "https://assets.mixkit.co/videos/1222/1222-720.mp4", topic: "travel", caption: "Lái xe dọc cung đường ven biển đẹp mê hồn 🚗🌊" },
  { url: "https://assets.mixkit.co/videos/41534/41534-720.mp4", topic: "lifestyle", caption: "Outfit hôm nay có đủ điểm 10 không cả nhà ✨👗" },
  { url: "https://assets.mixkit.co/videos/44564/44564-720.mp4", topic: "work", caption: "Một ngày làm việc đầy cảm hứng tại góc nhỏ quen thuộc 💻☕" },
  { url: "https://assets.mixkit.co/videos/49936/49936-720.mp4", topic: "lifestyle", caption: "Mood cuối tuần nhẹ nhàng không vội vã 🌿💛" },
  { url: "https://assets.mixkit.co/videos/23295/23295-720.mp4", topic: "coffee", caption: "Nghệ thuật rót latte sáng sớm đẹp không nỡ uống ☕🎨" },
  { url: "https://assets.mixkit.co/videos/32960/32960-720.mp4", topic: "travel", caption: "Những chuyến đi luôn mang lại cảm giác tự do nhất ✈️🗺️" },
  { url: "https://assets.mixkit.co/videos/42702/42702-720.mp4", topic: "lifestyle", caption: "Thước phim ngắn ghi lại nụ cười ngày nắng đẹp ☀️😊" },
  { url: "https://assets.mixkit.co/videos/34487/34487-720.mp4", topic: "nature", caption: "Đứng giữa núi đồi nghe gió thổi mát rượi ⛰️🍃" },
  { url: "https://assets.mixkit.co/videos/4075/4075-720.mp4", topic: "travel", caption: "Ánh đèn thành phố về đêm nhìn mãi không chán 🌆✨" },
  { url: "https://assets.mixkit.co/videos/41572/41572-720.mp4", topic: "lifestyle", caption: "Chút vibe điện ảnh cho buổi chiều lộng gió 🎞️" },
  { url: "https://assets.mixkit.co/videos/41575/41575-720.mp4", topic: "lifestyle", caption: "Hôm nay đi đâu chơi đây mọi người ơi? 🙌🔥" },
  { url: "https://assets.mixkit.co/videos/42926/42926-720.mp4", topic: "travel", caption: "Mây trôi lững lờ trên đỉnh núi sáng sớm ☁️🏔️" },
  { url: "https://assets.mixkit.co/videos/42930/42930-720.mp4", topic: "nature", caption: "Sắc xanh của rừng cây làm dịu mọi mệt mỏi 🌲💚" },
  { url: "https://assets.mixkit.co/videos/34562/34562-720.mp4", topic: "travel", caption: "Khám phá một góc nhỏ mới toanh cực xinh 📍✨" },
  { url: "https://assets.mixkit.co/videos/4356/4356-720.mp4", topic: "coffee", caption: "Góc quán cafe nhạc Acoustic siêu ấm cúng 🎸☕" },
  { url: "https://assets.mixkit.co/videos/44563/44563-720.mp4", topic: "work", caption: "Tập trung hết tốc lực cho dự án tuần này 🔥💻" },
  { url: "https://assets.mixkit.co/videos/44566/44566-720.mp4", topic: "work", caption: "Góc setup tối giản nhưng làm việc cực kỳ hiệu quả ⚡" },
  { url: "https://assets.mixkit.co/videos/49934/49934-720.mp4", topic: "lifestyle", caption: "Chiều tà dạo bước trên con phố quen thuộc 🚶‍♂️🌇" },
  { url: "https://assets.mixkit.co/videos/39783/39783-720.mp4", topic: "travel", caption: "Không khí đêm nay thật sự quá tuyệt vời 🌃💫" },
  { url: "https://assets.mixkit.co/videos/41532/41532-720.mp4", topic: "lifestyle", caption: "Thêm chút nhạc cho thước phim thêm cuốn 🎵🔥" },
  { url: "https://assets.mixkit.co/videos/52034/52034-720.mp4", topic: "lifestyle", caption: "Tận hưởng từng giây phút đáng nhớ bên bạn bè 🫶✨" },
  { url: "https://assets.mixkit.co/videos/4641/4641-720.mp4", topic: "coffee", caption: "Hương cà phê rang xay thơm lừng cả buổi sáng ☕🌿" },
  { url: "https://assets.mixkit.co/videos/4005/4005-720.mp4", topic: "travel", caption: "Bình minh trên biển đẹp không thốt nên lời 🌅🌊" },
  { url: "https://assets.mixkit.co/videos/1221/1221-720.mp4", topic: "travel", caption: "Hành trình vạn dặm bắt đầu từ một chuyến đi ngẫu hứng 🚙💨" },
  { url: "https://assets.mixkit.co/videos/1192/1192-720.mp4", topic: "nature", caption: "Cơn mưa bất chợt làm phố xá dịu mát hẳn 🌧️✨" },
  { url: "https://assets.mixkit.co/videos/23294/23294-720.mp4", topic: "coffee", caption: "Bữa sáng nhẹ nhàng cùng tách cappuccino béo ngậy 🥐☕" },
  { url: "https://assets.mixkit.co/videos/32961/32961-720.mp4", topic: "travel", caption: "Mỗi vùng đất đi qua đều để lại một kỷ niệm khó quên 📸🌍" },
  { url: "https://assets.mixkit.co/videos/43287/43287-720.mp4", topic: "lifestyle", caption: "Slow motion một khoảnh khắc đẹp đến nao lòng 🎬💙" },
];

const EXTRA_PHOTO_POOL = [
  { topic: "travel", fileUrl: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1080&q=80", caption: "Nắng vàng biển xanh, chỉ muốn ở lại đây mãi 🌊☀️" },
  { topic: "coffee", fileUrl: "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=1080&q=80", caption: "Quán quen góc cũ, ly bạc xỉu vẫn ngon như ngày đầu ☕💛" },
  { topic: "lifestyle", fileUrl: "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=1080&q=80", caption: "Cuối tuần xuống phố chụp vài tấm ảnh kỷ niệm 📸✨" },
  { topic: "travel", fileUrl: "https://images.unsplash.com/photo-1488085061387-422e29b40080?auto=format&fit=crop&w=1080&q=80", caption: "Lại chuẩn bị cho một chuyến bay mới ✈️🌍" },
  { topic: "lifestyle", fileUrl: "https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?auto=format&fit=crop&w=1080&q=80", caption: "Ăn ngon mặc đẹp là cách yêu bản thân đơn giản nhất 🥗😋" },
  { topic: "nature", fileUrl: "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?auto=format&fit=crop&w=1080&q=80", caption: "Cánh đồng xanh mướt dưới ánh nắng chiều 🌾🌅" },
  { topic: "work", fileUrl: "https://images.unsplash.com/photo-1499750310107-5fef28a66643?auto=format&fit=crop&w=1080&q=80", caption: "Sổ tay, cà phê và kế hoạch cho tháng mới 📓☕" },
  { topic: "travel", fileUrl: "https://images.unsplash.com/photo-1518548419970-58e3b4079ab2?auto=format&fit=crop&w=1080&q=80", caption: "Bình minh nhuộm hồng chân trời, dậy sớm hoàn toàn xứng đáng 🌸" },
  { topic: "lifestyle", fileUrl: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=1080&q=80", caption: "Thử một phong cách mới cho ngày đầu tuần 🔥👟" },
  { topic: "coffee", fileUrl: "https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=1080&q=80", caption: "Espresso đậm đà cứu rỗi buổi chiều buồn ngủ ⚡☕" },
  { topic: "nature", fileUrl: "https://images.unsplash.com/photo-1433086966358-54859d0ed716?auto=format&fit=crop&w=1080&q=80", caption: "Thác nước mát rượi giữa rừng xanh sâu thẳm 💧🌲" },
  { topic: "lifestyle", fileUrl: "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=1080&q=80", caption: "Hội bạn thân tụ tập làm tiệc pizza tối thứ 6 🍕🎉" },
  { topic: "travel", fileUrl: "https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1080&q=80", caption: "Một góc thành phố cổ kính đầy chất thơ 🏛️✨" },
  { topic: "work", fileUrl: "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1080&q=80", caption: "Cùng nhau xây dựng những điều thật ý nghĩa 💡🚀" },
  { topic: "nature", fileUrl: "https://images.unsplash.com/photo-1505142468610-359e7d316be0?auto=format&fit=crop&w=1080&q=80", caption: "Đứng trước biển lớn thấy lòng nhẹ tênh 🌊💙" },
  { topic: "lifestyle", fileUrl: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1080&q=80", caption: "Chút tối giản tinh tế cho ngày bận rộn ⌚✨" },
];

const VIRTUAL_POST_SPECS = [
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1080&q=80", caption: "Sáng sớm ở thung lũng, không khí trong lành đến lạ 🌿⛰️", baseLikes: 184, daysAgo: 1 },
  { topic: "coffee", type: "image", fileUrl: "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1080&q=80", caption: "Cà phê sáng nhẹ nhàng trước khi bắt đầu tuần mới ☕", baseLikes: 92, daysAgo: 1.5 },
  { topic: "nature", type: "image", fileUrl: "https://images.unsplash.com/photo-1465101046530-73398c7f28ca?auto=format&fit=crop&w=1080&q=80", caption: "Đêm đầy sao trên đỉnh đồi, nhìn lên bầu trời thấy mọi muộn phiền tan biến ✨🌌", baseLikes: 245, daysAgo: 2 },
  { topic: "lifestyle", type: "video", fileUrl: "https://assets.mixkit.co/videos/41573/41573-720.mp4", caption: "Một đoạn clip ngắn lưu lại khoảnh khắc cuối tuần 🔥🎬", baseLikes: 156, daysAgo: 2.3 },
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=1080&q=80", caption: "Hoàng hôn hôm nay đẹp quá mọi người ơi 🌅", baseLikes: 138, daysAgo: 2.7 },
  { topic: "work", type: "image", fileUrl: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1080&q=80", caption: "Góc làm việc nhỏ nhưng đầy cảm hứng ngày mưa 💻🌧️", baseLikes: 112, daysAgo: 3 },
  { topic: "coffee", type: "image", fileUrl: "https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1080&q=80", caption: "Tìm được quán quen mới ngay góc phố, nhạc hay mà đồ uống cũng ổn áp lắm 🧋", baseLikes: 76, daysAgo: 3.4 },
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1080&q=80", caption: "Chèo thuyền giữa mặt hồ phẳng lặng, chỉ muốn thời gian trôi chậm lại 🚣‍♂️", baseLikes: 214, daysAgo: 4 },
  { topic: "lifestyle", type: "image", fileUrl: "https://images.unsplash.com/photo-1519125323398-675f0ddb6308?auto=format&fit=crop&w=1080&q=80", caption: "Cuộc sống là những chuyến đi, cứ đi rồi sẽ đến 🚗💨", baseLikes: 129, daysAgo: 4.5 },
  { topic: "nature", type: "image", fileUrl: "https://images.pexels.com/photos/210186/pexels-photo-210186.jpeg?auto=compress&cs=tinysrgb&w=1080", caption: "Tiếng suối chảy róc rách nghe thật sự thư giãn 🌊🌿", baseLikes: 165, daysAgo: 5 },
  { topic: "lifestyle", type: "image", fileUrl: "https://images.unsplash.com/photo-1519985176271-adb1088fa94c?auto=format&fit=crop&w=1080&q=80", caption: "Chiều nay trời nhẹ lên cao, rủ hội bạn đi dạo phố 📸", baseLikes: 88, daysAgo: 5.5 },
  { topic: "coffee", type: "image", fileUrl: "https://images.unsplash.com/photo-1442512595331-e89e73853f31?auto=format&fit=crop&w=1080&q=80", caption: "Chút nắng chiều xuyên qua ô cửa sổ quán quen ☀️☕", baseLikes: 103, daysAgo: 6 },
  { topic: "travel", type: "video", fileUrl: "https://assets.mixkit.co/videos/42929/42929-720.mp4", caption: "Trốn phố vài ngày để nạp lại năng lượng 🏔️✨", baseLikes: 194, daysAgo: 6.4 },
  { topic: "nature", type: "image", fileUrl: "https://images.pexels.com/photos/34950/pexels-photo.jpg?auto=compress&cs=tinysrgb&w=1080", caption: "Con đường lá xanh mát rượi sau cơn mưa đầu hạ 🌳", baseLikes: 147, daysAgo: 7 },
  { topic: "work", type: "image", fileUrl: "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=1080&q=80", caption: "Chạy deadline xuyên tối nhưng vẫn chill cùng playlist quen thuộc 🎧", baseLikes: 64, daysAgo: 7.3 },
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1080&q=80", caption: "Vitamin Sea cho những ngày đầu hè 🌊🐚", baseLikes: 231, daysAgo: 8 },
  { topic: "lifestyle", type: "image", fileUrl: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1080&q=80", caption: "Cuối tuần tự thưởng cho bản thân một bữa thật ngon 🍽️😋", baseLikes: 173, daysAgo: 8.5 },
  { topic: "nature", type: "image", fileUrl: "https://images.pexels.com/photos/355465/pexels-photo-355465.jpeg?auto=compress&cs=tinysrgb&w=1080", caption: "Bầu trời đêm tím biếc, đẹp như một bức tranh 🎨", baseLikes: 189, daysAgo: 9 },
  { topic: "coffee", type: "image", fileUrl: "https://images.unsplash.com/photo-1511920170033-f8396924c348?auto=format&fit=crop&w=1080&q=80", caption: "Một ly latte ấm cho buổi sáng se lạnh 🧣☕", baseLikes: 95, daysAgo: 9.4 },
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1080&q=80", caption: "Đứng giữa núi rừng mới thấy mình nhỏ bé đến nhường nào 🌲🌄", baseLikes: 268, daysAgo: 10 },
  { topic: "lifestyle", type: "image", fileUrl: "https://images.unsplash.com/photo-1513151233558-d860c5398176?auto=format&fit=crop&w=1080&q=80", caption: "Thêm chút sắc màu cho ngày mới rực rỡ hơn ✨🌈", baseLikes: 81, daysAgo: 10.6 },
  { topic: "work", type: "image", fileUrl: "https://images.unsplash.com/photo-1486312338219-ce68d2c6f44d?auto=format&fit=crop&w=1080&q=80", caption: "Tập trung hết công suất để kịp nghỉ lễ sớm nào 🔥", baseLikes: 72, daysAgo: 11 },
  { topic: "nature", type: "image", fileUrl: "https://images.pexels.com/photos/247917/pexels-photo-247917.jpeg?auto=compress&cs=tinysrgb&w=1080", caption: "Nắng sớm xuyên qua hàng cây, bình yên đến lạ 🌤️", baseLikes: 141, daysAgo: 11.5 },
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1080&q=80", caption: "Check-in khung cảnh hùng vĩ này cuối cùng cũng thành hiện thực 💙", baseLikes: 219, daysAgo: 12 },
  { topic: "lifestyle", type: "image", fileUrl: "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1080&q=80", caption: "Cảm ơn những người bạn luôn đồng hành cùng mình trên mọi nẻo đường 🫶", baseLikes: 162, daysAgo: 12.5 },
  { topic: "coffee", type: "image", fileUrl: "https://images.unsplash.com/photo-1453614512568-c4024d13c247?auto=format&fit=crop&w=1080&q=80", caption: "Góc ban công lộng gió cuối tuần 🍃☕", baseLikes: 118, daysAgo: 13 },
  { topic: "nature", type: "image", fileUrl: "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1080&q=80", caption: "Đi lạc vào khu rừng đầy nắng 🌲☀️", baseLikes: 197, daysAgo: 13.6 },
  { topic: "travel", type: "image", fileUrl: "https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&w=1080&q=80", caption: "Sương mù giăng kín lối sáng nay, lạnh nhưng mà phê 🌫️", baseLikes: 205, daysAgo: 14 },
  { topic: "lifestyle", type: "image", fileUrl: "https://images.unsplash.com/photo-1511632765486-a01980e01a18?auto=format&fit=crop&w=1080&q=80", caption: "Những buổi tối tụ tập cười nói quên giờ giấc 😄✨", baseLikes: 134, daysAgo: 14.5 },
  { topic: "work", type: "image", fileUrl: "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1080&q=80", caption: "Brainstorm dự án mới cùng team, năng lượng tích cực 💯", baseLikes: 99, daysAgo: 15 },
];

const ALL_PHOTO_SPECS = [
  ...VIRTUAL_POST_SPECS.filter((s) => s.type === "image"),
  ...EXTRA_PHOTO_POOL,
];

const REFERENCE_ANCHOR_MS = new Date("2026-11-28T10:00:00.000Z").getTime();

// 520 virtual video creators (60 curated personas + first 460 extended users)
// + 800 virtual post creators (next 800 extended users, indices 460..1259)
export const VIRTUAL_VIDEO_CREATOR_COUNT = 520;
export const VIRTUAL_POST_CREATOR_COUNT = 800;

const VIDEO_CREATOR_IDS = new Set([
  ...VIRTUAL_USERS.map((u) => u._id),
  ...EXTENDED_USERS.slice(0, VIRTUAL_VIDEO_CREATOR_COUNT - VIRTUAL_USERS.length).map((u) => u._id),
]);

const POST_CREATOR_IDS = new Set(
  EXTENDED_USERS.slice(
    VIRTUAL_VIDEO_CREATOR_COUNT - VIRTUAL_USERS.length,
    VIRTUAL_VIDEO_CREATOR_COUNT - VIRTUAL_USERS.length + VIRTUAL_POST_CREATOR_COUNT
  ).map((u) => u._id)
);

// Strict 1-to-1 video ownership:
// - Every real uploaded video assigned for Reels/Posts belongs EXCLUSIVELY to ONE female creator.
// - Every stock video in VERIFIED_VIDEO_POOL (excluding the 2 already owned by FLAGSHIP_VIRTUAL_POSTS)
//   belongs EXCLUSIVELY to ONE unique male creator.
// Result: ZERO duplicate video URLs across Reels, Home, Explore, and all virtual user profiles.
const PRIORITY_FEMALE_VIDEO_INDEX = new Map();
for (const u of ALL_COMMENTERS) {
  if (typeof u.primaryRealVideoIndex === "number") {
    PRIORITY_FEMALE_VIDEO_INDEX.set(u._id, u.primaryRealVideoIndex);
  }
}

const FLAGSHIP_VIDEO_URLS = new Set(
  VIRTUAL_POST_SPECS.filter((s) => s.type === "video").map((s) => s.fileUrl)
);
const REMAINING_STOCK_VIDEOS = VERIFIED_VIDEO_POOL.filter(
  (v) => !FLAGSHIP_VIDEO_URLS.has(v.url)
);
const STOCK_VIDEO_CREATOR_MAP = new Map();
{
  const maleCandidates = [
    ...VIRTUAL_USERS.filter((u) => u.gender === "men"),
    ...EXTENDED_USERS.filter((u) => u.gender === "men"),
  ];
  let mCursor = 0;
  for (const stockVid of REMAINING_STOCK_VIDEOS) {
    while (
      mCursor < maleCandidates.length &&
      (PRIORITY_FEMALE_VIDEO_INDEX.has(maleCandidates[mCursor]._id) ||
        maleCandidates[mCursor]._id === "vuser_04" ||
        maleCandidates[mCursor]._id === "vuser_13")
    ) {
      mCursor++;
    }
    if (mCursor >= maleCandidates.length) break;
    STOCK_VIDEO_CREATOR_MAP.set(maleCandidates[mCursor]._id, stockVid);
    mCursor++;
  }
}

function buildAuthorBlock(user) {
  return {
    _id: user._id,
    username: user.username,
    fullName: user.fullName,
    profilePicture: user.profilePicture,
    checkMark: Boolean(user.checkMark),
    isFake: true,
  };
}

// Legacy 30 flagship posts: public IDs are 24-hex (consistent with real posts); legacy `vpost_01..vpost_30`
// keys stay resolvable as aliases and 301-redirect to the public ID.
const FLAGSHIP_VIRTUAL_POSTS = VIRTUAL_POST_SPECS.map((spec, idx) => {
  const num = String(idx + 1).padStart(2, "0");
  const author = VIRTUAL_USERS[idx % VIRTUAL_USERS.length];
  const legacyId = `vpost_${num}`;
  const createdAt = buildVirtualCreatedAt(legacyId, spec.daysAgo, REFERENCE_ANCHOR_MS);
  const caption = buildVirtualCaption({
    postId: legacyId,
    baseCaption: spec.caption,
    topic: spec.topic,
    type: spec.type,
    mediaCount: 1,
    authorSeed: author._id,
    authorName: author.fullName,
    createdAt,
  });
  return {
    _id: toVirtualPostPublicId(legacyId),
    legacyId,
    caption,
    desc: "",
    fileUrl: spec.fileUrl,
    media: [{ url: spec.fileUrl, type: spec.type }],
    type: spec.type,
    topic: spec.topic,
    ...(spec.type === "video" ? { duration: 15 + (hashString(`dur:${legacyId}`) % 25) } : {}),
    author: buildAuthorBlock(author),
    baseLikes: computeVirtualBaseLikes({
      postId: legacyId,
      type: spec.type,
      topic: spec.topic,
      mediaCount: 1,
      caption,
      authorSeed: author._id,
    }),
    createdAt,
    hasStories: false,
    hasNativeAudio: spec.type === "video" ? false : undefined,
    isPriorityRealVideo: false,
    isFake: true,
    isVirtual: true,
  };
});

// Build realistic, multi-post profiles (6–18 varied posts per creator: single photos, carousels, & videos)
// Demo posts get a stable 1k-100k like count (log-uniform) with comments at 8-15% of likes.
function buffVirtualPost(post) {
  if (post.buffedCommentCount) return post;
  const roll = (hashString(`buff_likes_${post._id}`) % 100000) / 100000;
  const likes = post.buffedLikes || (post.baseLikes >= 1000 ? post.baseLikes : 0) || Math.round(1000 * 100 ** roll);
  const ratio = 0.08 + (hashString(`buff_ratio_${post._id}`) % 71) / 1000;
  post.baseLikes = likes;
  post.buffedLikes = likes;
  post.buffedCommentCount = Math.round(likes * ratio);
  return post;
}

function buildVirtualUserPosts(user) {
  const h = hashString(user._id);
  const isVideoCreator = VIDEO_CREATOR_IDS.has(user._id);
  const isPostCreator = POST_CREATOR_IDS.has(user._id);
  const priorityRealIdx = PRIORITY_FEMALE_VIDEO_INDEX.has(user._id)
    ? PRIORITY_FEMALE_VIDEO_INDEX.get(user._id)
    : -1;
  const assignedStockVideo = STOCK_VIDEO_CREATOR_MAP.get(user._id) || null;

  // Flagship legacy post(s) owned by this user if any
  const flagship = FLAGSHIP_VIRTUAL_POSTS.filter(
    (p) => p.author._id === user._id
  );

  // Rich post counts so every virtual creator looks like a real active person
  const totalGenerated = isVideoCreator
    ? 7 + (h % 9) // 7–15 generated posts (+ flagship -> 7–16)
    : isPostCreator
    ? 6 + (h % 13) // 6–18 posts
    : 4 + (h % 5); // 4–8 posts for other commenters

  // Strictly 1 exclusive video per video-owning creator -> 0 duplicate videos anywhere
  const videoSlots = priorityRealIdx >= 0 || assignedStockVideo ? 1 : 0;
  const generated = [];

  for (let k = 0; k < totalGenerated; k++) {
    const seed = hashString(`${user._id}_post_${k}`);
    const legacyId = `vpost_u_${user._id}_${k}`;
    const isVideo = k < videoSlots;
    const daysOffset = 0.5 + k * (2.5 + (seed % 5)) + ((seed % 18) / 24);
    const createdAt = buildVirtualCreatedAt(legacyId, daysOffset, REFERENCE_ANCHOR_MS);

    if (isVideo) {
      if (priorityRealIdx >= 0 && REAL_VIRTUAL_VIDEOS[priorityRealIdx]) {
        const rv = REAL_VIRTUAL_VIDEOS[priorityRealIdx];
        const isCamtuFeatured = user.username === "camtu.tran" && k === 0;
        const videoTopic = rv.topic || "lifestyle";
        const caption = buildVirtualCaption({
          postId: legacyId,
          baseCaption: rv.caption,
          topic: videoTopic,
          type: "video",
          mediaCount: 1,
          authorSeed: user._id,
          authorName: user.fullName,
          createdAt,
        });
        generated.push({
          _id: toVirtualPostPublicId(legacyId),
          legacyId,
          caption,
          desc: "",
          fileUrl: rv.url,
          posterUrl: rv.posterUrl || "",
          media: [{ url: rv.url, type: "video", posterUrl: rv.posterUrl || "" }],
          type: "video",
          topic: videoTopic,
          duration: Number(rv.duration || 0) || undefined,
          author: buildAuthorBlock(user),
          baseLikes: isCamtuFeatured
            ? 53000
            : computeVirtualBaseLikes({
                postId: legacyId,
                type: "video",
                topic: videoTopic,
                mediaCount: 1,
                caption,
                authorSeed: user._id,
              }),
          ...(isCamtuFeatured
            ? {
                buffedLikes: 53000,
                buffedCommentCount: 6400,
                buffedReplyCount: 3600,
              }
            : {}),
          createdAt,
          hasStories: false,
          hasNativeAudio: true,
          isPriorityRealVideo: true,
          isFake: true,
          isVirtual: true,
        });
      } else if (assignedStockVideo) {
        const stockCaption = buildVirtualCaption({
          postId: legacyId,
          baseCaption: assignedStockVideo.caption,
          topic: assignedStockVideo.topic,
          type: "video",
          mediaCount: 1,
          authorSeed: user._id,
          authorName: user.fullName,
          createdAt,
        });
        generated.push({
          _id: toVirtualPostPublicId(legacyId),
          legacyId,
          caption: stockCaption,
          desc: "",
          fileUrl: assignedStockVideo.url,
          media: [{ url: assignedStockVideo.url, type: "video" }],
          type: "video",
          topic: assignedStockVideo.topic,
          duration: 12 + (hashString(`dur:${legacyId}`) % 27),
          author: buildAuthorBlock(user),
          baseLikes: computeVirtualBaseLikes({
            postId: legacyId,
            type: "video",
            topic: assignedStockVideo.topic,
            mediaCount: 1,
            caption: stockCaption,
            authorSeed: user._id,
          }),
          createdAt,
          hasStories: false,
          hasNativeAudio: false,
          isPriorityRealVideo: false,
          isFake: true,
          isVirtual: true,
        });
      }
    } else {
      const photo = ALL_PHOTO_SPECS[(h + k * 5 + (seed % 7)) % ALL_PHOTO_SPECS.length];
      // ~35% of photo posts are realistic 2–4 image carousels
      const isCarousel = seed % 100 < 35;
      const slideCount = isCarousel ? 2 + (seed % 3) : 1;
      const media = [];
      for (let s = 0; s < slideCount; s++) {
        const slideSpec =
          ALL_PHOTO_SPECS[(h + k * 5 + s * 3 + (seed % 7)) % ALL_PHOTO_SPECS.length];
        media.push({ url: slideSpec.fileUrl, type: "image" });
      }
      const photoCaption = buildVirtualCaption({
        postId: legacyId,
        baseCaption: photo.caption,
        topic: photo.topic,
        type: "image",
        mediaCount: slideCount,
        authorSeed: user._id,
        authorName: user.fullName,
        createdAt,
      });
      generated.push({
        _id: toVirtualPostPublicId(legacyId),
        legacyId,
        caption: photoCaption,
        desc: "",
        fileUrl: media[0].url,
        media,
        type: "image",
        topic: photo.topic,
        author: buildAuthorBlock(user),
        baseLikes: computeVirtualBaseLikes({
          postId: legacyId,
          type: "image",
          topic: photo.topic,
          mediaCount: slideCount,
          caption: photoCaption,
          authorSeed: user._id,
        }),
        createdAt,
        hasStories: false,
        isFake: true,
        isVirtual: true,
      });
    }
  }

  return [...flagship, ...generated].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  ).map(buffVirtualPost);
}

// Pre-build fast, deterministically shuffled feeds for Home (800 post creators + 520 video creators)
// and Reels (Priority: 60 female creators with real user videos FIRST, then remaining 520 video creators)
const VIRTUAL_VIDEO_CREATOR_LIST = [
  ...VIRTUAL_USERS,
  ...EXTENDED_USERS.slice(0, VIRTUAL_VIDEO_CREATOR_COUNT - VIRTUAL_USERS.length),
];
const VIRTUAL_POST_CREATOR_LIST = EXTENDED_USERS.slice(
  VIRTUAL_VIDEO_CREATOR_COUNT - VIRTUAL_USERS.length,
  VIRTUAL_VIDEO_CREATOR_COUNT - VIRTUAL_USERS.length + VIRTUAL_POST_CREATOR_COUNT
);

function deterministicShuffle(list, seedKey) {
  const rng = createRng(seedKey);
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

const rawPriorityRealReels = [];
const rawSecondaryReels = [];
const rawPriorityHomeVideos = [];
const rawVirtualFeedExtras = [];
const seenReelVideoUrls = new Set();

// Ensure every creator who owns an exclusive real or stock video is included in feed collection
const FEED_VIDEO_CREATOR_LIST = (() => {
  const seen = new Set();
  const list = [];
  for (const u of VIRTUAL_VIDEO_CREATOR_LIST) {
    if (!seen.has(u._id)) {
      seen.add(u._id);
      list.push(u);
    }
  }
  for (const u of ALL_COMMENTERS) {
    if (
      !seen.has(u._id) &&
      (PRIORITY_FEMALE_VIDEO_INDEX.has(u._id) || STOCK_VIDEO_CREATOR_MAP.has(u._id))
    ) {
      seen.add(u._id);
      list.push(u);
    }
  }
  return list;
})();

for (const creator of FEED_VIDEO_CREATOR_LIST) {
  const posts = buildVirtualUserPosts(creator);
  const videos = posts.filter((p) => p.type === "video");
  const photos = posts.filter((p) => p.type === "image");

  for (const v of videos) {
    if (!v.fileUrl || seenReelVideoUrls.has(v.fileUrl)) continue;
    seenReelVideoUrls.add(v.fileUrl);
    if (v.isPriorityRealVideo) {
      rawPriorityRealReels.push(v);
      rawPriorityHomeVideos.push(v);
    } else {
      rawSecondaryReels.push(v);
      if (!String(v.legacyId || "").startsWith("vpost_0") && !String(v.legacyId || "").startsWith("vpost_1")) {
        rawVirtualFeedExtras.push(v);
      }
    }
  }

  if (photos[0] && !String(photos[0].legacyId || "").startsWith("vpost_0") && !String(photos[0].legacyId || "").startsWith("vpost_1")) {
    rawVirtualFeedExtras.push(photos[0]);
  }
}

// Collect featured posts from all 800 random post creators (2 posts each -> 1,600 feed posts)
// Skip any video already collected in seenReelVideoUrls so Home never has duplicate videos
for (const creator of VIRTUAL_POST_CREATOR_LIST) {
  const posts = buildVirtualUserPosts(creator);
  for (const p of posts.slice(0, 2)) {
    if (p.type === "video" && p.fileUrl && seenReelVideoUrls.has(p.fileUrl)) {
      continue;
    }
    rawVirtualFeedExtras.push(p);
  }
}

// Priority female virtual creators with real user videos ALWAYS rank first in Reels!
export const VIRTUAL_REELS_FEED = [
  ...deterministicShuffle(rawPriorityRealReels, "ig_virtual_priority_reels_v1"),
  ...deterministicShuffle(rawSecondaryReels, "ig_virtual_reels_v1"),
];

const shuffledPriorityHomeVideos = deterministicShuffle(
  rawPriorityHomeVideos,
  "ig_virtual_priority_home_v1"
);

// Deterministically enrich a subset of virtual Home video posts into multi-media carousels
// (video + photos, or 5–6 slide multi-video / video-heavy posts) so the Home feed feels authentic.
// Clones objects so VIRTUAL_REELS_FEED keeps single-video entries untouched.
const PHOTOS_BY_TOPIC = (() => {
  const map = new Map();
  for (const spec of ALL_PHOTO_SPECS) {
    if (!spec?.fileUrl) continue;
    const key = spec.topic || "lifestyle";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(spec);
  }
  return map;
})();

const EXTRA_VIDEO_POOL = REAL_VIRTUAL_VIDEOS.filter(
  (rv) => Boolean(rv?.url && rv?.posterUrl)
);

function enrichHomeVideoCarouselPost(post) {
  if (!post || post.type !== "video") return post;
  if (!Array.isArray(post.media) || post.media.length !== 1) return post;
  // Keep camtu.tran's flagship viral video single-slide unless desired otherwise
  if (post.author?.username === "camtu.tran" && post.buffedLikes) return post;

  const primary = post.media[0];
  if (!primary?.url) return post;

  const seed = hashString(`home_carousel:${post._id}`);
  const roll = seed % 100;

  // ~35% remain single-video for natural feed variety
  if (roll < 35) return post;

  const usedUrls = new Set([primary.url]);
  const media = [{ ...primary }];

  const topicPhotos = PHOTOS_BY_TOPIC.get(post.topic) || [];
  const photoPool = topicPhotos.length >= 6 ? topicPhotos : ALL_PHOTO_SPECS;

  const appendUniquePhotos = (count, salt) => {
    if (photoPool.length === 0 || count <= 0) return;
    let cursor = hashString(`hp:${post._id}:${salt}`) % photoPool.length;
    let added = 0;
    let guard = 0;
    while (added < count && guard < photoPool.length) {
      const spec = photoPool[cursor % photoPool.length];
      cursor++;
      guard++;
      if (!spec?.fileUrl || usedUrls.has(spec.fileUrl)) continue;
      usedUrls.add(spec.fileUrl);
      media.push({ url: spec.fileUrl, type: "image" });
      added++;
    }
  };

  const appendUniqueVideos = (count, salt) => {
    if (EXTRA_VIDEO_POOL.length === 0 || count <= 0) return;
    let cursor = hashString(`hv:${post._id}:${salt}`) % EXTRA_VIDEO_POOL.length;
    let added = 0;
    let guard = 0;
    while (added < count && guard < EXTRA_VIDEO_POOL.length) {
      const rv = EXTRA_VIDEO_POOL[cursor % EXTRA_VIDEO_POOL.length];
      cursor++;
      guard++;
      if (!rv?.url || usedUrls.has(rv.url)) continue;
      usedUrls.add(rv.url);
      media.push({
        url: rv.url,
        type: "video",
        posterUrl: rv.posterUrl || "",
      });
      added++;
    }
  };

  if (roll < 70) {
    // ~35%: 1 video + 2–4 photos (3–5 slides total)
    const photoCount = 2 + (seed % 3);
    appendUniquePhotos(photoCount, "mix");
  } else {
    // ~30%: 5–6 slide multi-video (either pure 5–6 videos or 4–5 videos + 1–2 photos)
    const targetTotal = roll < 85 ? 5 : 6;
    const includePhotos = roll % 3 !== 0;
    const photoCount = includePhotos ? (roll % 2 === 0 ? 1 : 2) : 0;
    const extraVideoCount = Math.max(1, targetTotal - 1 - photoCount);
    appendUniqueVideos(extraVideoCount, "multi");
    if (photoCount > 0) {
      appendUniquePhotos(photoCount, "multi_img");
    }
  }

  return media.length > 1 ? { ...post, media } : post;
}

export const VIRTUAL_HOME_FEED = [
  ...shuffledPriorityHomeVideos.slice(0, 12),
  ...FLAGSHIP_VIRTUAL_POSTS,
  ...deterministicShuffle(
    [...shuffledPriorityHomeVideos.slice(12), ...rawVirtualFeedExtras],
    "ig_virtual_home_v1"
  ),
].map(enrichHomeVideoCarouselPost);

// Guarantee every distinct virtual post across Home + Reels has a unique normalized caption
// (same _id appearing in both feeds keeps one consistent caption).
(() => {
  const captionByPostId = new Map();
  const usedCaptionKeys = new Set();
  const ensureUniqueCaption = (post) => {
    if (!post) return;
    const pid = post._id;
    if (captionByPostId.has(pid)) {
      post.caption = captionByPostId.get(pid);
      return;
    }
    let candidate = post.caption || "";
    let key = normalizeCaptionKey(candidate);
    let attempt = 0;
    while ((!key || usedCaptionKeys.has(key)) && attempt < 8) {
      attempt++;
      candidate = buildUniqueCaptionVariant({
        postId: post.legacyId || pid,
        baseCaption: post.caption || "",
        topic: post.topic || "lifestyle",
        type: post.type === "video" ? "video" : "image",
        mediaCount: Array.isArray(post.media) ? post.media.length : 1,
        authorSeed: post.author?._id || pid,
        authorName: post.author?.fullName || post.author?.username || "",
        createdAt: post.createdAt,
        attempt,
      });
      key = normalizeCaptionKey(candidate);
    }
    post.caption = candidate;
    captionByPostId.set(pid, candidate);
    if (key) usedCaptionKeys.add(key);
  };
  for (const p of VIRTUAL_REELS_FEED) ensureUniqueCaption(p);
  for (const p of VIRTUAL_HOME_FEED) ensureUniqueCaption(p);
})();

// Keep VIRTUAL_POSTS exported for compatibility (points to full VIRTUAL_HOME_FEED)
export const VIRTUAL_POSTS = VIRTUAL_HOME_FEED;

const VIRTUAL_POSTS_BY_ID = new Map();
for (const p of VIRTUAL_HOME_FEED) {
  VIRTUAL_POSTS_BY_ID.set(p._id, buffVirtualPost(p));
}
for (const r of VIRTUAL_REELS_FEED) {
  if (!VIRTUAL_POSTS_BY_ID.has(r._id)) {
    VIRTUAL_POSTS_BY_ID.set(r._id, buffVirtualPost(r));
  }
}

const COMMENTS_BY_TOPIC = {
  travel: [
    "Cảnh đẹp xỉu luôn bạn ơi 😍",
    "Chỗ này ở đâu vậy ạ, nhìn mê quá trời!",
    "Ước gì cuối tuần này cũng được đi một chuyến như vậy 🌿",
    "Màu ảnh lên trong trẻo nhìn thích thật sự 👏",
    "Góc chụp đỉnh quá, đi mùa này chắc mát lắm nhỉ",
    "Lưu lại liền để tháng sau làm chuyến đi với hội bạn 📌",
    "Nhìn bình yên ghê, đúng kiểu chữa lành tâm hồn ✨",
    "Khung cảnh này nhìn ngoài đời chắc còn mê hơn nữa",
    "Chụp bằng máy gì mà nét căng vậy bạn 📷",
    "Trời xanh mây trắng nhìn đã con mắt thật sự",
    "Lên đồ đi phượt liền thôi chứ chờ gì nữa 😎",
    "Khoảnh khắc bắt được tia nắng đẹp quá ạ ☀️",
  ],
  coffee: [
    "Quán này ở quận mấy vậy bạn ơi, nhìn chill quá ☕",
    "Nhìn ly cà phê là thấy tỉnh ngủ liền luôn á 😄",
    "Cuối tuần ra đây ngồi đọc sách chắc hết sảy",
    "Ánh sáng ở quán đẹp quá, ngồi góc nào chụp cũng xinh ✨",
    "Cho mình xin tên quán với nha, cuối tuần ghé thử liền!",
    "Vibe quán này nhẹ nhàng dễ chịu ghê 🌿",
    "Sáng nào cũng làm một ly thế này thì còn gì bằng",
    "Nhìn thôi đã thấy thơm mùi cà phê rồi 😋",
    "Hôm trước mình cũng mới ghé đây, đồ uống khá ổn áp nha",
    "Góc này ngồi làm việc chắc tập trung lắm nè 💻",
  ],
  nature: [
    "Thiên nhiên đúng là tuyệt tác, nhìn mà mê mẩn luôn 🌳",
    "Không khí ở đây chắc trong lành lắm nhỉ 🌿",
    "Bức ảnh này mang lại cảm giác yên bình thật sự",
    "Đẹp như một bức tranh vẽ luôn á 😍",
    "Ngắm cảnh này xong tự nhiên thấy hết mệt hẳn",
    "Màu xanh nhìn dịu mắt quá trời ✨",
    "Chỗ này sáng sớm đi bộ hít thở là hết ý",
    "Đẹp quá bạn ơi, bắt đúng khoảnh khắc vàng luôn 👏",
    "Ước gì sáng mở mắt ra được thấy cảnh này mỗi ngày",
    "Quá xuất sắc, giữ nguyên nét tự nhiên nhìn thích thật",
  ],
  work: [
    "Góc setup gọn gàng nhìn có động lực làm việc hẳn 💻✨",
    "Chúc bạn hoàn thành dự án thật suôn sẻ nha 🔥",
    "Nhìn góc bàn làm việc là biết người cẩn thận rồi",
    "Cố lên nha, xong deadline rồi đi ăn mừng thôi 🎉",
    "Team năng lượng tích cực quá trời 💯",
    "Cơ hội xịn quá, cho mình hỏi còn nhận hồ sơ vị trí dev không ạ 🙋‍♂️",
    "Chúc dự án ngày càng phát triển mạnh mẽ hơn nữa nha 🚀",
    "Ngưỡng mộ tinh thần làm việc của bạn với team thật sự 👏",
  ],
  art: [
    "Nét vẽ nhìn có hồn thật sự, ngắm mãi không chán 🎨✨",
    "Bố cục tối giản mà truyền cảm ghê 😍",
    "Tác phẩm này nhìn vừa mạnh mẽ vừa tinh tế luôn á 👏",
    "Đỉnh cao thật sự, xin phép lưu về làm hình nền ạ 🖤",
    "Càng nhìn càng thấy chiều sâu của bức tranh luôn",
    "Quá nghệ luôn bạn ơi, chúc bạn ra nhiều tác phẩm chất lượng nữa ❤️",
  ],
  video: [
    "Đoạn chuyển cảnh mượt thật sự luôn á 🔥🎬",
    "Nhạc với hình khớp từng nhịp nghe đã tai ghê 🎧",
    "Xem đi xem lại mấy lần vẫn thấy cuốn 😍",
    "Quay góc này nhìn xịn chẳng khác gì MV luôn 👏",
    "Chất lượng quá bạn ơi, ra thêm nhiều clip nữa nha 💯",
    "Đoạn này chill thật sự, coi lúc tối thư giãn hết sảy ✨",
  ],
  lifestyle: [
    "Nhìn năng lượng tích cực quá luôn á ✨",
    "Khoảnh khắc này đáng nhớ thật sự, giữ gìn kỷ niệm nha 🫶",
    "Vibe nhẹ nhàng mà cuốn ghê 😍",
    "Cuối tuần chill vậy là nhất rồi bạn ơi",
    "Nhìn vui vẻ hạnh phúc lây luôn á 😄",
    "Màu ảnh ấm áp nhìn thích ghê",
    "Quá tuyệt vời luôn, chúc bạn luôn giữ năng lượng này nha 💯",
    "Xem xong tự nhiên cũng muốn ra ngoài dạo phố liền",
  ],
  general: [
    "Tuyệt vời quá bạn ơi 🔥",
    "Bài viết chất lượng thật sự 👏",
    "Nhìn thích quá trời luôn 😍",
    "Ủng hộ hết mình nha 💯",
    "Rất ấn tượng luôn ạ ✨",
    "Chúc bạn ngày mới thật nhiều năng lượng tốt lành ☀️",
    "Đỉnh quá luôn, xem đi xem lại mấy lần rồi 😎",
    "Nội dung hay quá, chia sẻ thêm nhiều nữa nha!",
    "Quá chất lượng luôn ạ 👍",
    "Thả tim liền không cần nghĩ ❤️",
    "Chuẩn chỉnh từng chi tiết luôn 👌",
    "Càng xem càng thấy cuốn nha ✨",
  ],
};

// Combinatorial natural Vietnamese parts for high-volume (100k) comments so adjacent threads read genuinely varied
const VIRAL_OPENERS = [
  "Quá đỉnh luôn",
  "Nhìn mê thật sự",
  "Ưng cái vibe này quá trời",
  "Đúng gu mình luôn á",
  "Thật sự ấn tượng",
  "Xem mà cuốn không rời mắt",
  "Xịn sò quá bạn ơi",
  "Chấm điểm tuyệt đối luôn",
  "Ngắm hoài không thấy chán",
  "Chất lượng từ hình ảnh tới thần thái",
  "Thích cách thể hiện này ghê",
  "Năng lượng tích cực quá",
  "Rất có tâm luôn á",
  "Nhìn sang với tinh tế lắm",
  "Quá xuất sắc rồi",
  "Mãi ủng hộ bạn nha",
  "Bài nào lên cũng chất hết trơn",
  "Chuẩn chỉnh không cần chỉnh luôn",
  "Càng ngày càng lên tay",
  "Đỉnh cao thật sự",
];

const VIRAL_MIDDLES_BY_TOPIC = {
  video: [
    "đoạn edit nhịp mượt dã man",
    "âm thanh với khung hình quá hợp nhau",
    "góc quay trông chuyên nghiệp ghê",
    "xem một lần là phải tua lại xem tiếp",
    "màu video lên điện ảnh thật sự",
    "coi xong thấy có thêm cảm hứng quay chụp",
    "clip ngắn mà truyền tải trọn vẹn ghê",
    "chuyển cảnh mượt mà không chê vào đâu được",
  ],
  work: [
    "môi trường năng động thế này ai cũng muốn gia nhập",
    "team làm sản phẩm nhìn chỉn chu quá",
    "đã gửi CV rồi mong sớm có cơ hội đồng hành",
    "tư duy làm việc rất chuyên nghiệp luôn",
    "chúc dự án bùng nổ mạnh mẽ hơn nữa",
    "nhìn là thấy tâm huyết của cả đội ngũ",
    "hy vọng sắp tới thấy thêm nhiều cột mốc mới",
    "cơ hội quá tốt cho các bạn trẻ đam mê công nghệ",
  ],
  art: [
    "đường nét phóng khoáng mà đầy chiều sâu",
    "phong cách tối giản trắng đen cuốn hút ghê",
    "cảm xúc toát lên từ từng mảng mực",
    "nhìn rất nghệ thuật và có cá tính riêng",
    "đẹp từ thần thái đến bố cục",
    "tác phẩm nhìn càng kỹ càng thấy hay",
  ],
  travel: [
    "khung cảnh bình yên đúng nghĩa chữa lành",
    "màu trời với ánh sáng bắt trọn khoảnh khắc",
    "nhìn là muốn xách ba lô lên đi ngay",
    "góc chụp thoáng đãng nhìn thích mắt",
  ],
  lifestyle: [
    "cách chia sẻ gần gũi dễ thương ghê",
    "luôn giữ được chất riêng rất cuốn",
    "nhìn vào là thấy tích cực hẳn lên",
    "phong độ lúc nào cũng ổn định quá trời",
  ],
  general: [
    "chi tiết nào cũng trau chuốt kỹ càng",
    "phong cách rất riêng không lẫn vào đâu được",
    "ngày càng phát triển rực rỡ hơn nữa nhé",
    "coi xong tâm trạng tốt hẳn lên luôn",
    "luôn mang lại cảm giác mới mẻ mỗi lần ghé xem",
    "những nội dung như vậy thật sự rất giá trị",
  ],
};

const VIRAL_ENDINGS = [
  "🔥",
  "✨",
  "❤️",
  "👏",
  "😍",
  "💯",
  "🫶",
  "🙌",
  "luôn á!",
  "nha bạn ơi!",
  "thật sự luôn 😎",
  "cực kỳ ưng ý 👍",
  "không chê đâu được ✨",
  "hết nước chấm 💯",
  "quá tuyệt vời ❤️",
  "tuyệt lắm nha!",
];

const REALISTIC_REPLIES = [
  "Công nhận luôn á, xem mãi vẫn thấy cuốn 😍",
  "Cảm ơn bạn nhiều nha 🥰",
  "Đồng tình 100%, chất lượng khỏi bàn luôn!",
  "Mình cũng thấy vậy á, đúng gu thật sự ✨",
  "Chuẩn bài luôn rồi đó bạn ơi 😂",
  "Ủng hộ hết mình trên những chặng đường tiếp theo nha 🚀",
  "Nghe mà vui lây luôn á ❤️",
  "Mình lưu lại để tham khảo liền đây 🙌",
  "Quá chuẩn chỉnh, chúc mọi người ngày mới vui vẻ 🌸",
  "Thả nhẹ chiếc tim ủng hộ nhiệt tình luôn 🫶",
  "Ôi anh/chị cũng ở đây luôn hả 😍🔥",
  "Hai idol tương tác với nhau nhìn mê ghê á trời ✨",
  "Hóng màn collab của hai người lắm luôn nha 🙌",
  "Đỉnh thật sự, đọc bình luận mà cười xỉu 😂❤️",
  "Đúng ý mình luôn, không chê vào đâu được 💯",
  "Mê cái năng lượng này quá chừng luôn á 🫶",
  "Nói quá chuẩn luôn bạn ơi 👏👏",
  "Hôm nào ra thêm nội dung kiểu này nữa nha 🔥",
  "Ai cũng khen hết lời luôn kìa 😍",
  "Vào thả tim ké cho cả hai nè ❤️✨",
  "Công nhận nhìn hút mắt thật sự luôn á!",
  "Góc này đẹp xỉu, xin vía chụp ảnh đẹp với 😭✨",
  "Mãi keo nha hai người ơi 🥰🔥",
  "Lướt qua thấy tích xanh bình luận là biết bài này hot rồi 😎",
  "Đợi mãi mới thấy lên bài mới đó nha 💯",
  "Chuẩn không cần chỉnh luôn á bạn ơi 👌",
];

// Curated verified Vietnamese KOL/creator accounts that comment on viral/buffed posts
const VERIFIED_COMMENTER_SPECS = [
  { username: "linhngoc.official", fullName: "Linh Ngọc Đan", gender: "women", portrait: 12, bio: "Content Creator • Lifestyle & Travel ✨" },
  { username: "khoilam.film", fullName: "Khôi Lâm", gender: "men", portrait: 19, bio: "Director & Cinematographer 🎬" },
  { username: "minhtu.official", fullName: "Minh Tú Nguyễn", gender: "women", portrait: 24, bio: "Fashion • Editorial • Saigon ✨" },
  { username: "baokhanh.tv", fullName: "Bảo Khánh", gender: "men", portrait: 31, bio: "Host & Digital Creator 🎙️" },
  { username: "trangnhi.official", fullName: "Trang Nhi", gender: "women", portrait: 36, bio: "Beauty & Daily Vlogs 🌸" },
  { username: "ducanh.media", fullName: "Đức Anh Media", gender: "men", portrait: 41, bio: "Visual Storyteller • 4K Reels 🎥" },
  { username: "nhuquynh.v", fullName: "Võ Như Quỳnh", gender: "women", portrait: 44, bio: "Model & Lifestyle 📸" },
  { username: "hoangviet.art", fullName: "Hoàng Việt", gender: "men", portrait: 48, bio: "Creative Director 🎨" },
  { username: "chauchau.daily", fullName: "Châu An", gender: "women", portrait: 52, bio: "Coffee, Travel & Good Energy ☕✈️" },
  { username: "namphong.music", fullName: "Nam Phong", gender: "men", portrait: 55, bio: "Singer • Songwriter 🎵" },
  { username: "quynhanh.style", fullName: "Quỳnh Anh", gender: "women", portrait: 58, bio: "Stylist & Lookbook ✨" },
  { username: "thanhson.vlog", fullName: "Thanh Sơn", gender: "men", portrait: 62, bio: "Travel Vlogger • Khám phá Việt Nam 🇻🇳" },
  { username: "myanh.official", fullName: "Mỹ Anh Trần", gender: "women", portrait: 65, bio: "Artist & Visuals 💫" },
  { username: "huyentrang.life", fullName: "Huyền Trang", gender: "women", portrait: 67, bio: "Wellness & Photography 🌿" },
];

const VERIFIED_COMMENTERS = VERIFIED_COMMENTER_SPECS.map((spec, idx) => ({
  _id: `vuser_ver_${String(idx + 1).padStart(2, "0")}`,
  id: `vuser_ver_${String(idx + 1).padStart(2, "0")}`,
  username: spec.username,
  fullName: spec.fullName,
  profilePicture: `https://randomuser.me/api/portraits/${spec.gender}/${spec.portrait}.jpg`,
  bio: spec.bio,
  checkMark: true,
  isVerified: true,
  isFake: true,
  isVirtual: true,
}));

for (const vu of VERIFIED_COMMENTERS) {
  ALL_VIRTUAL_USERS_BY_KEY.set(vu._id.toLowerCase(), vu);
  ALL_VIRTUAL_USERS_BY_KEY.set(vu.username.toLowerCase(), vu);
}

const VERIFIED_COMMENTS_BY_TOPIC = {
  video: [
    "Trời ơi quay dựng mượt thực sự luôn á, nhìn như thước phim điện ảnh luôn 🔥🎬",
    "Màu video đẹp xỉu luôn, hôm nào đi quay chung một chuyến nha bạn ơi ✨🎥",
    "Quá đỉnh luôn! Xem hết clip mà phải tua lại thêm 2 lần nữa 😍👏",
    "Góc máy với nhịp cắt đỉnh cao thật sự, 10 điểm không có nhưng 💯🔥",
  ],
  work: [
    "Team xịn quá trời luôn, chúc tuyển được nhiều nhân tài chất lượng nha 🚀👏",
    "Môi trường với quyền lợi nhìn mê thật sự, ủng hộ dự án phát triển mạnh mẽ nhé 🔥",
    "Đỉnh quá anh ơi, để share lại cho mấy bạn dev bên em tham khảo liền 🙌✨",
  ],
  general: [
    "Trời ơi xinh/xịn quá mức cho phép rồi đó nha 😍🔥🔥",
    "Lướt bảng tin thấy bài này phải dừng lại thả tim liền luôn á ✨❤️",
    "Vibe đỉnh thật sự, lên hình góc nào cũng cuốn hết trơn 👏💫",
    "Cháy quá bạn ơi, hôm nào hẹn đi cafe chụp thêm bộ ảnh nữa nha ☕📸",
    "Năng lượng đỉnh cao quá trời, 100 điểm luôn nha 💯🫶",
    "Mê cái thần thái này quá đi mất, đăng thêm nhiều ảnh nữa nha 😍✨",
  ],
};

const AUTHOR_TO_VERIFIED_REPLIES = [
  "Cảm ơn anh/chị nhiều lắm ạ, hôm nào rảnh em mời cafe nha 🥰☕",
  "Ui cảm ơn người đẹp nhiều nha ❤️✨ hôm nào hẹn kèo chụp chung liền!",
  "Quá vui khi thấy bạn ghé thăm luôn á 🫶🔥",
  "Hehe cảm ơn nhiều nha, mãi ủng hộ nhau nhé 💯🙌",
  "Được bạn khen là thấy tự tin hẳn luôn á 😍❤️",
];

const VERIFIED_TOP_SLOTS_LIST = [0, 2, 4, 7, 10, 14, 19, 25, 32];
const VERIFIED_TOP_SLOTS = new Set(VERIFIED_TOP_SLOTS_LIST);

function getVerifiedSlotRank(index) {
  const pos = VERIFIED_TOP_SLOTS_LIST.indexOf(index);
  if (pos !== -1) return pos;
  if (index > 32 && index % 13 === 0) {
    return VERIFIED_TOP_SLOTS_LIST.length + Math.floor((index - 32) / 13);
  }
  return -1;
}

function getViralThreadReplyCount(idStr, index, isVerifiedCommenter) {
  const h = hashString(`vl_rcnt_${idStr}_${index}`);
  if (isVerifiedCommenter && index < 35) {
    // Rich realistic reply threads (10-22 replies) under verified KOL comments
    return 10 + (h % 13);
  }
  if (index < 12) {
    // Active early community comments (4-9 replies)
    return 4 + (h % 6);
  }
  return getViralReplyCountAt(idStr, index);
}

function detectTopic(postContext = {}) {
  return detectContentTopic(postContext);
}

export function isVirtualPostId(id) {
  return typeof id === "string" && (isLegacyVirtualPostId(id) || isPublicVirtualPostIdShape(id));
}

export function isVirtualCommentId(id) {
  return typeof id === "string" && id.startsWith("vcmt_");
}

export function isVirtualUserId(id) {
  return typeof id === "string" && id.startsWith("vuser_");
}

export function isVanlocPost(postContext = {}, vanlocUserId = null) {
  if (!postContext) return false;
  if (postContext?.author?.username === "vanloc19_6") return true;
  const authorId =
    postContext?.author?._id?.toString?.() ||
    postContext?.author?.toString?.() ||
    "";
  if (vanlocUserId && authorId && authorId === String(vanlocUserId)) {
    return true;
  }
  return false;
}

export function hasPersistedBuffedComments(postContext = {}) {
  return (
    typeof postContext?.buffedCommentCount === "number" &&
    postContext.buffedCommentCount > 0
  );
}

export function isViralBuffedPost(postContext = {}, vanlocUserId = null) {
  return (
    hasPersistedBuffedComments(postContext) ||
    isVanlocPost(postContext, vanlocUserId)
  );
}

export function getPostBaseLikes(postId, postContext = {}, vanlocUserId = null) {
  if (typeof postContext?.buffedLikes === "number" && postContext.buffedLikes > 0) {
    return postContext.buffedLikes;
  }
  if (isVirtualPostId(postId)) {
    return postContext?.baseLikes || getVirtualPostById(postId)?.baseLikes || 0;
  }
  if (isVanlocPost(postContext, vanlocUserId)) {
    return 400000 + (hashString(`vl_likes_${String(postId)}`) % 45);
  }
  return 0;
}

let VIRTUAL_PROFILE_POST_INDEX = null;

function getVirtualProfilePostIndex() {
  if (VIRTUAL_PROFILE_POST_INDEX) return VIRTUAL_PROFILE_POST_INDEX;
  const index = new Map();
  for (const user of ALL_COMMENTERS) {
    for (const p of buildVirtualUserPosts(user)) {
      index.set(p._id, p);
    }
  }
  VIRTUAL_PROFILE_POST_INDEX = index;
  return index;
}

export function getVirtualPostById(postId) {
  if (!postId || typeof postId !== "string") return null;
  const publicId = isLegacyVirtualPostId(postId)
    ? toVirtualPostPublicId(postId)
    : postId;
  const direct = VIRTUAL_POSTS_BY_ID.get(publicId);
  if (direct) return direct;

  const byId = getVirtualProfilePostIndex().get(publicId);
  if (byId) return byId;

  // Defensive fallback for legacy structural IDs that slipped past the alias map
  if (isLegacyVirtualPostId(postId) && postId.startsWith("vpost_u_")) {
    const rest = postId.slice("vpost_u_".length);
    const lastIdx = rest.lastIndexOf("_");
    if (lastIdx > 0) {
      const uid = rest.slice(0, lastIdx);
      const user = ALL_VIRTUAL_USERS_BY_KEY.get(uid.toLowerCase());
      if (user) {
        const list = buildVirtualUserPosts(user);
        const idx = parseInt(rest.slice(lastIdx + 1), 10);
        return list[idx] || list[0] || null;
      }
    }
  }
  return null;
}

export function getVirtualPostsByUsername(identifier) {
  if (!identifier) return [];
  const lower = String(identifier).toLowerCase();
  const user = ALL_VIRTUAL_USERS_BY_KEY.get(lower);
  if (user) {
    return buildVirtualUserPosts(user);
  }
  return [];
}

const BUFFED_FOLLOWERS_BY_USERNAME = new Map([
  ["_huyenn.004", 462000],
  ["vanloc19_6", 827000],
  ["camtu.tran", 378000],
]);

export function getBuffedFollowersForUsername(username) {
  if (!username) return 0;
  return BUFFED_FOLLOWERS_BY_USERNAME.get(String(username).toLowerCase()) || 0;
}

export function getVirtualUserByIdentifier(identifier) {
  if (!identifier) return null;
  const lower = String(identifier).toLowerCase();
  const user = ALL_VIRTUAL_USERS_BY_KEY.get(lower);
  if (!user) return null;
  const userPosts = getVirtualPostsByUsername(user._id);
  const buffedBase = getBuffedFollowersForUsername(user.username);
  return {
    ...user,
    posts: userPosts.map((p) => p._id),
    followers: [],
    following: [],
    archivedStories: [],
    isOnline: false,
    isPrivate: false,
    authType: "local",
    followersCount: buffedBase || 120 + (hashString(user._id) % 850),
    followingCount: 45 + (hashString(user.username) % 180),
    archivedStoriesCount: 0,
    hasStories: false,
    createdAt: new Date(REFERENCE_ANCHOR_MS - 120 * 86400000).toISOString(),
    updatedAt: new Date(REFERENCE_ANCHOR_MS).toISOString(),
  };
}

// 20-slot periodic reply count pattern: sums to 11 replies per 20 top-level threads
// At seedTopCount >= 64520, totalComments = seedTopCount + seedReplyCount >= 100006 (formats cleanly as "100k")
const VIRAL_REPLY_PATTERN = [2, 0, 1, 0, 0, 2, 0, 0, 1, 0, 2, 0, 0, 0, 1, 0, 2, 0, 0, 0];

function getViralSeedTopCount(idStr) {
  return 64520 + (hashString(`vl_top_${idStr}`) % 45);
}

function getViralReplyCountAt(idStr, index) {
  const phase = hashString(`phase_${idStr}`) % 20;
  return VIRAL_REPLY_PATTERN[(index + phase) % 20];
}

function computeViralCommentBaseLikes(postIdStr, topIndex, replyIndex = null) {
  if (replyIndex !== null && replyIndex !== undefined) {
    const h = hashString(`vl_rlike_${postIdStr}_${topIndex}_${replyIndex}`);
    if (topIndex < 5) return 12 + (h % 95);
    if (topIndex < 30) return h % 3 === 0 ? 0 : 1 + (h % 18);
    return h % 10 < 6 ? 0 : 1 + (h % 7);
  }
  const h = hashString(`vl_clike_${postIdStr}_${topIndex}`);
  if (topIndex < 5) return 450 + (h % 2400);
  if (topIndex < 25) return 45 + (h % 380);
  if (topIndex < 120) return 5 + (h % 65);
  return h % 10 < 4 ? 0 : 1 + (h % 18);
}

function generateViralCommentText(idStr, index, topic) {
  const rng = createRng(`vl_txt_${idStr}_${index}`);
  const topicComments = COMMENTS_BY_TOPIC[topic] || COMMENTS_BY_TOPIC.general;
  if (index < topicComments.length && index % 2 === 0) {
    return topicComments[index % topicComments.length];
  }
  const middles =
    VIRAL_MIDDLES_BY_TOPIC[topic] || VIRAL_MIDDLES_BY_TOPIC.general;
  const opener = pick(rng, VIRAL_OPENERS);
  const middle = pick(rng, middles);
  const ending = pick(rng, VIRAL_ENDINGS);
  return index % 3 === 0
    ? `${opener} ${ending}`
    : `${opener}, ${middle} ${ending}`;
}

function computeViralReplyCount(idStr, seedTopCount) {
  const fullBlocks = Math.floor(seedTopCount / 20);
  let seedReplyCount = fullBlocks * 11;
  for (let i = fullBlocks * 20; i < seedTopCount; i++) {
    seedReplyCount += getViralReplyCountAt(idStr, i);
  }
  return seedReplyCount;
}

/**
 * O(1) summary for post card counts (`seedTopCount`, `seedReplyCount`) without allocating 100k comment objects.
 */
export function getSeedCommentSummaryForPost(
  postId,
  postContext = {},
  vanlocUserId = null
) {
  const idStr = String(postId);
  if (hasPersistedBuffedComments(postContext)) {
    const seedTopCount = postContext.buffedCommentCount;
    const seedReplyCount =
      typeof postContext?.buffedReplyCount === "number" &&
      postContext.buffedReplyCount >= 0
        ? postContext.buffedReplyCount
        : computeViralReplyCount(idStr, seedTopCount);
    return { seedTopCount, seedReplyCount, isViral: true };
  }

  if (isVanlocPost(postContext, vanlocUserId)) {
    const seedTopCount = getViralSeedTopCount(idStr);
    const seedReplyCount = computeViralReplyCount(idStr, seedTopCount);
    return { seedTopCount, seedReplyCount, isViral: true };
  }

  const { seedTopCount, seedReplyCount } = getSeedCommentsForPost(
    postId,
    postContext
  );
  return { seedTopCount, seedReplyCount, isViral: false };
}

/**
 * O(count) paginated seed comment generator supporting both small posts and high-volume viral posts cleanly.
 */
export function getSeedCommentsSliceForPost(
  postId,
  postContext = {},
  startIndex = 0,
  count = 15,
  vanlocUserId = null
) {
  const idStr = String(postId);
  const customBuff = hasPersistedBuffedComments(postContext);
  if (!customBuff && !isVanlocPost(postContext, vanlocUserId)) {
    const { seedComments } = getSeedCommentsForPost(idStr, postContext);
    const sorted = [...seedComments].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );
    return sorted.slice(startIndex, startIndex + count);
  }

  const seedTopCount = customBuff
    ? postContext.buffedCommentCount
    : getViralSeedTopCount(idStr);
  const start = Math.max(0, startIndex);
  const end = Math.min(seedTopCount, start + Math.max(0, count));
  if (start >= end) return [];

  const topic = detectTopic(postContext);
  const postText = String(postContext?.caption || postContext?.desc || "");
  const postType = postContext?.type === "video" ? "video" : "image";
  const idHash = hashString(idStr);
  const postCreatedMs = postContext?.createdAt
    ? new Date(postContext.createdAt).getTime()
    : REFERENCE_ANCHOR_MS - 30 * 86400000;
  const topAnchorMs = Math.max(REFERENCE_ANCHOR_MS, postCreatedMs + 86400000);
  // Virtual posts: natural non-uniform timestamps (some comments right after posting, tail much later).
  const naturalWindowMs = Math.max(3600000, Math.min(topAnchorMs - postCreatedMs, 14 * 86400000));
  const minMs = Math.max(postCreatedMs + 45000, topAnchorMs - seedTopCount * 1000);
  const slotStep = Math.max(1000, (topAnchorMs - 180000 - postCreatedMs) / seedTopCount);

  const usedCommentKeys = new Set();
  const usedReplyKeys = new Set();
  const result = [];
  for (let i = start; i < end; i++) {
    const cRng = createRng(`vl_cmt_${idStr}_${i}`);
    const verifiedRank = getVerifiedSlotRank(i);
    const verifiedSlot = verifiedRank !== -1;
    const userIdx = (idHash + i * 104729) % ALL_COMMENTERS.length;
    const author = verifiedSlot
      ? VERIFIED_COMMENTERS[(idHash + verifiedRank * 5) % VERIFIED_COMMENTERS.length]
      : ALL_COMMENTERS[userIdx];
    const commentId = `vcmt_${idStr}_${i}`;
    const baseLikes = verifiedSlot
      ? 920 + (hashString(`vl_vlike_${idStr}_${i}`) % 3400)
      : computeViralCommentBaseLikes(idStr, i, null);

    const builtComment = buildContextualComment({
      postId: idStr,
      index: i,
      postText,
      topic,
      postType,
      isVerified: verifiedSlot,
      isHighVolume: true,
      usedKeys: usedCommentKeys,
    });
    const commentText = builtComment.text;

    // Strictly monotonic descending timestamp for deterministic pagination across high-volume rows
    const baseSlotMs = topAnchorMs - 180000 - i * slotStep;
    const jitter = Math.floor(cRng() * 0.6 * slotStep);
    let createdAtMs = Math.round(baseSlotMs - jitter);
    // For virtual posts, spread early comments near post creation and later ones with a decaying tail
    // so counts don't look machine-uniform.
    if (!customBuff && !isVanlocPost(postContext, vanlocUserId)) {
      const frac = seedTopCount > 1 ? i / (seedTopCount - 1) : 0;
      const skewed = Math.pow(frac, 1.55);
      createdAtMs = Math.round(
        Math.min(topAnchorMs - 60000, postCreatedMs + 60000 + skewed * (naturalWindowMs * 0.82) + (idHash + i * 131) % 7200000)
      );
    }

    const replyNum = getViralThreadReplyCount(idStr, i, verifiedSlot);
    const replies = [];
    let prevReplierUsername = author.username;
    for (let j = 0; j < replyNum; j++) {
      const replyId = `vcmt_${idStr}_${i}_r${j}`;
      const rRng = createRng(`vl_reply_${idStr}_${i}_${j}`);
      const authorReplied =
        j === 0 &&
        (verifiedSlot || (i < 20 && rRng() < 0.55)) &&
        postContext?.author?.username;
      const anotherVerifiedReplied =
        !authorReplied &&
        verifiedSlot &&
        (j === 3 || j === 8) &&
        rRng() < 0.75;

      let replyUser;
      if (authorReplied) {
        replyUser = {
          _id: postContext.author._id || author._id,
          username: postContext.author.username,
          fullName: postContext.author.fullName || postContext.author.username,
          profilePicture:
            postContext.author.profilePicture || author.profilePicture,
          checkMark: !!postContext.author.checkMark,
        };
      } else if (anotherVerifiedReplied) {
        replyUser =
          VERIFIED_COMMENTERS[
            (idHash + i * 5 + j * 3 + 1) % VERIFIED_COMMENTERS.length
          ];
      } else {
        replyUser =
          ALL_COMMENTERS[(userIdx + (j + 1) * 3571) % ALL_COMMENTERS.length];
      }

      const replyBaseLikes = authorReplied
        ? 180 + (hashString(`vl_arlike_${idStr}_${i}_${j}`) % 750)
        : anotherVerifiedReplied
        ? 45 + (hashString(`vl_vrlike_${idStr}_${i}_${j}`) % 260)
        : computeViralCommentBaseLikes(idStr, i, j);

      const rawReplyText = buildContextualReply({
        postId: idStr,
        index: i,
        replyIndex: j,
        postText,
        topic,
        postType,
        parentIntent: builtComment.intent,
        isAuthorReply: Boolean(authorReplied),
        parentGender: author.gender || "",
        usedKeys: usedReplyKeys,
      }).text;

      const mentionTarget =
        j === 0
          ? author.username
          : j % 3 === 0 && prevReplierUsername !== replyUser.username
          ? prevReplierUsername
          : author.username;

      const replyText =
        replyUser.username !== mentionTarget
          ? `@${mentionTarget} ${rawReplyText}`
          : rawReplyText;

      prevReplierUsername = replyUser.username;

      replies.push({
        _id: replyId,
        text: replyText,
        author: {
          _id: replyUser._id,
          username: replyUser.username,
          fullname: replyUser.fullName,
          fullName: replyUser.fullName,
          profilePicture: replyUser.profilePicture,
          checkMark: !!replyUser.checkMark,
          isVerified: !!replyUser.checkMark,
        },
        createdAt: new Date(createdAtMs + (j + 1) * 45000).toISOString(),
        baseLikes: replyBaseLikes,
        likeCount: replyBaseLikes,
        likes: replyBaseLikes,
        isLiked: false,
        parentId: commentId,
        replies: [],
        isSeed: true,
      });
    }

    result.push({
      _id: commentId,
      text: commentText,
      author: {
        _id: author._id,
        username: author.username,
        fullname: author.fullName,
        fullName: author.fullName,
        profilePicture: author.profilePicture,
        checkMark: !!author.checkMark,
        isVerified: !!author.checkMark,
      },
      createdAt: new Date(createdAtMs).toISOString(),
      baseLikes,
      likeCount: baseLikes,
      likes: baseLikes,
      isLiked: false,
      parentId: null,
      replies,
      isSeed: true,
    });
  }

  return result;
}

/**
 * Deterministically builds realistic seed comments + replies for standard posts (real non-vanloc & virtual posts).
 */
export function getSeedCommentsForPost(postId, postContext = {}) {
  const idStr = String(postId);
  const rng = createRng(`seed_comments_${idStr}`);
  const isVirtual = isVirtualPostId(idStr);
  const topic = detectTopic(postContext);

  const primaryPool = COMMENTS_BY_TOPIC[topic] || COMMENTS_BY_TOPIC.general;
  const combinedPool = [...primaryPool, ...COMMENTS_BY_TOPIC.general];

  // Virtual posts: content-specific comments correlated with caption/likes (varied per post).
  // Real posts keep their original seed pool and counts.
  const virtualLikes =
    typeof postContext?.baseLikes === "number"
      ? postContext.baseLikes
      : typeof postContext?.buffedLikes === "number"
      ? postContext.buffedLikes
      : 0;
  const virtualMediaCount = Array.isArray(postContext?.media) ? postContext.media.length : 1;
  const topCount = isVirtual
    ? computeVirtualCommentCount({
        postId: idStr,
        likes: virtualLikes,
        type: postContext?.type === "video" ? "video" : "image",
        mediaCount: virtualMediaCount,
      })
    : 14 + Math.floor(rng() * 13);
  const postText = String(postContext?.caption || postContext?.desc || "");
  const usedTexts = new Set();

  const postAuthorId =
    postContext?.author?._id?.toString?.() || postContext?.author?.toString?.() || "";
  const postCreatedMs = postContext?.createdAt
    ? new Date(postContext.createdAt).getTime()
    : REFERENCE_ANCHOR_MS - 10 * 86400000;
  const spanMs = Math.max(
    3600000,
    Math.min(REFERENCE_ANCHOR_MS - postCreatedMs, 20 * 86400000)
  );

  const usedUserIndices = new Set();
  const usedCommentKeys = new Set();
  const usedReplyKeys = new Set();
  const postType = postContext?.type === "video" ? "video" : "image";
  const seedComments = [];
  const seedLikeBaseMap = new Map();
  let seedReplyCount = 0;

  for (let i = 0; i < topCount; i++) {
    let userIdx = Math.floor(rng() * VIRTUAL_USERS.length);
    let attempts = 0;
    while (
      (usedUserIndices.has(userIdx) ||
        VIRTUAL_USERS[userIdx]._id === postAuthorId) &&
      attempts < 10
    ) {
      userIdx = (userIdx + 1) % VIRTUAL_USERS.length;
      attempts++;
    }
    usedUserIndices.add(userIdx);

    const author = VIRTUAL_USERS[userIdx];
    const commentId = `vcmt_${idStr}_${i}`;
    const createdAtMs = isVirtual
      ? new Date(
          buildVirtualCommentCreatedAt(
            postContext?.createdAt || new Date(postCreatedMs).toISOString(),
            topCount,
            i,
            idStr
          )
        ).getTime()
      : postCreatedMs + Math.floor(rng() * spanMs);

    const builtComment = buildContextualComment({
      postId: idStr,
      index: i,
      postText,
      topic,
      postType,
      isHighVolume: false,
      usedKeys: usedCommentKeys,
    });
    const text = builtComment.text;

    const baseLikes = isVirtual
      ? randomNonRoundLikeCount(`${idStr}:top:${i}`)
      : rng() < 0.35
      ? 0
      : 1 + Math.floor(rng() * 24);

    seedLikeBaseMap.set(commentId, baseLikes);

    const replies = [];
    const replyRoll = rng();
    if ((isVirtual ? replyRoll < 0.34 : replyRoll < 0.38)) {
      const replyNum = isVirtual
        ? (hashString(`rnum:${idStr}:${i}`) % 3 === 0 ? 2 : 1)
        : 1 + Math.floor(rng() * 3);
      for (let j = 0; j < replyNum; j++) {
        seedReplyCount++;
        const replyId = `vcmt_${idStr}_${i}_r${j}`;
        const isAuthorReply =
          j === 0 && postContext?.author?.username && rng() < (isVirtual ? 0.5 : 0.45);
        const replyUser = isAuthorReply
          ? {
              _id: postContext.author._id || author._id,
              username: postContext.author.username,
              fullName:
                postContext.author.fullName || postContext.author.username,
              profilePicture:
                postContext.author.profilePicture || author.profilePicture,
              checkMark: !!postContext.author.checkMark,
              isVerified: !!postContext.author.checkMark,
            }
          : VIRTUAL_USERS[(userIdx + j + 7) % VIRTUAL_USERS.length];

        const replyBaseLikes = isVirtual
          ? randomNonRoundLikeCount(`${idStr}:reply:${i}:${j}`) % 15
          : rng() < 0.5
          ? 0
          : 1 + Math.floor(rng() * 8);
        seedLikeBaseMap.set(replyId, replyBaseLikes);

        const rawReplyText = buildContextualReply({
          postId: idStr,
          index: i,
          replyIndex: j,
          postText,
          topic,
          postType,
          parentIntent: builtComment.intent,
          isAuthorReply: Boolean(isAuthorReply),
          parentGender: author.gender || "",
          usedKeys: usedReplyKeys,
        }).text;
        const replyText =
          j === 0 && replyUser.username !== author.username
            ? `@${author.username} ${rawReplyText}`
            : rawReplyText;

        replies.push({
          _id: replyId,
          text: replyText,
          author: {
            _id: replyUser._id,
            username: replyUser.username,
            fullname: replyUser.fullName,
            fullName: replyUser.fullName,
            profilePicture: replyUser.profilePicture,
            checkMark: !!replyUser.checkMark,
            isVerified: !!replyUser.checkMark,
          },
          createdAt: new Date(
            createdAtMs + (j + 1) * (120000 + Math.floor(rng() * 1800000))
          ).toISOString(),
          baseLikes: replyBaseLikes,
          likeCount: replyBaseLikes,
          likes: replyBaseLikes,
          isLiked: false,
          parentId: commentId,
          replies: [],
          isSeed: true,
        });
      }
    }

    seedComments.push({
      _id: commentId,
      text,
      author: {
        _id: author._id,
        username: author.username,
        fullname: author.fullName,
        fullName: author.fullName,
        profilePicture: author.profilePicture,
        checkMark: !!author.checkMark,
        isVerified: !!author.checkMark,
      },
      createdAt: new Date(createdAtMs).toISOString(),
      baseLikes,
      likeCount: baseLikes,
      likes: baseLikes,
      isLiked: false,
      parentId: null,
      replies,
      isSeed: true,
    });
  }

  return {
    seedComments,
    seedTopCount: seedComments.length,
    seedReplyCount,
    seedLikeBaseMap,
  };
}

export function findSeedCommentBaseLikes(commentId, isViralPost = false) {
  if (!isVirtualCommentId(commentId)) return 0;
  const stripped = commentId.replace(/^vcmt_/, "");
  const match = stripped.match(/^(.*?)_(\d+)(?:_r(\d+))?$/);
  if (!match) return 0;
  const postId = match[1];
  const topIndex = parseInt(match[2], 10);
  const replyIndex = match[3] !== undefined ? parseInt(match[3], 10) : null;

  const vpost = getVirtualPostById(postId);
  if (hasPersistedBuffedComments(vpost || {})) {
    // Read the generated row itself: verified and author replies have their own like ranges.
    const [top] = getSeedCommentsSliceForPost(postId, vpost, topIndex, 1);
    const row = replyIndex === null ? top : top?.replies?.find((r) => r._id === commentId);
    return row?.baseLikes || 0;
  }
  if (isViralPost) {
    return computeViralCommentBaseLikes(postId, topIndex, replyIndex);
  }

  const { seedLikeBaseMap } = getSeedCommentsForPost(postId, vpost || {});
  return seedLikeBaseMap.get(commentId) || 0;
}

export function buildPostMatchQuery(postId) {
  if (typeof postId === "string" && mongoose.Types.ObjectId.isValid(postId)) {
    return { $in: [postId, new mongoose.Types.ObjectId(postId)] };
  }
  return postId;
}
