// Deterministic realism engine for virtual (seeded) users, posts and seed comments.
// Pure data + hashing (no DB, no time-dependent randomness) so every render is stable.
// Only virtual content should use these builders; real users/posts/comments stay untouched.

function fnv1a(str, seed = 2166136261) {
  let h = seed >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function pick(seedStr, salt, arr) {
  return arr[fnv1a(`${seedStr}:${salt}`) % arr.length];
}

function lcFirst(text) {
  const t = String(text || "").trim();
  if (!t) return t;
  return t[0].toLowerCase() + t.slice(1);
}

export function stripEmoji(text) {
  return String(text || "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();
}

export function normalizeCaptionKey(text) {
  return stripEmoji(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Personas
// ---------------------------------------------------------------------------
export const PERSONA_CITIES = [
  "Hà Nội",
  "Sài Gòn",
  "Đà Nẵng",
  "Đà Lạt",
  "Huế",
  "Hải Phòng",
  "Nha Trang",
  "Cần Thơ",
  "Vũng Tàu",
  "Quy Nhơn",
  "Biên Hòa",
  "Buôn Ma Thuột",
];

export const PERSONA_JOBS = [
  { label: "nhân viên thiết kế", tag: "design" },
  { label: "lập trình viên", tag: "tech" },
  { label: "nhiếp ảnh gia", tag: "photo" },
  { label: "barista", tag: "coffee" },
  { label: "giáo viên", tag: "edu" },
  { label: "nhân viên marketing", tag: "mkt" },
  { label: "sinh viên", tag: "student" },
  { label: "đầu bếp", tag: "food" },
  { label: "kiến trúc sư", tag: "arch" },
  { label: "nhân viên kế toán", tag: "fin" },
  { label: "điều dưỡng", tag: "health" },
  { label: "nhạc sĩ tự do", tag: "music" },
  { label: "biên tập viên", tag: "book" },
  { label: "nhân viên văn phòng", tag: "office" },
  { label: "hướng dẫn viên du lịch", tag: "travel" },
  { label: "kỹ sư xây dựng", tag: "build" },
];

export const PERSONA_INTERESTS = [
  { label: "cà phê rang xay", tag: "coffee" },
  { label: "nhiếp ảnh phim", tag: "photo" },
  { label: "du lịch bụi", tag: "travel" },
  { label: "nấu ăn cuối tuần", tag: "food" },
  { label: "chạy bộ sáng sớm", tag: "run" },
  { label: "đọc sách giấy", tag: "book" },
  { label: "nghe nhạc acoustic", tag: "music" },
  { label: "vẽ màu nước", tag: "art" },
  { label: "chăm mèo", tag: "pet" },
  { label: "cắm hoa", tag: "flower" },
  { label: "cắm trại", tag: "camp" },
  { label: "đạp xe ven sông", tag: "bike" },
  { label: "phối đồ tối giản", tag: "fashion" },
  { label: "làm bánh", tag: "bake" },
  { label: "xem phim rạp", tag: "film" },
  { label: "tập gym", tag: "gym" },
];

const PERSONA_TONES = ["nhẹ nhàng", "hài hước", "ngắn gọn", "kể chuyện", "giản dị", "trầm lắng"];
const ACTIVE_PROFILES = [
  { id: "morning", hours: [7, 8, 9, 12, 13, 20, 21] },
  { id: "afternoon", hours: [11, 12, 13, 14, 17, 18, 20, 21, 22] },
  { id: "night", hours: [10, 11, 13, 19, 20, 21, 22, 23, 0] },
];

const BIO_FRAMES = [
  ({ job, city, interest }) => `${job[0].toUpperCase()}${job.slice(1)} ở ${city}, mê ${interest}.`,
  ({ job, city, interest }) => `Sống ở ${city}. ${job}, thích ${interest} mỗi cuối tuần.`,
  ({ job, city, interest }) => `${city} · ${job} · ${interest}.`,
  ({ job, city, interest }) => `Làm ${job} tại ${city}. Rảnh thì ${interest}.`,
  ({ job, city, interest }) => `Chuyện thường ngày của một ${job} ở ${city}. ${interest} là cách thư giãn.`,
  ({ job, city, interest }) => `Từng ${job}, giờ học ${interest}. Ở ${city}.`,
];

const BIO_HINTS = [
  ["Sài Gòn", "Sài Gòn"],
  ["Đà Lạt", "Đà Lạt"],
  ["Hà Nội", "Hà Nội"],
  ["Đà Nẵng", "Đà Nẵng"],
  ["biển", "Nha Trang"],
  ["núi", "Đà Lạt"],
  ["cafe", "Sài Gòn"],
  ["cà phê", "Sài Gòn"],
  ["coffee", "Hà Nội"],
  ["gym", "Sài Gòn"],
  ["chạy bộ", "Hà Nội"],
  ["skincare", "Sài Gòn"],
  ["baking", "Đà Lạt"],
  ["bánh", "Đà Lạt"],
  ["guitar", "Hà Nội"],
  ["nhạc", "Hà Nội"],
  ["du lịch", "Đà Nẵng"],
  ["travel", "Đà Nẵng"],
  ["film", "Sài Gòn"],
  ["chụp ảnh", "Đà Lạt"],
  ["photo", "Đà Lạt"],
];

const PERSONA_CACHE = new Map();

const JOB_HINTS = [
  ["nhiếp ảnh|photographer|photography", "nhiếp ảnh gia"],
  ["cà phê|cafe|coffee|barista", "barista"],
  ["gym|fitness|nutrition", "nhân viên văn phòng"],
  ["du lịch|travel|check-in|chuyến đi", "hướng dẫn viên du lịch"],
  ["nhạc|music|guitar|lo-fi|acoustic", "nhạc sĩ tự do"],
  ["design|thiết kế|ui/ux|motion", "nhân viên thiết kế"],
  ["art|vẽ|sketch|màu nước|tranh", "nhiếp ảnh gia"],
  ["code|dev|tech", "lập trình viên"],
  ["đọc sách|viết|book|notes", "biên tập viên"],
  ["baking|bánh|bếp|foodie|healthy", "đầu bếp"],
  ["kiến trúc|architecture", "kiến trúc sư"],
  ["chạy bộ|runner|running", "giáo viên"],
  ["skincare|cozy home", "nhân viên kế toán"],
  ["architecture|light", "kiến trúc sư"],
  ["product|sản phẩm", "nhân viên marketing"],
  ["film maker|đạo diễn", "nhạc sĩ tự do"],
  ["camping|núi|mountain", "kỹ sư xây dựng"],
  ["gia đình|family", "giáo viên"],
  ["hoa cỏ|flowers|hoa", "nhân viên marketing"],
  ["streetwear|sneakers|outfit", "nhân viên thiết kế"],
  ["cycling|đạp xe", "kỹ sư xây dựng"],
  ["biển|ocean|sunset|bình minh", "hướng dẫn viên du lịch"],
];
const INTEREST_HINTS = [
  ["cà phê|cafe|coffee|latte|matcha|trà", "cà phê rang xay"],
  ["ảnh|photo|film|chụp", "nhiếp ảnh phim"],
  ["du lịch|travel|chuyến đi|biển|núi|xê dịch|check-in", "du lịch bụi"],
  ["foodie|food|bánh|baking|trà chiều|healthy", "nấu ăn cuối tuần"],
  ["chạy bộ|runner|morning run", "chạy bộ sáng sớm"],
  ["đọc sách|book|viết|bookstore", "đọc sách giấy"],
  ["nhạc|music|guitar|lo-fi|acoustic", "nghe nhạc acoustic"],
  ["art|sketch|vẽ|màu nước|design", "vẽ màu nước"],
  ["mèo|cat", "chăm mèo"],
  ["hoa|flower", "cắm hoa"],
  ["camping|núi|mountain", "cắm trại"],
  ["cycling|đạp xe|bike", "đạp xe ven sông"],
  ["streetwear|sneakers|outfit|phong cách|minimalist", "phối đồ tối giản"],
  ["skincare|cozy", "cắm hoa"],
  ["gym|fitness|nutrition", "tập gym"],
  ["film|phim|director", "xem phim rạp"],
];

function resolveCuratedHint(hintBio) {
  const lower = String(hintBio || "").toLowerCase();
  if (!lower) return { city: null, job: null, interest: null };
  const cityHit = BIO_HINTS.find(([needle]) => lower.includes(needle));
  const jobHit = JOB_HINTS.find(([re, label]) => new RegExp(re, "i").test(lower));
  const interestHit = INTEREST_HINTS.find(([re, label]) => new RegExp(re, "i").test(lower));
  return {
    city: cityHit ? cityHit[1] : null,
    job: jobHit ? jobHit[1] : null,
    interest: interestHit ? interestHit[1] : null,
  };
}

export function buildPersona(seedStr, hintBio = "") {
  const key = `${seedStr}|${hintBio}`;
  const cached = PERSONA_CACHE.get(key);
  if (cached) return cached;

  const h = fnv1a(seedStr);
  const hints = resolveCuratedHint(hintBio);
  // Curated personas follow their original bio hints (city/job/interest); fallback to hash pools.
  const city = hints.city || PERSONA_CITIES[(h >>> 0) % PERSONA_CITIES.length];
  const job =
    (hints.job && PERSONA_JOBS.find((j) => j.label === hints.job)) ||
    PERSONA_JOBS[fnv1a(`${seedStr}:job`) % PERSONA_JOBS.length];
  const interest =
    (hints.interest && PERSONA_INTERESTS.find((i) => i.label === hints.interest)) ||
    PERSONA_INTERESTS[fnv1a(`${seedStr}:interest`) % PERSONA_INTERESTS.length];
  const tone = PERSONA_TONES[fnv1a(`${seedStr}:tone`) % PERSONA_TONES.length];
  const active = ACTIVE_PROFILES[fnv1a(`${seedStr}:active`) % ACTIVE_PROFILES.length];
  const persona = {
    city,
    job,
    interest,
    tone,
    activeHours: active.hours,
    activeProfile: active.id,
    weeklyOffsets: active.hours.map((hr, i) => (hr + (fnv1a(`${seedStr}:slot${i}`) % 3)) % 24),
  };
  PERSONA_CACHE.set(key, persona);
  return persona;
}

// Position-based unique bio for extended users (bijection over 16*12*16 = 3072 combos).
export function buildIndexedBio(idx, seedStr = "") {
  const interest = PERSONA_INTERESTS[idx % 16];
  const city = PERSONA_CITIES[Math.floor(idx / 16) % 12];
  const job = PERSONA_JOBS[Math.floor(idx / 192) % 16];
  const curatedCount = 4;
  const extendedFrames = BIO_FRAMES.slice(curatedCount);
  const frame = extendedFrames[idx % extendedFrames.length];
  const bio = frame({ job: job.label, city, interest: interest.label });
  return bio.length <= 150 ? bio : bio.slice(0, 147).trimEnd() + "...";
}

const HABITS = [
  "Hay đăng ảnh buổi tối.", "Sáng thường ghé quán gần nhà.", "Cuối tuần hay đi bộ ven sông.",
  "Thích chụp ảnh lúc nắng xiên.", "Đi đâu cũng mang theo sổ nhỏ.", "Chụp ảnh phim là chính.",
  "Hay ngồi quán quen góc cửa sổ.", "Thường về thăm nhà vào cuối tháng.", "Đi làm về là vào bếp.",
  "Nghe nhạc acoustic lúc làm việc.", "Thích đi dạo khi trời mát.", "Hay quay clip ngắn buổi chiều.",
  "Thích ngắm mây trên đường về.", "Sáng nào cũng pha một ly cà phê.", "Cuối tuần đi chợ hoa sớm.",
  "Hay chạy bộ sáng sớm.", "Thường ngồi lại văn phòng muộn.", "Thích vẽ lúc trời mưa.",
  "Hay đi cà phê một mình.", "Thích chụp biển khi sóng lặng.", "Đi đâu cũng tìm quán cà phê.",
  "Cuối tuần hay nấu ăn cho bạn bè.", "Thích leo núi lúc sáng sớm.", "Hay ghi chú lại những gì nhìn thấy.",
  "Thích đạp xe ven sông.", "Hay nghe podcast khi lái xe.", "Thường đọc sách trước khi ngủ.",
  "Thích cắm hoa mỗi cuối tuần.", "Hay đi xem phim một mình.", "Thích phối đồ tối giản.",
  "Hay dậy sớm ngắm bình minh.", "Đi làm về là tập gym.", "Thích chụp ảnh đường phố.",
  "Cuối tuần ra ngoại thành dạo.", "Hay làm bánh vào trời mưa.", "Thích ngắm hoàng hôn từ trên cao.",
  "Sáng nào cũng ra ban công uống trà.", "Hay đi làm sớm để tránh kẹt xe.", "Thích ghi lại chuyến đi bằng ảnh.",
  "Hay ghé quán cũ mỗi chiều.", "Thích đi cắm trại cuối tuần.", "Thường gọi trà đá sau giờ làm.",
  "Hay chụp ảnh bằng điện thoại.", "Thích đọc báo vào buổi sáng.", "Đi đâu cũng tìm chỗ chụp ảnh.",
  "Cuối tuần hay đi thư viện.", "Thích đạp xe mỗi chiều.", "Hay ngồi sân thượng ngắm phố.",
  "Thường ghé chợ hoa vào dịp lễ.", "Thích nghe nhạc cũ mỗi tối.", "Hay đi bộ dọc kênh buổi sáng.",
  "Thích chụp ảnh mưa.", "Cuối tuần nấu mì cho cả nhà.", "Hay dạo phố đêm khi rảnh.",
  "Thích viết nhật ký ngắn.", "Thường đi chơi xa mỗi tháng một lần.", "Thích ngắm cây thay lá.",
];

export function buildPersonaBio(user, index = null) {
  const seed = String(user?._id || user?.username || "");
  if (Number.isFinite(index) && index >= 0) {
    const base = buildIndexedBio(index, seed).replace(/\.$/, "");
    const habit = HABITS[index % HABITS.length];
    const withHabit = `${base}. ${habit}`;
    return withHabit.length <= 150 ? withHabit : base.slice(0, 147).trimEnd() + "...";
  }
  const persona = buildPersona(seed, user?.bio || "");
  const frame = BIO_FRAMES[fnv1a(`${seed}:bioframe`) % 4];
  const base = frame({
    job: persona.job.label,
    city: persona.city,
    interest: persona.interest.label,
  }).replace(/\.$/, "");
  const habit = HABITS[fnv1a(`${seed}:habit`) % HABITS.length];
  const bio = `${base}. ${habit}`;
  return bio.length <= 150 ? bio : bio.slice(0, 147).trimEnd() + "...";
}

// ---------------------------------------------------------------------------
// Timestamps, captions, engagement
// ---------------------------------------------------------------------------
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const WEEKDAY_WORDS = ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];

function vnParts(ms) {
  const d = new Date(ms + VN_OFFSET_MS);
  return {
    weekday: WEEKDAY_WORDS[d.getUTCDay()],
    hour: d.getUTCHours(),
    day: d.getUTCDate(),
  };
}

function periodWord(hour) {
  if (hour < 6) return "tối";
  if (hour < 11) return "sáng";
  if (hour < 14) return "trưa";
  if (hour < 18) return "chiều";
  return "tối";
}

export function buildVirtualCreatedAt(seedStr, daysAgo, anchorMs) {
  const persona = buildPersona(seedStr);
  const baseMs = anchorMs - Math.max(0.15, daysAgo) * 86400000;
  const parts = vnParts(baseMs);
  const hour = persona.activeHours[fnv1a(`hour:${seedStr}`) % persona.activeHours.length];
  const minute = 3 + (fnv1a(`min:${seedStr}`) % 55);
  // Construct local time on the same VN calendar day, then convert back to UTC epoch.
  const localMidnightUtc =
    Date.UTC(
      new Date(baseMs + VN_OFFSET_MS).getUTCFullYear(),
      new Date(baseMs + VN_OFFSET_MS).getUTCMonth(),
      parts.day
    ) - VN_OFFSET_MS;
  let ms = localMidnightUtc + (hour % 24) * 3600000 + minute * 60000;
  if (ms > anchorMs - 20 * 60000) {
    ms = anchorMs - (30 + (fnv1a(`clamp:${seedStr}`) % 240)) * 60000;
  }
  return new Date(ms).toISOString();
}

const TOPIC_HASHTAGS = {
  travel: ["#dulich", "#khoanhkhacviet", "#chuyendi"],
  coffee: ["#caphesang", "#quencafe", "#coffeetime"],
  nature: ["#thiennhien", "#xanh", "#thugian"],
  work: ["#lamviec", "#worksetup", "#productivity"],
  lifestyle: ["#thuongngay", "#vibes", "#cuoituan"],
  art: ["#ve", "#sketch", "#art"],
  general: ["#daily", "#khoanhkhac"],
};

const CAPTION_FRAMES = [
  ({ core, city, moment, day }) => `${core} — ${moment} ở ${city}, ngày ${day}.`,
  ({ core, city, moment, hour }) => `${moment} ${hour}h ở ${city}, ${lcFirst(core)}.`,
  ({ core, city, interest, author }) => `${core}. ${author} dạo ${city} thêm vòng nữa rồi tính.`,
  ({ core, city, moment }) => `Mới chụp lúc ${lcFirst(moment.replace(/^(sáng|trưa|chiều|tối)\s/, ""))} ${moment.split(" ")[0]} ${city}: ${lcFirst(core)}.`,
  ({ core, city, interest, day }) => `${core} — chuyện ${interest} quen thuộc ở ${city}, ngày ${day}.`,
  ({ core, moment }) => `Lưu lại ${lcFirst(moment)}: ${lcFirst(core)}.`,
  ({ core, city, day }) => `${core}. Góc ${city} quen, lần này ghé ngày ${day}.`,
  ({ core, moment, hour }) => `${core}. ${moment} ${hour}h ngồi lại chút một mình.`,
  ({ core, city, interest, hour }) => `${core} · ${city}, ${interest}, ${hour}h.`,
  ({ core, city, hour }) => `Đi ngang ${city} lúc ${hour}h, ghi lại vài giây: ${lcFirst(core)}.`,
  ({ core, city, moment }) => `Ngày thường ở ${city}, ${moment}: ${lcFirst(core)}.`,
  ({ core, moment, hour }) => `${lcFirst(moment)}, ${hour}h: ${lcFirst(core)}.`,
  ({ core, city, moment }) => `Vài giây ${moment} ở ${city}: ${lcFirst(core)}.`,
  ({ core, interest, day }) => `Có chút ${interest}, ngày ${day}, rồi lưu lại: ${lcFirst(core)}.`,
  ({ core, city, day }) => `${lcFirst(core)} — lần này ghé ${city} ngày ${day} đúng lúc trời đẹp.`,
  ({ core, city, interest }) => `Một ${lcFirst(city)} chậm rãi: ${lcFirst(core)}, có ${interest} đi kèm.`,
];



const CAPTION_TAILS_BY_TOPIC = {
  travel: ["Lần sau chắc quay lại lâu hơn.", "Thời tiết hôm đó đẹp hiếm có.", "Đi về mà vẫn nhớ."],
  coffee: ["Quán nhỏ, nhạc nhẹ, ngồi lâu không ai đuổi.", "Gọi thêm ly thứ hai.", "Góc này sáng đẹp nhất buổi sáng."],
  nature: ["Gió mát, tiếng chim kêu rõ.", "Đi bộ một vòng rồi mới về.", "Không khí trong quá, hít thở là thấy dễ chịu."],
  work: ["Xong một việc trong danh sách.", "Đeo tai nghe là vào guồng.", "Cố thêm chút nữa rồi nghỉ."],
  lifestyle: ["Hôm nay khá là ổn.", "Tuần này trôi chậm hơn mọi khi.", "Cứ bình thường thôi là được."],
  art: ["Còn dang dở, mai vẽ tiếp.", "Mực loang tự nhiên hơn mong đợi.", "Chưa hài lòng lắm nhưng giữ làm kỷ niệm."],
  general: ["Lưu lại cho vui.", "Một ngày bình thường.", "Mai xem lại chắc thấy hay hơn."],
};

const CAPTION_EMOJIS_BY_TOPIC = {
  travel: ["", "", "", "🧭"],
  coffee: ["", "", "", "☕"],
  nature: ["", "", "", "🌿"],
  work: ["", "", "", "💻"],
  lifestyle: ["", "", "", "🤍"],
  art: ["", "", "", "🎨"],
  general: ["", "", "", "✨"],
};

export function buildVirtualCaption({
  postId,
  baseCaption,
  topic = "lifestyle",
  type = "image",
  mediaCount = 1,
  authorSeed = "",
  authorName = "",
  createdAt,
}) {
  const coreBase = stripEmoji(baseCaption).replace(/[.!?]+$/, "").trim();
  const core = coreBase || (type === "video" ? "Một đoạn clip ngắn trong ngày" : "Một khoảnh khắc nhỏ trong ngày");
  const persona = buildPersona(authorSeed || postId);
  const ms = createdAt ? new Date(createdAt).getTime() : Date.now();
  const parts = vnParts(Number.isNaN(ms) ? Date.now() : ms);
  const moment = `${periodWord(parts.hour)} ${parts.weekday}`;
  const frame = CAPTION_FRAMES[fnv1a(`${postId}:frame`) % CAPTION_FRAMES.length];
  const firstName = String(authorName || "").trim().split(/\s+/).pop() || "mình";
  let text = frame({
    core,
    city: persona.city,
    moment,
    interest: persona.interest.label,
    author: firstName,
    day: parts.day,
    hour: parts.hour,
  });

  const introRoll = fnv1a(`${postId}:intro`) % 100;
  if (introRoll < 20) {
    const intros = [
      "Hôm nay thử chụp kiểu khác: ",
      "Ghi chú ngày hôm đó: ",
      "Chuyện hôm qua, kể lại cho vui: ",
      "Một chút thôi: ",
      "Không có gì đặc biệt, chỉ là ",
    ];
    text = `${intros[fnv1a(`${postId}:intropick`) % intros.length]}${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  }
  if (mediaCount > 1) {
    const carouselRoll = fnv1a(`${postId}:carousel`) % 100;
    if (carouselRoll < 14) text = `${mediaCount} tấm trong một buổi. ${text}`;
    else if (carouselRoll < 26) text = `${text.replace(/\.$/, "")}, chọn ${mediaCount} tấm thấy ưng nhất.`;
    else if (carouselRoll < 34) text = `${text} Bộ này có ${mediaCount} khung.`;
  }
  if (fnv1a(`${postId}:tail`) % 100 < 24) {
    const tails = CAPTION_TAILS_BY_TOPIC[topic] || CAPTION_TAILS_BY_TOPIC.general;
    text = `${text.replace(/\.$/, "")}. ${tails[fnv1a(`${postId}:tailpick`) % tails.length]}`;
  }
  const emojiPool = CAPTION_EMOJIS_BY_TOPIC[topic] || CAPTION_EMOJIS_BY_TOPIC.general;
  const emoji = emojiPool[fnv1a(`${postId}:emoji`) % emojiPool.length];
  if (emoji) text = `${text} ${emoji}`;
  const tagPool = TOPIC_HASHTAGS[topic] || TOPIC_HASHTAGS.general;
  const hashtagRoll = fnv1a(`${postId}:tag`) % 100;
  if (hashtagRoll < 18) {
    text = `${text} ${tagPool[fnv1a(`${postId}:tag1`) % tagPool.length]}`;
  } else if (hashtagRoll < 23) {
    const a = tagPool[fnv1a(`${postId}:tag1`) % tagPool.length];
    let b = tagPool[fnv1a(`${postId}:tag2`) % tagPool.length];
    if (b === a) b = TOPIC_HASHTAGS.general[fnv1a(`${postId}:tag2b`) % 2];
    text = `${text} ${a} ${b}`;
  }
  return text.replace(/\s{2,}/g, " ").slice(0, 420);
}

const TOPIC_ENGAGEMENT_WEIGHT = {
  travel: 1.35,
  nature: 1.2,
  lifestyle: 1.1,
  coffee: 0.92,
  art: 0.95,
  work: 0.72,
  general: 0.85,
};

function avoidRoundNumber(n) {
  if (n < 12) return n;
  const ref = Math.round(n / 10) * 10;
  if (n !== ref) return n;
  return n + 3 + (n % 7);
}

export function computeVirtualBaseLikes({
  postId,
  type = "image",
  topic = "lifestyle",
  mediaCount = 1,
  caption = "",
  authorSeed = "",
}) {
  const h = fnv1a(`likes:${postId}`);
  const personaRoll = fnv1a(`tier:${authorSeed || postId}`) % 100;
  const tier = personaRoll < 8 ? 4.2 : personaRoll < 25 ? 2.2 : personaRoll < 60 ? 1.25 : 0.75;
  const topicW = TOPIC_ENGAGEMENT_WEIGHT[topic] || TOPIC_ENGAGEMENT_WEIGHT.general;
  const typeW = type === "video" ? 1.35 : 1;
  const carouselW = 1 + 0.11 * Math.max(0, (mediaCount || 1) - 1);
  const len = String(caption || "").length;
  const qualityW = len < 20 ? 0.8 : len > 140 ? 0.93 : 1.05;
  const jitter = 0.62 + (h % 1000) / 1000 * 0.86;
  const raw = 46 * tier * topicW * typeW * carouselW * qualityW * jitter;
  return avoidRoundNumber(Math.max(11, Math.round(raw)));
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------
const CUE_RULES = [
  [/biển|sóng|đại dương|vitamin sea/i, "mặt biển xanh"],
  [/hồ/i, "mặt hồ phẳng lặng"],
  [/núi|đồi|rừng|thung lũng|sương/i, "mảng núi rừng"],
  [/hoàng hôn|mặt trời lặn|chiều tà/i, "bầu trời hoàng hôn"],
  [/bình minh|sáng sớm|nắng sớm/i, "nắng sớm"],
  [/hoa/i, "chùm hoa"],
  [/mưa/i, "cơn mưa"],
  [/thác/i, "dòng thác"],
  [/cánh đồng|lúa/i, "cánh đồng"],
  [/latte|cappuccino|bạc xỉu|trà sữa|matcha|trà/i, "ly nước"],
  [/cà phê|cafe|coffee|espresso/i, "tách cà phê"],
  [/bánh|pizza|món ăn|ăn|bữa|trà chiều/i, "món ăn"],
  [/sách|truyện|đọc/i, "cuốn sách"],
  [/mèo/i, "bé mèo"],
  [/deadline|setup|dự án|làm việc|văn phòng|team|brainstorm/i, "góc làm việc"],
  [/phố|thành phố|đèn|đường|dạo/i, "con phố"],
  [/chuyến bay|sân bay|máy bay|du lịch|chuyến đi/i, "chuyến đi"],
  [/xe|cung đường|lái/i, "cung đường"],
  [/sao|bầu trời đêm|đêm/i, "bầu trời đêm"],
  [/bạn bè|hội bạn|tụ tập/i, "buổi tụ tập"],
  [/outfit|thời trang|phong cách|sneakers/i, "bộ đồ"],
  [/tranh|vẽ|sketch|mực/i, "nét vẽ"],
  [/clip|video|thước phim|quay/i, "khung hình"],
  [/nắng|trời xanh|mây/i, "ánh nắng"],
];

const FALLBACK_CUES = {
  travel: ["khung cảnh này", "chuyến đi này"],
  coffee: ["ly nước này", "góc quán này"],
  nature: ["khung cảnh này", "màu xanh này"],
  work: ["góc làm việc này", "bàn làm việc này"],
  art: ["tác phẩm này", "nét vẽ này"],
  lifestyle: ["khung hình này", "khoảnh khắc này"],
  video: ["đoạn clip này", "khung hình này"],
  general: ["bức ảnh này", "khung hình này"],
};

export function extractCues(text, topic = "lifestyle") {
  const source = stripEmoji(text);
  const cues = [];
  for (const [re, cue] of CUE_RULES) {
    if (re.test(source) && !cues.includes(cue)) cues.push(cue);
  }
  if (cues.length === 0) {
    const pool = FALLBACK_CUES[topic] || FALLBACK_CUES.general;
    cues.push(pool[fnv1a(`cue:${source}`) % pool.length]);
  }
  return cues.slice(0, 3);
}

const COMMENT_OPENERS = [
  ({ cue }) => `${cue} lên hình đẹp thật, bạn chụp lúc mấy giờ vậy?`,
  ({ cue }) => `nhìn ${cue} mà thấy cả buổi chiều dịu hẳn`,
  ({ cue }) => `${cue} với ${"{{cue2}}"} ghép lại hợp ghê, góc này bạn đứng đâu?`,
  ({ cue }) => `mê ${cue} quá, hôm nào rảnh chụp thêm bộ nữa nha`,
  ({ cue }) => `${cue} nhìn ngoài đời chắc còn đẹp hơn`,
  ({ cue }) => `khoảnh khắc ${cue} bị bắt dính là hay rồi`,
  ({ cue }) => `ánh sáng trên ${cue} hơi bị đẹp nha`,
  ({ cue }) => `chỗ ${cue} này nhìn quen quen, hình như gần chỗ mình`,
  ({ cue }) => `lưu lại vì ${cue}, hôm nào đi thử`,
  ({ cue }) => `cái ${cue} làm cả khung hình nổi hẳn lên`,
  ({ cue }) => `xem ${cue} xong tự nhiên muốn ra ngoài dạo một vòng`,
  ({ cue }) => `màu ${cue} lên tự nhiên, không bị gắt`,
  ({ cue }) => `${"{{cue2}}"} với ${cue} là đủ bộ`,
  ({ cue }) => `đứng trước ${cue} chắc thấy nhẹ cả người`,
  ({ cue }) => `tấm ${cue} này mà in ra để bàn thì hết nước chấm`,
  ({ cue }) => `cứ ${cue} là thấy tâm trạng dễ chịu liền`,
  ({ cue }) => `${cue} nhìn mát mắt ghê`,
  ({ cue }) => `góc máy ${cue} hơi lạ, hay đó`,
  ({ cue }) => `chụp ${cue} bằng máy gì vậy, màu trong quá`,
  ({ cue }) => `cứ để ${cue} tự nhiên là đẹp nhất`,
  ({ cue }) => `${cue} nhìn thật, không bị chỉnh quá tay`,
  ({ cue }) => `điểm hay của tấm này là ${cue}`,
  ({ cue }) => `bắt được ${cue} lúc này hơi bị khó đó`,
  ({ cue }) => `nhờ ${cue} mà bức này có hồn hẳn`,
  ({ cue }) => `${cue} + ánh nắng này là hiếm khi gặp`,
  ({ cue }) => `mình lưu lại vì ${cue}, nhìn hoài không chán`,
  ({ cue }) => `nếu bớt người qua lại thì ${cue} còn đẹp hơn`,
  ({ cue }) => `${cue} trông ngon mắt thật sự`,
  ({ cue }) => `chỗ ${cue} là chỗ mình hay ghé mỗi cuối tuần`,
  ({ cue }) => `${cue} hôm nay có vẻ yên bình nhỉ`,
  ({ cue }) => `video dừng đúng chỗ có ${cue} nhìn hay ghê`,
  ({ cue }) => `${cue} hiện lên rõ, chất lượng thật`,
];

const COMMENT_TAILS = [
  "",
  "",
  "",
  " nha!",
  " đó.",
  " ạ.",
  " thật sự.",
  " ghê.",
  " haha.",
  " luôn.",
  " ổn áp.",
  " hơi bị mê.",
  " nha bạn ơi.",
  " mà nhìn cũng buồn cười.",
  " làm nhớ nhà ghê.",
  " là biết người chụp có tâm.",
  " đúng gu mình.",
  " nhìn là muốn ghé liền.",
];

const COMMENT_PREFIXES = [
  "",
  "",
  "",
  "Nói thật là ",
  "Mới xem lại ",
  "Lướt qua thấy ",
  "Lần đầu thấy ",
  "Cá nhân mình ",
  "Nếu được chọn thì ",
  "Hôm nay ",
  "Đợi mãi mới thấy ",
  "Góp ý nhỏ là ",
  "Thoáng qua ",
  "Cứ nghĩ mãi về ",
  "Có một điều là ",
  "Thật lòng thì ",
  "Mình thì ",
  "Cả nhà ơi ",
];

const COMMENT_MOODS = ["none", "none", "none", "none", "city", "time", "hub", "fav"];
const COMMENT_DETAILS = [
  "", "", "", "", "", "", "", "",
  " Màu lên thật.", " Góc này hợp ghê.", " Chụp bằng máy gì vậy.", " Đúng thời điểm luôn.",
  " Hôm đó chắc vui lắm.", " Nhìn là thấy thư thái.", " Bạn hay đi chụp một mình à.", " Lần sau rủ thêm bạn đi.",
  " Đăng thêm nhiều tấm nữa nha.", " Có dịp mình cũng thử góc này.", " Nắng thế này là hiếm.", " Trời lúc đó chắc mát.",
  " Tấm này chắc tốn công lắm.", " Màu này không chỉnh gì à.", " Lưu làm hình nền được đó.", " Nhìn là biết bạn có tâm.",
];
const COMMENT_WEATHERS = ["đẹp", "mát", "nhiều mây", "nắng nhẹ", "se lạnh", "oi"];

const COMMENT_ADDONS = [
  "",
  "",
  "",
  "",
  " Giữ nguyên không chỉnh thì hay nhất.",
  " Hôm nào qua chỉ mình góc chụp với.",
  " Có cảm giác như đang đứng đó luôn.",
  " Dạo này thấy bạn lên hình đều ghê.",
  " Thu qua đông tới, chắc lại nhớ mùa này.",
  " Mình vừa lưu vào danh sách đi thử.",
  " Góc này đi sáng sớm chắc rất yên tĩnh.",
  " Để ý kỹ mới thấy chi tiết hay.",
  " Chắc phải dậy sớm mới gặp được cảnh này.",
  " Màu thật thế này đăng ảnh cũng đều đẹp.",
];

const REPLY_FRAMES = [
  ({ cue }) => `cảm ơn bạn nhiều, hôm đó ${cue} đẹp thật.`,
  ({ cue }) => `${cue} là thứ mình săn mãi mới gặp đó.`,
  ({ cue }) => `đúng rồi, ${cue} làm cả ngày vui hẳn.`,
  ({ cue }) => `hôm nào đi chung nhé, mình dẫn tới chỗ ${cue}.`,
  ({ cue }) => `mình cũng thích bức có ${cue} nhất đó.`,
  ({ cue }) => `cảm ơn bạn ghé xem nha, ${cue} hôm đó may mà chụp kịp.`,
  ({ cue }) => `góc ${cue} đó mình tình cờ thấy, chụp liền luôn.`,
  ({ cue }) => `${cue} hôm đó còn đẹp hơn trên hình nữa đó.`,
  ({ cue }) => `bạn qua chơi thì mình chỉ chỗ ${cue} cho.`,
  ({ cue }) => `nghe bạn nói về ${cue} là thấy vui rồi.`,
];

const TOPIC_EXTRA_CUES = {
  coffee: ["ly nước", "góc quán"],
  travel: ["cung đường", "chuyến đi"],
  nature: ["màu xanh", "khoảng trời"],
  work: ["góc bàn", "màn hình"],
  art: ["bản vẽ", "màu nước"],
  lifestyle: ["khoảnh khắc", "góc phố"],
  general: ["khung hình", "bức ảnh"],
};

function expandCue2(cue, cue2, topic) {
  if (cue2 && cue2 !== cue) return cue2;
  const extras = TOPIC_EXTRA_CUES[topic] || TOPIC_EXTRA_CUES.general;
  return extras[0];
}

const COMMENT_CLOSERS = [
  "",
  "",
  " nha!",
  " đó.",
  " ạ.",
  " thật sự.",
  " ghê.",
  " haha.",
];

export function randomNonRoundLikeCount(seedStr) {
  const h = fnv1a(`cmtlike:${seedStr}`);
  const r = h % 100;
  if (r < 38) return 0;
  if (r < 78) return 1 + (h % 11);
  return 12 + (h % 47);
}

export function computeVirtualCommentCount({ postId, likes = 50, type = "image", mediaCount = 1 }) {
  const h = fnv1a(`ccount:${postId}`);
  // Typical community comment ratio is roughly 1-2% of likes, with a floor for small posts
  // and occasional quieter/busier posts so counts never look uniform.
  const ratio = 0.012 + (h % 1000) / 1000 * 0.016;
  let base = Math.round(likes * ratio) + 1 + (h % 3);
  if (likes >= 400) base = Math.round(base * 1.35);
  if (mediaCount > 1) base += h % 3 === 0 ? 1 : 0;
  if (type === "video") base += 1 + (h % 2);
  const jitterRoll = h % 100;
  if (jitterRoll < 10) base = Math.max(1, base - 1 - (h % 2));
  else if (jitterRoll > 90) base += 1 + (h % 3);
  return Math.max(1, Math.min(base, 45));
}

export function buildVirtualCommentText({ postId, index, postText = "", topic = "lifestyle", postType = "image" }) {
  const cues = extractCues(postText, topic);
  const seed = `${postId}:c:${index}`;
  const frame = COMMENT_OPENERS[fnv1a(`${seed}:f`) % COMMENT_OPENERS.length];
  const cue = cues[fnv1a(`${seed}:c1`) % cues.length];
  const cue2 = expandCue2(cue, cues[(fnv1a(`${seed}:c2`) % cues.length)], topic);
  let text = frame({ cue, cue2 }).replace("{{cue2}}", cue2);
  text += COMMENT_CLOSERS[fnv1a(`${seed}:cl`) % COMMENT_CLOSERS.length];
  const prefix = COMMENT_PREFIXES[fnv1a(`${seed}:pre`) % COMMENT_PREFIXES.length];
  if (prefix) {
    text = `${prefix}${text.charAt(0).toLowerCase()}${text.slice(1)}`;
  }
  const detail = COMMENT_DETAILS[fnv1a(`${seed}:detail`) % COMMENT_DETAILS.length];
  if (detail) text += detail;
  const mood = COMMENT_MOODS[fnv1a(`${seed}:mood`) % COMMENT_MOODS.length];
  const city = PERSONA_CITIES[fnv1a(`${seed}:city`) % PERSONA_CITIES.length];
  if (mood === "city") text = `${text} Ở ${city} chỗ này cũng có nha.`;
  else if (mood === "time") text = `${text} Hôm đó chắc trời ${COMMENT_WEATHERS[fnv1a(`${seed}:w`) % COMMENT_WEATHERS.length]}.`;
  else if (mood === "hub") text = `${text} Ai đi chung không.`;
  else if (mood === "fav" && fnv1a(`${seed}:add`) % 100 < 22) {
    text += COMMENT_ADDONS[fnv1a(`${seed}:addpick`) % COMMENT_ADDONS.length];
  }
  text = text.replace(/\s{2,}/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function buildVirtualReplyText({ postId, index, replyIndex = 0, postText = "", topic = "lifestyle" }) {
  const cues = extractCues(postText, topic);
  const seed = `${postId}:r:${index}:${replyIndex}`;
  const cue = cues[fnv1a(`${seed}:c`) % cues.length];
  const frame = REPLY_FRAMES[fnv1a(`${seed}:f`) % REPLY_FRAMES.length];
  return frame({ cue });
}

export function buildVirtualCommentCreatedAt(postCreatedAt, count, index, seedStr) {
  const postMs = postCreatedAt ? new Date(postCreatedAt).getTime() : Date.now() - 3 * 86400000;
  const windowMs = Math.max(3600000, Math.min(Date.now() - postMs, 6 * 86400000));
  const h = fnv1a(`ctime:${seedStr}`);
  // Replies and comments spread across the following hours/days, never before post creation.
  const offset = Math.floor(((index + 1) / (count + 2)) * windowMs * 0.9) + (h % 900000);
  return new Date(Math.min(Date.now() - 60000, postMs + 300000 + offset)).toISOString();
}
