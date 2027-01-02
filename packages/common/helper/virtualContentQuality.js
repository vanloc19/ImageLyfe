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

function capFirst(text) {
  const t = String(text || "").trim();
  if (!t) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function normalizeSentence(text) {
  let out = String(text || "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/([.!?]){2,}/g, "$1")
    .replace(/([?!])\s*(nha|nhé|ạ|đó|ghê|luôn|haha|thật sự)[.!?]*$/i, "$1")
    .replace(/([.!?])\s+([\p{Ll}])/gu, (_, punct, ch) => `${punct} ${ch.toUpperCase()}`)
    .trim();
  if (!out) return "";
  out = capFirst(out);
  return out;
}

function vnParts(ms) {
  const d = new Date(ms + VN_OFFSET_MS);
  return {
    weekday: WEEKDAY_WORDS[d.getUTCDay()],
    hour: d.getUTCHours(),
    day: d.getUTCDate(),
    month: d.getUTCMonth() + 1,
  };
}

function periodWord(hour) {
  if (hour < 6) return "khuya";
  if (hour < 11) return "sáng";
  if (hour < 14) return "trưa";
  if (hour < 18) return "chiều";
  return "tối";
}

function lightWord(hour) {
  if (hour < 6) return "ánh đèn đêm";
  if (hour < 9) return "nắng sớm dịu";
  if (hour < 12) return "nắng lên trong";
  if (hour < 15) return "nắng trưa rõ nét";
  if (hour < 18) return "nắng xiên chiều";
  return "ánh đèn phố";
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
  travel: ["#dulich", "#khoanhkhacviet", "#chuyendi", "#khampha"],
  beach: ["#bien", "#dulichbien", "#chuyendi"],
  coffee: ["#caphe", "#quancafe", "#coffeetime", "#goccafe"],
  food: ["#amthuc", "#monngon", "#homnayangi"],
  nature: ["#thiennhien", "#xanh", "#thugian"],
  work: ["#lamviec", "#worksetup", "#congviec"],
  study_book: ["#docsach", "#hoctap", "#ghichu"],
  lifestyle: ["#thuongngay", "#cuoituan", "#nhatky"],
  art: ["#ve", "#sketch", "#nghethuat"],
  pet: ["#thucung", "#meo", "#daily"],
  fitness: ["#thethao", "#tapluyen", "#chaybo"],
  fashion: ["#thoitrang", "#outfit", "#phongcach"],
  music: ["#amnhac", "#acoustic", "#playlist"],
  city_street: ["#daopho", "#duongpho", "#gocnho"],
  people_portrait: ["#khoanhkhac", "#kyNiem", "#thuongngay"],
  video: ["#reels", "#clipngan", "#khoanhkhac"],
  general: ["#daily", "#khoanhkhac", "#nhatky"],
};

// Keep caption frames grounded in time/place/light — never inject unrelated persona hobbies.
const CAPTION_FRAMES = [
  ({ core, city, moment, day, month }) => `${core} — ${moment} ở ${city}, ${day}/${month}.`,
  ({ core, city, moment, hour }) => `${capFirst(moment)} ${hour}h ở ${city}, ${lcFirst(core)}.`,
  ({ core, city, author, light }) => `${core}. ${author} dạo quanh ${city} dưới ${light}.`,
  ({ core, city, moment }) => `Ghi lại lúc ${lcFirst(moment)} ở ${city}: ${lcFirst(core)}.`,
  ({ core, city, day, month, light }) => `${core} — ${light} ở ${city}, ngày ${day}/${month}.`,
  ({ core, moment }) => `Lưu lại ${lcFirst(moment)}: ${lcFirst(core)}.`,
  ({ core, city, day, month }) => `${core}. Góc quen ở ${city}, ghé lại ngày ${day}/${month}.`,
  ({ core, moment, hour }) => `${core}. ${capFirst(moment)} ${hour}h ngồi chậm lại một chút.`,
  ({ core, city, hour, day, month }) => `${core} · ${city}, ${hour}h ngày ${day}/${month}.`,
  ({ core, city, hour }) => `Đi ngang ${city} lúc ${hour}h, giữ lại vài khoảnh khắc: ${lcFirst(core)}.`,
  ({ core, city, moment }) => `Ngày thường ở ${city}, ${lcFirst(moment)}: ${lcFirst(core)}.`,
  ({ core, moment, hour }) => `${capFirst(moment)}, ${hour}h: ${lcFirst(core)}.`,
  ({ core, city, moment }) => `Một đoạn ${lcFirst(moment)} ở ${city}: ${lcFirst(core)}.`,
  ({ core, city, day, month, moment }) => `${capFirst(core)} — ${lcFirst(moment)} ${day}/${month} tại ${city}.`,
  ({ core, city, light }) => `${core}. Hôm đó ${city} có ${light} dễ chịu.`,
  ({ core, city, day, month, hour }) => `Lúc ${hour}h ngày ${day}/${month} ở ${city}: ${lcFirst(core)}.`,
  ({ core, moment, light }) => `${capFirst(moment)} có ${light}, tiện tay ghi lại: ${lcFirst(core)}.`,
  ({ core, city, author }) => `${core} — một ghi chú nhỏ của ${author} ở ${city}.`,
];

const CAPTION_INTROS = [
  "Hôm nay đổi góc nhìn một chút: ",
  "Ghi chú nhỏ ngày hôm đó: ",
  "Kể lại bằng vài khung hình: ",
  "Một chút bình dị thôi: ",
  "Tự nhiên thấy ưng nên đăng lại: ",
  "Tranh thủ lúc rảnh tay: ",
  "Nhìn lại album mới nhớ ra: ",
  "Chia sẻ chút nhịp sống hôm nay: ",
];

const CAPTION_TAILS_BY_TOPIC = {
  travel: [
    "Lần sau chắc quay lại lâu hơn.",
    "Thời tiết hôm đó đẹp hiếm có.",
    "Đi về mà vẫn nhớ không khí.",
    "Chuyến ngắn thôi nhưng nạp lại năng lượng.",
  ],
  beach: [
    "Tiếng sóng nghe rất dịu.",
    "Gió mát, ở lại tới lúc tắt nắng mới về.",
    "Màu nước hôm đó trong bất ngờ.",
  ],
  coffee: [
    "Quán nhỏ, nhạc vừa nghe, ngồi rất dễ chịu.",
    "Ngồi thêm chút rồi mới về.",
    "Ánh sáng góc này lên tự nhiên nhất.",
    "Uống chậm để kịp cảm nhận vị.",
  ],
  food: [
    "Nấu đơn giản nhưng hợp khẩu vị.",
    "Ăn nóng là ngon nhất.",
    "Lần sau sẽ thử biến tấu thêm chút nữa.",
  ],
  nature: [
    "Gió mát, không khí thoáng dễ chịu.",
    "Đi bộ một vòng rồi mới về.",
    "Màu xanh nhìn đỡ mỏi mắt hẳn.",
    "Đứng lặng một chút thấy nhẹ đầu.",
  ],
  work: [
    "Xong một đầu việc trong danh sách.",
    "Tập trung làm gọn rồi nghỉ sớm.",
    "Ghi lại tiến độ để mai làm tiếp.",
    "Làm chậm mà chắc vẫn hơn.",
  ],
  study_book: [
    "Đọc được vài chương thấy đầu óc thoáng hơn.",
    "Ghi lại mấy ý hay để sau đọc lại.",
    "Mỗi ngày tiến bộ thêm một chút.",
  ],
  lifestyle: [
    "Nhịp hôm nay khá ổn.",
    "Tuần này trôi chậm hơn mọi khi.",
    "Cứ giản dị vậy là đủ vui.",
    "Giữ lại để sau này mở xem.",
  ],
  art: [
    "Còn dang dở, mai làm tiếp.",
    "Giữ nguyên nét phác cho tự nhiên.",
    "Chưa hoàn hảo lắm nhưng đúng tâm trạng.",
  ],
  pet: [
    "Cứ nằm yên một góc là thấy vui.",
    "Chỉ cần ở nhà thôi là hết buồn.",
  ],
  fitness: [
    "Đều đặn mỗi ngày là thấy khác liền.",
    "Tập xong người nhẹ hẳn.",
  ],
  fashion: [
    "Ưu tiên gọn gàng và dễ mặc.",
    "Phối đơn giản cho hợp thời tiết.",
  ],
  music: [
    "Nghe lại mấy lần vẫn hợp tâm trạng.",
    "Giai điệu nhẹ cho buổi tối yên.",
  ],
  city_street: [
    "Phố giờ này bớt vội hơn nhiều.",
    "Đi chậm mới thấy hết mấy góc nhỏ quen.",
  ],
  video: [
    "Đoạn quay vội nhưng giữ lại đúng nhịp.",
    "Xem lại thấy không khí hôm đó vẫn rõ.",
    "Một clip ngắn ghi lại cảm giác lúc đó.",
  ],
  general: [
    "Lưu lại cho đỡ quên.",
    "Một ngày bình thường mà đáng nhớ.",
    "Mai xem lại chắc vẫn thấy thích.",
    "Cứ ghi lại từng chút một thôi.",
  ],
};

const CAPTION_EMOJIS_BY_TOPIC = {
  travel: ["", "", "", "🧭"],
  beach: ["", "", "", "🌊"],
  coffee: ["", "", "", "☕"],
  food: ["", "", "", "🍽️"],
  nature: ["", "", "", "🌿"],
  work: ["", "", "", "💻"],
  study_book: ["", "", "", "📖"],
  lifestyle: ["", "", "", "🤍"],
  art: ["", "", "", "🎨"],
  pet: ["", "", "", "🐾"],
  fitness: ["", "", "", "🏃"],
  fashion: ["", "", "", "✨"],
  music: ["", "", "", "🎧"],
  city_street: ["", "", "", "🌆"],
  video: ["", "", "", "🎬"],
  general: ["", "", "", "✨"],
};

const CAPTION_DETAIL_NOTES = [
  "Màu giữ nguyên không chỉnh nhiều.",
  "Khoảnh khắc ngắn nhưng khá trọn vẹn.",
  "Điểm mình thích nhất là ánh sáng tự nhiên.",
  "Vừa kịp lưu trước khi trời đổi.",
  "Lâu lâu sống chậm lại một nhịp.",
  "Cảnh thật còn dễ chịu hơn trong ảnh.",
  "Tình cờ bắt gặp đúng lúc.",
  "Không cần cầu kỳ, miễn thấy thoải mái.",
  "Tự nhiên thấy hợp tâm trạng hôm nay.",
  "Chắc sẽ còn quay lại thêm lần nữa.",
  "Xem lại vẫn thấy đúng cảm giác ban đầu.",
  "Ghi lại để cuối năm ngồi điểm lại.",
  "Một kỷ niệm nhỏ nhưng khó quên.",
  "Thích nhất cảm giác yên tĩnh lúc đó.",
  "Vừa đủ nhẹ nhàng cho cả buổi.",
  "Không khí lúc đó dễ chịu hiếm thấy.",
];

export function buildUniqueCaptionVariant({
  postId,
  baseCaption,
  topic = "lifestyle",
  type = "image",
  mediaCount = 1,
  authorSeed = "",
  authorName = "",
  createdAt,
  attempt = 0,
}) {
  const coreBase = stripEmoji(baseCaption).replace(/[.!?]+$/, "").trim();
  const core = coreBase || (type === "video" ? "Một đoạn clip ngắn trong ngày" : "Một khoảnh khắc nhỏ trong ngày");
  const persona = buildPersona(authorSeed || postId);
  const ms = createdAt ? new Date(createdAt).getTime() : Date.now();
  const parts = vnParts(Number.isNaN(ms) ? Date.now() : ms);
  const moment = `${periodWord(parts.hour)} ${parts.weekday}`;
  const light = lightWord(parts.hour);
  const salt = attempt > 0 ? `${postId}:retry${attempt}` : String(postId);
  const frameIdx = (fnv1a(`${salt}:frame`) + attempt * 7) % CAPTION_FRAMES.length;
  const frame = CAPTION_FRAMES[frameIdx];
  const firstName = String(authorName || "").trim().split(/\s+/).pop() || "mình";

  let text = frame({
    core,
    city: persona.city,
    moment,
    light,
    author: firstName,
    day: parts.day,
    month: parts.month,
    hour: parts.hour,
  });

  if (attempt > 0 || fnv1a(`${salt}:intro`) % 100 < 24) {
    const intro = CAPTION_INTROS[(fnv1a(`${salt}:intropick`) + attempt * 3) % CAPTION_INTROS.length];
    text = `${intro}${lcFirst(text)}`;
  }

  if (mediaCount > 1) {
    const carouselRoll = fnv1a(`${salt}:carousel`) % 100;
    if (carouselRoll < 18) text = `${mediaCount} tấm trong một buổi. ${text}`;
    else if (carouselRoll < 34) text = `${text.replace(/[.!?]$/, "")}, chọn ${mediaCount} tấm ưng nhất.`;
    else if (carouselRoll < 48) text = `${text} Bộ này có ${mediaCount} khung.`;
  }

  const tailPool = CAPTION_TAILS_BY_TOPIC[topic] || CAPTION_TAILS_BY_TOPIC.general;
  if (attempt > 0 || fnv1a(`${salt}:tail`) % 100 < 38) {
    const tail = tailPool[(fnv1a(`${salt}:tailpick`) + attempt * 5) % tailPool.length];
    text = `${text.replace(/[.!?]$/, "")}. ${tail}`;
  }

  if (attempt > 0) {
    const note = CAPTION_DETAIL_NOTES[(fnv1a(`${salt}:note`) + attempt * 11) % CAPTION_DETAIL_NOTES.length];
    text = `${text.replace(/[.!?]$/, "")}. ${note}`;
    // Guarantee deterministic uniqueness if two posts still collided on the same core/city/day/frame.
    if (attempt >= 3) {
      const altCity = PERSONA_CITIES[(fnv1a(`${salt}:city`) + attempt) % PERSONA_CITIES.length];
      const tag = `#g${(fnv1a(`${postId}:uniq:${attempt}`) % 900) + 100}`;
      text = `${text.replace(/[.!?]$/, "")}. Góc ${altCity}, ghi lúc ${parts.hour}h${String(fnv1a(`min:${postId}`) % 60).padStart(2, "0")}. ${tag}`;
    }
  }

  const emojiPool = CAPTION_EMOJIS_BY_TOPIC[topic] || CAPTION_EMOJIS_BY_TOPIC.general;
  const emoji = emojiPool[fnv1a(`${salt}:emoji`) % emojiPool.length];
  if (emoji) text = `${text} ${emoji}`;

  const tagPool = TOPIC_HASHTAGS[topic] || TOPIC_HASHTAGS.general;
  const hashtagRoll = fnv1a(`${salt}:tag`) % 100;
  if (hashtagRoll < 22) {
    text = `${text} ${tagPool[fnv1a(`${salt}:tag1`) % tagPool.length]}`;
  } else if (hashtagRoll < 30) {
    const a = tagPool[fnv1a(`${salt}:tag1`) % tagPool.length];
    let b = tagPool[fnv1a(`${salt}:tag2`) % tagPool.length];
    if (b === a) b = TOPIC_HASHTAGS.general[fnv1a(`${salt}:tag2b`) % TOPIC_HASHTAGS.general.length];
    text = `${text} ${a} ${b}`;
  }

  return normalizeSentence(text).slice(0, 420);
}

export function buildVirtualCaption(opts) {
  return buildUniqueCaptionVariant({ ...opts, attempt: 0 });
}

const TOPIC_ENGAGEMENT_WEIGHT = {
  travel: 1.35,
  beach: 1.3,
  nature: 1.2,
  lifestyle: 1.1,
  food: 1.08,
  pet: 1.15,
  fashion: 1.1,
  music: 1.02,
  coffee: 0.92,
  art: 0.95,
  fitness: 0.95,
  city_street: 0.98,
  people_portrait: 1.12,
  study_book: 0.86,
  work: 0.72,
  video: 1.25,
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
  const jitter = 0.62 + ((h % 1000) / 1000) * 0.86;
  const raw = 46 * tier * topicW * typeW * carouselW * qualityW * jitter;
  return avoidRoundNumber(Math.max(11, Math.round(raw)));
}

// ---------------------------------------------------------------------------
// Content Context, Intent Extraction, Contextual Comments & Replies
// ---------------------------------------------------------------------------
const vnWord = (expr) => new RegExp(`(?<!\\p{L})(?:${expr})(?!\\p{L})`, "iu");

const PLACE_PATTERNS = [
  [vnWord("đà lạt"), "Đà Lạt"],
  [vnWord("hà nội"), "Hà Nội"],
  [vnWord("sài gòn|tp\\.?\\s*hcm|hcm"), "Sài Gòn"],
  [vnWord("đà nẵng"), "Đà Nẵng"],
  [vnWord("huế"), "Huế"],
  [vnWord("nha trang"), "Nha Trang"],
  [vnWord("cần thơ"), "Cần Thơ"],
  [vnWord("vũng tàu"), "Vũng Tàu"],
  [vnWord("quy nhơn"), "Quy Nhơn"],
  [vnWord("phú quốc"), "Phú Quốc"],
  [vnWord("hội an"), "Hội An"],
  [vnWord("hải phòng"), "Hải Phòng"],
  [vnWord("biên hòa"), "Biên Hòa"],
  [vnWord("buôn ma thuột"), "Buôn Ma Thuột"],
  [vnWord("sapa|sa pa"), "Sapa"],
  [vnWord("hà giang"), "Hà Giang"],
  [vnWord("tam đảo"), "Tam Đảo"],
  [vnWord("ninh bình"), "Ninh Bình"],
  [vnWord("mũi né"), "Mũi Né"],
];

const ANCHOR_RULES = [
  [/cà phê sữa đá/i, "ly cà phê sữa đá", "coffee"],
  [/bạc xỉu/i, "ly bạc xỉu", "coffee"],
  [/latte/i, "ly latte", "coffee"],
  [/cappuccino/i, "ly cappuccino", "coffee"],
  [/matcha/i, "ly matcha", "coffee"],
  [/trà sữa/i, "ly trà sữa", "coffee"],
  [/espresso/i, "ly espresso", "coffee"],
  [/cà phê|cafe|coffee/i, "ly cà phê", "coffee"],
  [/trà chiều/i, "bàn trà chiều", "food"],
  [/bánh ngọt|bánh kem|croissant|bánh/i, "món bánh", "food"],
  [/phở/i, "tô phở", "food"],
  [/bún/i, "tô bún", "food"],
  [/pizza/i, "chiếc pizza", "food"],
  [/lẩu|nướng/i, "bữa ăn nóng hổi", "food"],
  [/nấu ăn|bữa ăn|món ăn|vào bếp/i, "món ăn", "food"],
  [/biển|sóng|bãi cát|đại dương|vịnh/i, "khung cảnh biển", "beach"],
  [/hoàng hôn|mặt trời lặn|chiều tà/i, "bầu trời hoàng hôn", "nature"],
  [/bình minh|nắng sớm|sáng sớm/i, "ánh nắng sớm", "nature"],
  [/thác/i, "dòng thác", "nature"],
  [vnWord("mặt hồ|hồ"), "mặt hồ", "nature"],
  [/núi|đồi|rừng|thung lũng|sương/i, "cảnh núi rừng", "nature"],
  [vnWord("cánh đồng|ruộng lúa|lúa"), "cánh đồng", "nature"],
  [vnWord("hoa"), "góc hoa", "nature"],
  [vnWord("mưa"), "cơn mưa", "nature"],
  [/nắng chiều|nắng xiên|nắng nhẹ/i, "ánh nắng chiều", "nature"],
  [/cắm trại|camping/i, "chuyến cắm trại", "travel"],
  [/sân bay|chuyến bay|máy bay/i, "chuyến bay", "travel"],
  [/du lịch|chuyến đi|xê dịch|check-in/i, "chuyến đi", "travel"],
  [/tuyển dụng|hiring|join team|cv|phỏng vấn/i, "cơ hội công việc", "work"],
  [/dự án|deadline|sprint|code|dev|lập trình/i, "dự án", "work"],
  [/setup|bàn làm việc|góc làm việc|văn phòng/i, "góc làm việc", "work"],
  [vnWord("đọc sách|cuốn sách|sách|thư viện"), "cuốn sách", "study_book"],
  [/nhật ký|viết lách|ôn thi|học tập/i, "trang ghi chú", "study_book"],
  [/màu nước|tranh|vẽ|sketch|mực/i, "bức vẽ", "art"],
  [vnWord("mèo|hoàng thượng"), "bé mèo", "pet"],
  [vnWord("cún|chó"), "bé cún", "pet"],
  [/chạy bộ/i, "buổi chạy bộ", "fitness"],
  [/đạp xe/i, "buổi đạp xe", "fitness"],
  [vnWord("gym|workout|yoga"), "buổi tập", "fitness"],
  [/outfit|phối đồ|lên đồ|thời trang|sneaker/i, "set đồ", "fashion"],
  [vnWord("guitar|piano|acoustic|playlist|âm nhạc|nhạc"), "đoạn nhạc", "music"],
  [/dạo phố|góc phố|con phố|đường phố|phố đêm/i, "con phố", "city_street"],
  [/hội bạn|bạn bè|tụ tập|sinh nhật|gia đình/i, "buổi gặp mặt", "people_portrait"],
  [/ban công|cửa sổ/i, "góc cửa sổ", "lifestyle"],
  [/clip|video|thước phim|reels?|vlog/i, "đoạn clip", "video"],
  [/cuối tuần/i, "ngày cuối tuần", "lifestyle"],
];

const TOPIC_DEFAULT_ANCHORS = {
  coffee: "ly cà phê",
  food: "bữa ăn",
  travel: "chuyến đi",
  beach: "khung cảnh biển",
  nature: "cảnh thiên nhiên",
  work: "góc làm việc",
  study_book: "cuốn sách",
  art: "bức vẽ",
  pet: "bé thú cưng",
  fitness: "buổi tập",
  fashion: "set đồ",
  music: "đoạn nhạc",
  city_street: "con phố",
  people_portrait: "khoảnh khắc này",
  video: "đoạn clip",
  lifestyle: "khoảnh khắc này",
  general: "bài đăng này",
};

const CUE_RULES = ANCHOR_RULES.map(([re, label]) => [re, label]);

export function extractCues(text, topic = "lifestyle") {
  const source = stripEmoji(text).replace(/#\S+/g, " ");
  const cues = [];
  for (const [re, cue] of ANCHOR_RULES) {
    if (re.test(source) && !cues.includes(cue)) cues.push(cue);
  }
  if (cues.length === 0) {
    cues.push(TOPIC_DEFAULT_ANCHORS[topic] || TOPIC_DEFAULT_ANCHORS.general);
  }
  return cues.slice(0, 3);
}

export function detectContentTopic(postContext = {}) {
  const explicit = String(postContext?.topic || "").trim().toLowerCase();
  const text = stripEmoji(`${postContext?.caption || ""} ${postContext?.desc || ""}`).replace(/#\S+/g, " ");
  // Prefer concrete text matches over broad fallback labels like "lifestyle" or "general".
  if (/(tuyển dụng|hiring|join team|gửi cv|phỏng vấn|deadline|dự án|code|dev|lập trình|bàn làm việc|góc làm việc|setup|văn phòng)/i.test(text)) {
    return "work";
  }
  if (/(cà phê|cafe|coffee|latte|cappuccino|bạc xỉu|matcha|trà sữa|espresso)/i.test(text)) return "coffee";
  if (/(phở|bún|bánh ngọt|bánh kem|croissant|pizza|lẩu|nướng|nấu ăn|bữa ăn|món ăn|trà chiều|vào bếp)/i.test(text)) return "food";
  if (/(biển|sóng|bãi cát|vịnh|đại dương|mũi né|phú quốc)/i.test(text)) return "beach";
  if (vnWord("bé mèo|mèo|cún|chó|thú cưng").test(text)) return "pet";
  if (vnWord("chạy bộ|đạp xe|gym|workout|yoga|tập luyện").test(text)) return "fitness";
  if (vnWord("guitar|piano|acoustic|playlist|âm nhạc|nhạc|concert").test(text)) return "music";
  if (/(tranh|vẽ|sketch|màu nước|mực|paint|art)/i.test(text)) return "art";
  if (vnWord("đọc sách|cuốn sách|sách|thư viện|ôn thi|học tập").test(text)) return "study_book";
  if (/(outfit|phối đồ|lên đồ|thời trang|sneaker)/i.test(text)) return "fashion";
  if (/(sân bay|chuyến bay|máy bay|du lịch|chuyến đi|cắm trại|check-in|hà giang|sapa|hội an|đà lạt|ninh bình)/i.test(text)) return "travel";
  if (vnWord("núi|đồi|rừng|thung lũng|sương|thác|mặt hồ|hồ|cánh đồng|hoàng hôn|bình minh|mưa|hoa").test(text)) return "nature";
  if (/(dạo phố|con phố|góc phố|đường phố|phố đêm)/i.test(text)) return "city_street";
  if (/(hội bạn|bạn bè|tụ tập|sinh nhật|gia đình|selfie)/i.test(text)) return "people_portrait";
  if (explicit && TOPIC_DEFAULT_ANCHORS[explicit] && explicit !== "general" && explicit !== "lifestyle") {
    return explicit;
  }
  if (postContext?.type === "video" || /(clip|video|thước phim|reels?|vlog)/i.test(text)) return "video";
  if (explicit && TOPIC_DEFAULT_ANCHORS[explicit]) return explicit;
  return "general";
}

export function extractContentContext(postText = "", fallbackTopic = "general", postType = "image") {
  const clean = stripEmoji(postText).replace(/#\S+/g, " ").replace(/\s+/g, " ").trim();
  const topic = detectContentTopic({ caption: clean, topic: fallbackTopic, type: postType });
  let place = "";
  for (const [re, name] of PLACE_PATTERNS) {
    if (re.test(clean)) {
      place = name;
      break;
    }
  }
  const anchors = [];
  const topicAnchors = [];
  for (const [re, label, ruleTopic] of ANCHOR_RULES) {
    if (re.test(clean)) {
      if (!anchors.includes(label)) anchors.push(label);
      if (ruleTopic === topic && !topicAnchors.includes(label)) {
        topicAnchors.push(label);
      }
    }
  }
  // Prefer more specific anchors (e.g. "ly cà phê sữa đá") over shorter overlapping ones ("ly cà phê").
  const specificTopicAnchors = topicAnchors.filter(
    (label, idx, arr) => !arr.some((other, j) => j !== idx && other.length > label.length && other.includes(label))
  );
  const fallbackAnchor = TOPIC_DEFAULT_ANCHORS[topic] || TOPIC_DEFAULT_ANCHORS.general;
  const isHiring = /(tuyển dụng|hiring|join team|cv|phỏng vấn|còn tuyển|ứng tuyển)/i.test(clean);
  const hasRain = vnWord("mưa").test(clean);
  const hasMorning = vnWord("sáng sớm|bình minh|nắng sớm|buổi sáng|sáng").test(clean);
  const hasEvening = vnWord("hoàng hôn|chiều tà|buổi tối|tối|đêm|khuya").test(clean);
  const timeCue = hasRain
    ? "lúc trời mưa"
    : hasMorning
    ? "buổi sáng"
    : hasEvening
    ? "buổi tối"
    : "";

  return {
    topic,
    place,
    anchors: anchors.length ? anchors : [fallbackAnchor],
    // Strictly same-topic anchors so templates never say "góc uống cơn mưa" or "nhạc nền ghép với ánh nắng chiều".
    topicAnchors: specificTopicAnchors.length ? specificTopicAnchors : [fallbackAnchor],
    isHiring,
    timeCue,
    isVideo: postType === "video",
  };
}

// Intent-structured natural Vietnamese comment bank:
// Every entry has [intent, coreSentence]. Follow-ups are strictly matched by intent/topic so sentences always make sense together.
const TOPIC_COMMENTS = {
  coffee: [
    ["ask_location", (a, p) => `Cho mình xin tên quán có ${a} này${p ? ` ở ${p}` : ""} nha, nhìn không gian dễ chịu quá.`],
    ["ask_location", (a, p) => `Quán này nằm khúc nào${p ? ` ${p}` : ""} vậy bạn ơi? Nhìn ${a} là muốn ghé thử liền.`],
    ["praise_mood", (a) => `Nhìn ${a} là thấy đúng nhịp buổi sáng nhẹ nhàng luôn.`],
    ["praise_mood", (a) => `Không khí quanh ${a} ấm áp dễ chịu quá, ngồi đây làm việc chắc tập trung lắm.`],
    ["praise_mood", (a) => `Đúng kiểu góc quán yên tĩnh để ngồi nhâm nhi ${a} một mình.`],
    ["share_experience", (a) => `Mình cũng thích gọi ${a} mỗi lần ghé quán quen đầu ngõ.`],
    ["praise_visual", (a) => `Góc ánh sáng rọi vào ${a} lên màu đẹp tự nhiên quá.`],
    ["save_bookmark", (a) => `Lưu lại ngay, cuối tuần rảnh ghé tìm quán giống vậy uống ${a}.`],
    ["invite", (a) => `Bữa nào rảnh đi uống ${a} cùng hội bạn ở chỗ này chắc vui lắm.`],
    ["ask_time", (a) => `Bạn ghé quán uống ${a} lúc mấy giờ mà vắng đẹp vậy?`],
    ["praise_mood", (a) => `Mùi thơm của ${a} như thoát ra khỏi màn hình luôn vậy.`],
    ["praise_visual", (a) => `Cách bài trí bàn quanh ${a} gọn gàng mà có gu ghê.`],
    ["share_experience", (a) => `Hôm nào trời mát mà cầm ${a} ngồi sát cửa sổ thì đúng bài.`],
    ["praise_mood", (a) => `Xem ảnh ${a} xong tự nhiên thấy muốn tạm gác việc ra quán ngồi chút.`],
    ["ask_location", (a) => `Quán này mở cửa tới tối không bạn? Muốn ghé thử ${a}.`],
    ["praise_visual", (a) => `Màu ảnh hợp với vibe của ${a} quá, không bị chỉnh gắt.`],
  ],
  food: [
    ["ask_location", (a, p) => `Quán bán ${a} này ở khu nào${p ? ` ${p}` : ""} vậy bạn ơi? Nhìn hấp dẫn quá.`],
    ["ask_recipe", (a) => `${capFirst(a)} nhìn khéo tay quá, bạn có bí quyết làm hay quán quen nào vậy?`],
    ["praise_visual", (a) => `Trình bày ${a} bắt mắt ghê, mới nhìn thôi đã thấy đói rồi.`],
    ["praise_mood", (a) => `Thưởng thức ${a} đúng lúc thì còn gì dễ chịu hơn nữa.`],
    ["share_experience", (a) => `Lâu rồi mình chưa ăn lại ${a}, xem bài bạn tự nhiên thèm ngang.`],
    ["save_bookmark", (a) => `Đánh dấu lại ngay để cuối tuần rảnh rủ bạn đi ăn ${a}.`],
    ["invite", (a) => `Nhìn ${a} chất lượng thế này chắc phải kéo cả nhóm đi thử mới đã.`],
    ["praise_visual", (a) => `Màu sắc của ${a} lên tươi ngon quá, chụp gần vẫn rất nét.`],
    ["ask_recipe", (a) => `Bạn ướp hay nêm ${a} kiểu gì mà nhìn vàng đẹp vậy chia sẻ với.`],
    ["praise_mood", (a) => `Bữa ăn có ${a} thế này nhìn ấm cúng và tròn vị ghê.`],
    ["share_experience", (a) => `Món ${a} mà ăn lúc còn nóng hổi là chuẩn bài nhất.`],
    ["praise_mood", (a) => `Lướt ngang đúng lúc đói bụng gặp ngay ${a}, khó cưỡng thật.`],
  ],
  beach: [
    ["ask_location", (a, p) => `Bãi biển này ở đoạn nào${p ? ` ${p}` : ""} vậy bạn? Nước trong xanh nhìn mê quá.`],
    ["ask_time", (a) => `Bạn chụp ${a} lúc sáng sớm hay xế chiều mà trời êm đẹp vậy?`],
    ["praise_mood", (a) => `Ngắm ${a} xong tự nhiên thấy nhẹ hết cả đầu óc.`],
    ["praise_visual", (a) => `Sắc xanh của ${a} lên tự nhiên quá, nhìn mát cả mắt.`],
    ["save_bookmark", (a) => `Lưu lại ngay vào danh sách đi biển hè này.`],
    ["share_experience", (a) => `Nhớ cảm giác đứng trước biển nghe tiếng sóng vỗ đều ghê.`],
    ["ask_camera", (a) => `Góc chụp ${a} rộng và trong quá, bạn chụp bằng điện thoại hay máy ảnh vậy?`],
    ["invite", (a) => `Cuối tuần mà rủ nhau chạy ra ${a} đổi gió thế này thì tuyệt.`],
    ["praise_mood", (a) => `Gió biển mát và không khí yên bình thế này ngồi cả chiều không chán.`],
    ["praise_visual", (a) => `Khoảnh khắc mặt nước phản chiếu ánh trời đẹp hiếm thấy.`],
    ["share_experience", (a) => `Đi biển cứ chọn khung giờ vắng người thế này là thư giãn nhất.`],
    ["praise_mood", (a) => `Chỉ nhìn hình thôi mà đã thấy vị mặn dễ chịu của gió biển rồi.`],
  ],
  travel: [
    ["ask_location", (a, p) => `Điểm này nằm chỗ nào${p ? ` ở ${p}` : ""} vậy bạn? Lên hình thoáng đẹp quá.`],
    ["ask_time", (a) => `Bạn đi ${a} vào tháng mấy mà thời tiết đẹp khô ráo vậy?`],
    ["praise_mood", (a) => `Đúng kiểu ${a} giúp nạp lại năng lượng sau chuỗi ngày bận rộn.`],
    ["praise_visual", (a) => `Góc máy lấy trọn được không khí của ${a}, nhìn rất có chiều sâu.`],
    ["save_bookmark", (a) => `Ghim lại bài này để khi nào có kỳ nghỉ dài xách ba lô đi thử.`],
    ["share_experience", (a) => `Mình cũng mê cảm giác đi chậm ngắm cảnh trong những ${a} như vầy.`],
    ["ask_camera", (a) => `Màu ảnh của ${a} trong trẻo quá, bạn dùng app chỉnh nào vậy?`],
    ["invite", (a) => `Lịch trình ${a} kiểu này rủ nhóm bạn đi cùng chắc có nhiều kỷ niệm lắm.`],
    ["praise_mood", (a) => `Xem loạt ảnh ${a} thấy tinh thần phấn chấn hẳn lên.`],
    ["share_experience", (a) => `Mỗi chuyến đi dù ngắn hay dài đều có nét đáng nhớ riêng.`],
    ["praise_visual", (a) => `Ánh sáng và bố cục trong ${a} hài hòa ghê.`],
    ["ask_location", (a) => `Cho mình xin ít kinh nghiệm di chuyển cho ${a} này với nhé.`],
  ],
  nature: [
    ["praise_mood", (a) => `Ngắm ${a} cảm giác nhịp sống chậm hẳn lại, dễ chịu thật.`],
    ["praise_visual", (a) => `Màu sắc tự nhiên của ${a} dịu mắt quá, giữ nguyên nét mộc rất hay.`],
    ["ask_time", (a) => `Bạn bắt được khoảnh khắc ${a} này tầm mấy giờ vậy?`],
    ["ask_location", (a, p) => `Góc ngắm ${a} này${p ? ` ở ${p}` : ""} yên tĩnh quá, đường đi dễ không bạn?`],
    ["share_experience", (a) => `Những hôm gặp ${a} như vậy ngoài đời chắc đứng ngắm mãi không muốn về.`],
    ["ask_camera", (a) => `Bạn chụp ${a} bằng máy gì mà giữ được chi tiết ánh sáng tốt thế?`],
    ["save_bookmark", (a) => `Lưu lại làm cảm hứng, cuối tuần tìm chỗ thoáng giống vậy đi dạo.`],
    ["praise_visual", (a) => `Tương phản ánh sáng quanh ${a} lên mềm mại ghê.`],
    ["praise_mood", (a) => `Đúng kiểu khung cảnh để hít thở sâu và thả lỏng tinh thần.`],
    ["share_experience", (a) => `Thiên nhiên lúc giao buổi lúc nào cũng có sắc độ riêng khó lặp lại.`],
    ["praise_mood", (a) => `Nhìn ${a} thấy bình yên lạ thường, bớt hết áp lực trong ngày.`],
    ["praise_visual", (a) => `Khoảnh khắc này trôi qua rất nhanh mà bạn vẫn kịp giữ lại đẹp quá.`],
  ],
  work: [
    ["praise_mood", (a) => `Nhìn ${a} gọn gàng chỉnh chu tự nhiên thấy có thêm động lực làm việc.`],
    ["praise_visual", (a) => `Cách sắp xếp ${a} thoáng mắt ghê, ngồi lâu cũng đỡ mỏi.`],
    ["share_experience", (a) => `Làm việc theo từng mục tiêu nhỏ mỗi ngày đúng là nhẹ đầu hơn nhiều.`],
    ["general_support", (a) => `Chúc bạn hoàn thành tốt ${a} đúng tiến độ và giữ sức khỏe nhé.`],
    ["praise_mood", (a) => `Tinh thần tập trung và kỷ luật thế này đáng học hỏi lắm.`],
    ["ask_time", (a) => `Bạn thường chọn khung giờ nào trong ngày để tập trung cao nhất cho ${a}?`],
    ["share_experience", (a) => `Cứ hoàn thiện từng phần chắc tay rồi mọi thứ sẽ vào guồng.`],
    ["general_support", (a) => `Nhìn tiến độ ổn định ghê, chúc team ngày càng bứt phá nha.`],
    ["praise_visual", (a) => `Ánh sáng ở ${a} vừa phải nhìn rất dễ chịu cho mắt.`],
    ["ask_camera", (a) => `Bạn chụp góc ${a} này gọn quá, đang dùng đèn bàn loại nào thế?`],
    ["praise_mood", (a) => `Giữ được nhịp làm việc đều đặn mà vẫn ngăn nắp thế này quá ổn.`],
    ["general_support", (a) => `Xong đợt bận này nhớ tự thưởng một buổi nghỉ trọn vẹn nhé.`],
  ],
  study_book: [
    ["ask_recipe", (a) => `Bạn đang xem ${a} nào vậy, cho mình xin tên tham khảo với nha.`],
    ["praise_mood", (a) => `Dành thời gian yên tĩnh cho ${a} mỗi ngày thật sự rất quý.`],
    ["share_experience", (a) => `Mình cũng thấy đọc chậm và ghi chú lại giúp nhớ lâu hơn nhiều.`],
    ["save_bookmark", (a) => `Lưu lại để tuần này cũng bắt đầu lại thói quen với ${a}.`],
    ["praise_visual", (a) => `Góc ngồi đọc với ${a} trông ấm áp và rất dễ tập trung.`],
    ["general_support", (a) => `Chúc bạn duy trì đều thói quen này mỗi ngày nhé.`],
    ["ask_time", (a) => `Bạn hay dành khoảng thời gian buổi sáng hay tối cho ${a}?`],
    ["praise_mood", (a) => `Nhìn trang giấy gọn gàng vậy thấy đầu óc cũng sáng ra.`],
  ],
  art: [
    ["praise_visual", (a) => `Nét xử lý trên ${a} nhìn phóng khoáng mà vẫn có chiều sâu ghê.`],
    ["praise_visual", (a) => `Phối màu của ${a} hài hòa quá, nhìn lâu không bị rối.`],
    ["praise_mood", (a) => `Cảm xúc toát ra từ ${a} rất riêng và dễ chạm tới người xem.`],
    ["ask_camera", (a) => `Bạn vẽ ${a} bằng chất liệu hay cọ loại nào mà màu loang đẹp vậy?`],
    ["save_bookmark", (a) => `Xem ${a} xong có thêm cảm hứng quay lại bàn vẽ luôn.`],
    ["general_support", (a) => `Chúc bạn giữ mạch sáng tác đều tay và ra thêm nhiều tác phẩm hay.`],
    ["share_experience", (a) => `Bản phác giữ lại nét tự nhiên thế này thường là bản giàu cảm xúc nhất.`],
    ["praise_visual", (a) => `Bố cục của ${a} cân đối và có điểm nhấn rõ ràng lắm.`],
  ],
  pet: [
    ["praise_mood", (a) => `Nhìn ${a} ngoan và đáng yêu quá, hết hẳn mệt mỏi luôn.`],
    ["share_experience", (a) => `Nhà có ${a} quanh quẩn bên cạnh lúc nào cũng thấy ấm áp hơn.`],
    ["praise_visual", (a) => `Khoảnh khắc chụp ${a} đúng biểu cảm cưng xỉu luôn.`],
    ["ask_time", (a) => `${capFirst(a)} nhà bạn mấy tháng rồi mà dạn dĩ thế?`],
    ["general_support", (a) => `Chúc ${a} luôn khỏe mạnh, ăn ngoan ngủ kỹ nha.`],
    ["praise_mood", (a) => `Chỉ cần ngồi ngắm ${a} ngủ thôi cũng thấy bình yên rồi.`],
    ["share_experience", (a) => `Mỗi lần đi làm về có ${a} ra đón là vui cả buổi tối.`],
    ["praise_visual", (a) => `Góc chụp sát mặt ${a} nét căng luôn, dễ thương thật.`],
  ],
  fitness: [
    ["general_support", (a) => `Giữ được nhịp ${a} đều đặn thế này nể thật, cố gắng duy trì nhé.`],
    ["share_experience", (a) => `Hôm nào lười mà vẫn ra hoàn thành ${a} là thấy thắng chính mình rồi.`],
    ["ask_time", (a) => `Bạn thường tập ${a} buổi sáng sớm hay sau giờ làm vậy?`],
    ["praise_mood", (a) => `Năng lượng sau mỗi ${a} lúc nào cũng sảng khoái tích cực ghê.`],
    ["save_bookmark", (a) => `Lấy bài ${a} của bạn làm động lực cho tuần mới luôn.`],
    ["invite", (a) => `Cuối tuần có ai lập nhóm ${a} chung chắc vui và bớt bỏ cuộc hơn.`],
    ["share_experience", (a) => `Đều đặn một chút mỗi ngày hiệu quả bền hơn nhiều so với tập dồn.`],
    ["praise_mood", (a) => `Xem xong thấy muốn xỏ giày đi vận động ngay lập tức.`],
  ],
  fashion: [
    ["praise_style", (a) => `${capFirst(a)} phối màu gọn gàng tinh tế quá, nhìn vừa mắt ghê.`],
    ["ask_location", (a) => `Bạn mua món chính trong ${a} ở đâu vậy, phom dáng đẹp lắm.`],
    ["praise_visual", (a) => `Cách lên tổng thể ${a} rất hợp bối cảnh xung quanh.`],
    ["save_bookmark", (a) => `Lưu lại kiểu phối ${a} này để hôm nào trời mát thử theo.`],
    ["praise_style", (a) => `Tối giản mà vẫn nổi bật, đúng kiểu mặc hằng ngày cực dễ ứng dụng.`],
    ["ask_camera", (a) => `Ánh sáng chụp ${a} rõ chất vải quá, nhìn rất chỉn chu.`],
    ["praise_style", (a) => `Tỷ lệ phối của ${a} cân đối, tôn dáng tự nhiên lắm.`],
    ["share_experience", (a) => `Đồ gọn gàng thoải mái thế này đi cả ngày vẫn dễ chịu.`],
  ],
  music: [
    ["ask_song", (a) => `Cho mình xin tên bài của ${a} này với nha, nghe êm tai quá.`],
    ["praise_mood", (a) => `Giai điệu ${a} hợp để mở nghe buổi tối thư giãn thật.`],
    ["share_experience", (a) => `Mỗi lần trời mát nghe kiểu ${a} nhẹ nhàng này là tâm trạng dịu lại liền.`],
    ["save_bookmark", (a) => `Thêm ngay ${a} này vào danh sách nghe cuối tuần.`],
    ["praise_edit", (a) => `Nhịp và âm thanh của ${a} mượt, nghe trọn vẹn không muốn bỏ qua.`],
    ["general_support", (a) => `Bạn làm thêm nhiều ${a} kiểu này nữa nha, đúng gu mình.`],
    ["praise_mood", (a) => `Nghe mấy giây đầu thôi đã thấy dễ chịu và cuốn rồi.`],
    ["ask_song", (a) => `Bản ${a} này có trên playlist riêng của bạn không, chia sẻ với nhé.`],
  ],
  city_street: [
    ["ask_location", (a, p) => `Đoạn ${a} này${p ? ` ở ${p}` : ""} nhìn vắng đẹp quá, nằm gần khu nào vậy bạn?`],
    ["praise_mood", (a) => `Đi chậm dọc ${a} giờ này thấy thành phố dịu hẳn đi.`],
    ["praise_visual", (a) => `Màu ánh sáng trên ${a} gợi cảm giác rất gần gũi và đời thường.`],
    ["share_experience", (a) => `Những góc ${a} quen đi qua mỗi ngày nhìn lại vẫn có nét hay riêng.`],
    ["ask_time", (a) => `Bạn dạo ${a} tầm mấy giờ mà đường thông thoáng vậy?`],
    ["praise_visual", (a) => `Bố cục ảnh dọc ${a} dẫn mắt sâu và tự nhiên lắm.`],
    ["save_bookmark", (a) => `Cuối tuần rảnh chắc cũng đi bộ một vòng quanh ${a} kiểu này.`],
    ["praise_mood", (a) => `Đúng cái chất bình yên rất riêng của phố khi bớt giờ cao điểm.`],
  ],
  people_portrait: [
    ["praise_mood", (a) => `Nhìn năng lượng tích cực từ ${a} thấy vui lây luôn.`],
    ["praise_visual", (a) => `Khoảnh khắc trong ${a} tự nhiên và chân thật ghê.`],
    ["share_experience", (a) => `Giữ được những ${a} gắn kết thế này sau này mở lại quý lắm.`],
    ["general_support", (a) => `Chúc mọi người lúc nào cũng giữ được sự gắn bó và niềm vui này nha.`],
    ["praise_mood", (a) => `Ấm áp quá, đúng kiểu kỷ niệm càng lâu càng thấy trân trọng.`],
    ["praise_visual", (a) => `Ánh sáng nhẹ làm không khí của ${a} càng gần gũi hơn.`],
    ["general_support", (a) => `Lâu lâu gặp nhau một buổi như vầy nạp lại năng lượng cực tốt.`],
    ["share_experience", (a) => `Càng bận rộn lại càng trân trọng mấy ${a} giản dị như thế này.`],
  ],
  video: [
    ["praise_edit", (a) => `Nhịp cắt của ${a} vừa vặn, xem liền mạch không bị gắt.`],
    ["praise_visual", (a) => `Góc quay và màu sắc trong ${a} lên ổn định quá.`],
    ["praise_mood", (a) => `${capFirst(a)} ngắn gọn mà giữ được đúng không khí lúc đó.`],
    ["ask_camera", (a) => `Bạn quay ${a} bằng điện thoại hay máy ảnh vậy, chống rung tốt ghê.`],
    ["ask_song", (a) => `Nhạc nền ghép với ${a} hợp lắm, cho mình xin tên bài nha.`],
    ["share_experience", (a) => `Mình thích kiểu quay tự nhiên không lồng hiệu ứng rối mắt như vầy.`],
    ["praise_edit", (a) => `Chuyển cảnh mượt và vừa đủ, xem lại lần nữa vẫn cuốn.`],
    ["general_support", (a) => `Ra thêm nhiều ${a} nhịp nhẹ nhàng kiểu này nữa nhé.`],
    ["praise_visual", (a) => `Ánh sáng trong từng khung hình của ${a} khá đều và dễ chịu.`],
    ["save_bookmark", (a) => `Lưu lại học cách canh góc quay giống ${a} của bạn.`],
  ],
  lifestyle: [
    ["praise_mood", (a) => `Nhìn nhịp sống trong ${a} nhẹ nhàng mà dễ chịu thật.`],
    ["praise_visual", (a) => `Tông màu của ${a} ấm áp, nhìn không bị nặng mắt.`],
    ["share_experience", (a) => `Mình cũng thích giữ lại mấy ${a} giản dị như thế này.`],
    ["general_support", (a) => `Chúc bạn tuần mới luôn giữ được tâm trạng thoải mái nha.`],
    ["praise_mood", (a) => `Đúng kiểu bình thường thôi nhưng nhìn rất có năng lượng tốt.`],
    ["praise_visual", (a) => `Góc chụp tự nhiên không dàn dựng nhiều lại hay nhất.`],
    ["save_bookmark", (a) => `Nhìn bài này tự nhiên muốn cuối tuần sống chậm lại một chút.`],
    ["share_experience", (a) => `Mấy ngày trôi chậm lại chút thường lại nhớ lâu nhất.`],
  ],
  general: [
    ["praise_mood", () => `Nhìn bài đăng nhẹ nhàng và dễ chịu thật sự.`],
    ["praise_visual", () => `Bố cục và ánh sáng lên tự nhiên, không bị chỉnh quá tay.`],
    ["share_experience", () => `Mấy khoảnh khắc đời thường như vậy xem lại lúc nào cũng hay.`],
    ["general_support", () => `Chúc bạn ngày mới nhiều năng lượng tốt và công việc thuận lợi nhé.`],
    ["praise_mood", () => `Cảm giác bình dị mà vẫn cuốn, giữ đúng nhịp thế này rất ổn.`],
    ["ask_camera", () => `Màu lên trong trẻo quá, bạn chụp bằng thiết bị gì vậy?`],
    ["save_bookmark", () => `Lưu lại làm cảm hứng chụp ảnh đời thường.`],
    ["praise_visual", () => `Chi tiết vừa phải, nhìn tổng thể rất gọn mắt.`],
    ["general_support", () => `Ủng hộ bạn chia sẻ đều tay những nội dung chất lượng như vầy.`],
    ["share_experience", () => `Lâu lâu ghé xem những bài tự nhiên thế này thấy thư giãn hẳn.`],
  ],
};

// Extra work-hiring lines only used when caption explicitly mentions hiring/CV.
const WORK_HIRING_COMMENTS = [
  ["ask_apply", () => `Cơ hội tốt quá, vị trí này còn nhận hồ sơ cho ứng viên từ xa không ạ?`],
  ["ask_apply", () => `Cho mình hỏi quy trình phỏng vấn dự kiến gồm mấy vòng vậy bạn?`],
  ["ask_apply", () => `Mình quan tâm vị trí này, có thể gửi CV qua kênh nào tiện nhất ạ?`],
  ["general_support", () => `Chúc team sớm tìm được đồng đội phù hợp và ăn ý nhé.`],
  ["share_experience", () => `Môi trường làm việc rõ ràng thế này rất đáng để ứng tuyển.`],
];

// Natural optional follow-ups strictly paired with compatible intent so grammar & meaning always fit.
const FOLLOW_UPS_BY_INTENT = {
  ask_location: [
    "",
    "",
    " Hôm nào tiện đường mình ghé thử.",
    " Nhìn thoáng mát rất hợp cuối tuần.",
    " Rảnh bạn nhắn giúp mình thông tin nhé.",
    " Cảm ơn bạn trước nha.",
    " Bạn bè mình cũng đang tìm chỗ tương tự.",
  ],
  ask_time: [
    "",
    "",
    " Hôm nào mình canh đúng giờ đó đi thử.",
    " Nhìn vắng người dễ chịu quá.",
    " Cảm ơn bạn chia sẻ trước nha.",
    " Canh được giờ đẹp vậy thật sự hiếm.",
  ],
  ask_camera: [
    "",
    "",
    " Mình đang tập chụp nên rất tò mò.",
    " Nếu tiện bạn chia sẻ thêm cách chỉnh màu nhẹ nhé.",
    " Cảm ơn bạn nhiều nha.",
    " Độ nét nhìn rất vừa mắt.",
  ],
  ask_recipe: [
    "",
    "",
    " Mình rất muốn thử lại vào cuối tuần.",
    " Cảm ơn bạn chia sẻ nhé.",
    " Nghe bạn gợi ý chắc sẽ dễ làm hơn.",
  ],
  ask_apply: [
    "",
    "",
    " Cảm ơn team đã chia sẻ thông tin rõ ràng.",
    " Mình đã lưu lại để chuẩn bị hồ sơ cẩn thận.",
    " Mong sớm nhận được phản hồi từ bên bạn.",
  ],
  ask_song: [
    "",
    "",
    " Giai điệu hợp không khí bài đăng quá.",
    " Cảm ơn bạn trước nha.",
    " Để mình thêm vào danh sách nghe buổi tối.",
  ],
  praise_mood: [
    "",
    "",
    " Mong bạn tiếp tục giữ mạch chia sẻ tự nhiên như vầy.",
    " Xem xong thấy tinh thần thoải mái hẳn.",
    " Lâu lâu dừng lại một nhịp thế này rất đáng.",
    " Đúng kiểu nội dung càng xem càng thấy nhẹ lòng.",
    " Nhịp sống chậm lại chút nhìn hay hơn hẳn.",
    " Rất hợp để xem vào lúc rảnh rỗi cuối ngày.",
  ],
  praise_visual: [
    "",
    "",
    " Chi tiết vừa đủ nên tổng thể rất hài hòa.",
    " Bạn bắt khoảnh khắc có tâm thật.",
    " Phong cách này bền mắt, xem lâu vẫn thích.",
    " Cách giữ màu tự nhiên khiến ảnh có hồn hơn.",
    " Điểm mạnh nằm ở góc nhìn rất gần gũi.",
    " Không cần hiệu ứng cầu kỳ vẫn rất cuốn.",
  ],
  praise_edit: [
    "",
    "",
    " Xem trọn vẹn từ đầu tới cuối không bị ngắt mạch.",
    " Tiết tấu vừa phải nên rất dễ chịu.",
    " Bạn dựng gọn gàng và có gu lắm.",
    " Độ chuyển sáng và âm thanh khớp nhau ghê.",
  ],
  praise_style: [
    "",
    "",
    " Dễ phối lại cho nhiều dịp khác nhau.",
    " Tổng thể rất lịch sự và tự nhiên.",
    " Rất hợp với thời tiết dạo gần đây.",
    " Nhìn gọn gàng nhưng vẫn có cá tính riêng.",
  ],
  share_experience: [
    "",
    "",
    " Đúng là những trải nghiệm nhỏ lại nhớ lâu nhất.",
    " Đọc bài bạn làm mình thấy đồng cảm ghê.",
    " Mong sắp tới cũng có dịp giống như vầy.",
    " Mình cũng hay ghi lại bằng ảnh để sau này xem.",
    " Những thứ giản dị vậy lúc nào cũng bền.",
  ],
  save_bookmark: [
    "",
    "",
    " Để cuối tuần rảnh sắp xếp đi ngay.",
    " Bài chia sẻ thực tế và dễ áp dụng lắm.",
    " Thỉnh thoảng mở lại lấy cảm hứng cũng hay.",
    " Danh sách dự định lại có thêm một gợi ý ổn áp.",
  ],
  invite: [
    "",
    "",
    " Chắc sẽ có nhiều câu chuyện vui lắm đây.",
    " Chuẩn bị sớm thì không khí càng trọn vẹn.",
    " Hôm nào mọi người rảnh nhớ hẹn trước nha.",
    " Đi cùng nhau lúc nào cũng vui hơn đi một mình.",
  ],
  general_support: [
    "",
    "",
    " Rất mong chờ những cập nhật tiếp theo từ bạn.",
    " Chúc mọi kế hoạch sắp tới đều thuận lợi.",
    " Luôn trân trọng những chia sẻ chân thật như vầy.",
    " Giữ vững phong độ đều đặn nhé.",
  ],
};

// Optional short opener clauses that stay grammatically natural when prepended to any statement (never questions!).
const NATURAL_LEAD_INS = [
  "",
  "",
  "",
  "Thật sự, ",
  "Cá nhân mình thấy ",
  "Mới lướt qua đã thấy ",
  "Phải công nhận ",
  "Xem kỹ mới thấy ",
  "Nói thật là ",
  "Đúng ý mình luôn, ",
  "Lâu rồi mới thấy kiểu này, ",
  "Mình rất ưng điểm này: ",
];

// Subtle varied closing reflections appended for high-volume (buffed) uniqueness without losing context.
const HIGH_VOL_TAIL_NOTES = [
  "",
  " Xem lại lần nữa vẫn thích.",
  " Rất đúng tâm trạng hôm nay.",
  " Mong bạn ra thêm bài mới đều đều.",
  " Một gợi ý rất đáng tham khảo.",
  " Nhìn vừa gần gũi vừa có chất riêng.",
  " Cảm ơn bạn đã chia sẻ khoảnh khắc này.",
  " Chúc bạn luôn giữ được nguồn năng lượng tốt.",
  " Thật sự rất chỉn chu ở từng chi tiết nhỏ.",
  " Hợp để mở xem mỗi lúc cần thư giãn.",
  " Cảm giác chân thật nên xem rất dễ chịu.",
  " Chắc chắn sẽ còn ghé lại xem thêm.",
  " Đúng kiểu càng nhìn càng thấy có duyên.",
  " Góc nhìn đơn giản nhưng lại có chiều sâu.",
  " Tích cực và rất đáng để lưu lại.",
  " Khá ấn tượng với sự tự nhiên của bài này.",
  " Xem xong tự nhiên có thêm động lực.",
  " Cứ giữ nguyên phong cách nhẹ nhàng này nhé.",
  " Nhìn tổng thể rất cân đối và dễ mến.",
  " Dạo này thích xem những bài đời thường thế này hơn.",
  " Không quá ồn ào mà vẫn đọng lại lâu.",
  " Có dịp nhất định sẽ thử trải nghiệm tương tự.",
  " Chút bình yên giữa ngày bận rộn.",
  " Từng khung hình đều tạo cảm giác dễ chịu.",
];

const PLACE_CONTEXT_NOTE = (place) => (place ? ` Không khí ở ${place} lên hình vẫn nét riêng.` : "");

// Intent-matched natural Vietnamese replies for BOTH author and peer commenters.
const AUTHOR_REPLIES_BY_INTENT = {
  ask_location: [
    "Mình đi ở đoạn gần trung tâm, lúc nào rảnh mình nhắn tên cụ thể cho bạn nhé.",
    "Chỗ này dễ tìm lắm, ngay khúc yên tĩnh nên ngồi hay chụp đều thoải mái.",
    "Mình gửi thông tin chi tiết vào tin nhắn nha, cuối tuần rảnh bạn ghé thử.",
    "Ngay gần khu hay đi thôi bạn ơi, có dịp qua trải nghiệm thử rồi chia sẻ cảm nhận nha.",
    "Mình ghi lại vị trí rồi, bạn cứ đi hướng thoáng ít xe là thấy liền.",
    "Ở đây mở khá đều, bạn đi buổi sáng hoặc xế chiều sẽ dễ chọn góc đẹp nhất.",
    "Hôm nào tiện qua mình chỉ đường cụ thể cho, đi một lần là nhớ liền.",
    "Mình thấy chỗ này khá đáng ghé, nhắn mình khi bạn lên lịch nhé.",
  ],
  ask_time: [
    "Hôm đó mình tranh thủ đi sớm hơn thường ngày nên không khí khá vắng và thoáng.",
    "Mình ghé tầm đầu giờ khi ánh sáng còn dịu, chưa bị đông người lắm.",
    "Bạn canh đi trước giờ cao điểm khoảng nửa tiếng là yên tĩnh dễ chịu nhất.",
    "Hôm đó may trời mát nên khung giờ nào lên màu cũng ổn.",
    "Mình đi đúng lúc trời mới ngớt nắng, ánh sáng nhẹ nên nhìn tự nhiên.",
    "Thường giữa tuần sẽ vắng hơn cuối tuần, nếu sắp xếp được bạn thử đi giờ đó nhé.",
    "Chụp nhanh chừng mười lăm phút lúc trời vừa ổn là được khung ưng ý rồi.",
    "Mình cũng bất ngờ vì khung giờ đó lại êm và đẹp hơn dự tính.",
  ],
  ask_camera: [
    "Mình chụp bằng điện thoại thôi, chỉ giảm nhẹ sáng và giữ nguyên màu gốc cho tự nhiên.",
    "Mình canh ngược sáng vừa đủ rồi chỉnh tương phản nhẹ một chút là xong.",
    "Chủ yếu nhờ ánh sáng tự nhiên hôm đó đẹp sẵn nên không cần chỉnh nhiều đâu.",
    "Mình giữ nguyên độ nét gốc, cắt khung gọn lại cho đỡ rối chi tiết xung quanh.",
    "Hôm đó mình cầm máy nhỏ quen tay, đặt nét trực tiếp vào phần sáng nhất.",
    "Mình không dùng preset mạnh đâu, chỉ cân bằng lại nhiệt độ màu cho dịu mắt thôi.",
    "Cứ ưu tiên đứng gần nguồn sáng tự nhiên là điện thoại nào cũng lên rất ổn.",
    "Cảm ơn bạn để ý nha, khi nào có dịp mình ghi lại cách chỉnh chi tiết hơn.",
  ],
  ask_recipe: [
    "Mình làm theo cách đơn giản nhất thôi, lát rảnh mình ghi lại từng bước gửi bạn nhé.",
    "Bí quyết nhỏ là đừng vội quá, cứ canh đúng nhiệt và nêm vừa tay là ổn.",
    "Mình thử vài lần rồi rút ra công thức gọn nhẹ nhất, nhắn mình gửi bạn tham khảo nha.",
    "Nguyên liệu đều dễ tìm thôi bạn, để mình tổng hợp lại rồi chia sẻ thêm.",
    "Cảm ơn bạn thích nhé, hôm nào mình làm lại sẽ quay ngắn cho dễ theo dõi hơn.",
    "Thực ra cũng ngẫu hứng làm theo khẩu vị nhà mình thôi, rất vui vì bạn quan tâm.",
  ],
  ask_apply: [
    "Cảm ơn bạn quan tâm nha, bên mình vẫn đang nhận hồ sơ và phản hồi sớm qua email/tin nhắn.",
    "Quy trình bên mình gọn trong hai buổi trao đổi chính thôi, bạn cứ gửi hồ sơ để team xem nhé.",
    "Rất vui vì bạn để ý vị trí này, cứ nhắn trực tiếp cho mình nếu cần trao đổi thêm chi tiết.",
    "Cảm ơn bạn đã hỏi, bên mình ưu tiên tinh thần chủ động và phối hợp rõ ràng trong công việc.",
  ],
  ask_song: [
    "Để mình kiểm tra lại đúng tên bản nhạc rồi nhắn lại cho bạn ngay nha.",
    "Mình chọn từ danh sách nhạc nhẹ hay nghe buổi tối, rất vui vì hợp gu bạn.",
    "Bài đó nghe êm lắm, lát rảnh mình gửi tên đầy đủ cho bạn thêm vào playlist nhé.",
    "Cảm ơn bạn để ý phần nhạc nền, mình cũng nghe đi nghe lại mấy lần liền.",
  ],
  praise_mood: [
    "Cảm ơn bạn nhiều nha, mình cũng rất vui khi giữ được không khí dễ chịu đó.",
    "Nghe bạn chia sẻ vậy thấy ấm lòng hẳn, cảm ơn bạn đã ghé xem nhé.",
    "Đúng cảm giác mình muốn truyền tải luôn, cảm ơn bạn nhiều ạ.",
    "Cảm ơn lời khen chân thành của bạn, chúc bạn một ngày thật nhẹ nhàng nhé.",
    "Mình rất vui vì bài đăng mang lại chút thư giãn cho bạn.",
    "Những bình luận nhẹ nhàng như vầy làm mình có thêm nhiều động lực chia sẻ.",
    "Cảm ơn bạn nhé, mong những bài sau vẫn giữ được cảm giác dễ chịu này.",
    "Thật sự quý khi có người đồng cảm đúng nhịp với mình.",
  ],
  praise_visual: [
    "Cảm ơn bạn đã để ý từng chi tiết nhỏ nhé, hôm đó ánh sáng đẹp sẵn nên may mắn bắt kịp.",
    "Cảm ơn lời khen của bạn nha, mình luôn cố giữ màu thật nhất có thể.",
    "Nghe bạn nhận xét vậy vui quá, góc này mình cũng đứng ngắm một lúc mới chụp.",
    "Cảm ơn bạn nhiều ạ, mình vẫn đang tập canh bố cục gọn hơn mỗi ngày.",
    "Hôm đó trời ủng hộ nên nhìn khung hình sáng và rõ nét hơn thường ngày.",
    "Rất vui vì cách mình giữ màu tự nhiên lại hợp mắt bạn.",
    "Cảm ơn bạn nhé, nhận xét của bạn khích lệ mình lắm.",
    "Chụp vội vài tấm thôi mà may lại có khung ưng ý nhất.",
  ],
  praise_edit: [
    "Cảm ơn bạn nhiều nhé, mình cắt gọn lại để nhịp xem được tự nhiên nhất.",
    "Nghe bạn khen phần dựng thấy vui ghê, mình chỉnh đi chỉnh lại mấy lần mới chốt.",
    "Cảm ơn bạn đã xem trọn vẹn clip nha, mình sẽ giữ tiết tấu nhẹ nhàng này ở bài sau.",
    "Rất vui vì âm thanh và khung hình hợp với bạn.",
    "Cảm ơn bạn góp lời tích cực, càng làm càng rút thêm được nhiều kinh nghiệm.",
    "Đúng kiểu mình muốn làm ngắn gọn mà vẫn giữ được cảm xúc gốc.",
  ],
  praise_style: [
    "Cảm ơn bạn nhiều nha, mình ưu tiên mặc thoải mái và dễ phối lại thôi.",
    "Rất vui vì kiểu phối đơn giản này hợp mắt bạn.",
    "Cảm ơn bạn nhé, hôm đó chọn nhanh cho hợp thời tiết mà lại khá ổn.",
    "Nghe bạn khen tự tin hẳn, cảm ơn bạn đã ghé xem bài nha.",
    "Mình thích tông gọn gàng dễ ứng dụng cho cả đi làm lẫn đi chơi.",
    "Cảm ơn lời khen dễ thương của bạn ạ.",
  ],
  share_experience: [
    "Đọc chia sẻ của bạn thấy đồng cảm ghê, đúng là mấy điều giản dị lại đọng lâu.",
    "Cảm ơn bạn kể lại trải nghiệm nha, nghe thôi đã thấy dễ chịu rồi.",
    "Mình cũng nghĩ vậy, nên dù bận mấy vẫn cố ghi lại một chút cho riêng mình.",
    "Chuẩn luôn bạn ơi, sau này mở lại xem sẽ thấy đáng giá lắm.",
    "Rất vui khi câu chuyện nhỏ của mình lại chạm đúng ký ức quen của bạn.",
    "Cảm ơn bạn đã góp thêm một góc nhìn thật gần gũi nhé.",
  ],
  save_bookmark: [
    "Cảm ơn bạn lưu lại nhé, hôm nào đi thử nhớ kể mình nghe cảm nhận nha.",
    "Mong gợi ý nhỏ này sẽ hữu ích cho lịch trình sắp tới của bạn.",
    "Rất vui vì bài chia sẻ giúp ích được chút gì đó cho bạn.",
    "Chúc bạn có buổi trải nghiệm thật vui và hợp ý nhé.",
    "Lúc nào đi về nhớ chia sẻ ảnh lại cho mọi người cùng xem nha.",
    "Cảm ơn bạn ủng hộ, khi nào rảnh mình cập nhật thêm vài góc khác nữa.",
  ],
  invite: [
    "Nghe hay quá, để hôm nào cả nhóm sắp xếp lịch rảnh rồi triển ngay thôi.",
    "Chuẩn bị trước cho vui bạn ơi, đi đông bao giờ cũng nhiều kỷ niệm.",
    "Chốt kèo sớm nhé, mình luôn sẵn sàng cho những buổi gặp mặt nhẹ nhàng.",
    "Cảm ơn bạn đã gợi ý nha, chắc chắn sẽ rất vui luôn.",
    "Hôm nào trống lịch mình nhắn rủ mọi người liền.",
  ],
  general_support: [
    "Cảm ơn bạn nhiều nha, lời chúc của bạn làm mình có thêm động lực lắm.",
    "Cảm ơn bạn luôn ghé ủng hộ nhé, chúc bạn cũng gặp thật nhiều điều thuận lợi.",
    "Rất trân trọng sự đồng hành của bạn, hẹn gặp lại ở bài tiếp theo nha.",
    "Cảm ơn bạn nhiều ạ, chúc bạn ngày mới bình an và nhiều năng lượng tốt.",
    "Nghe bạn động viên vui thật sự, mình sẽ cố gắng duy trì đều đặn hơn.",
    "Cảm ơn lời chúc dễ thương của bạn nha.",
  ],
};

const PEER_REPLIES_BY_INTENT = {
  ask_location: [
    "Mình cũng đang hóng địa chỉ chỗ này để cuối tuần ghé thử.",
    "Nếu bạn chủ bài chia sẻ vị trí thì cho mình xin ké với nhé.",
    "Chỗ này nhìn thoáng mát quá, ai đi rồi cho mình xin ít đánh giá luôn.",
    "Đúng kiểu không gian mình đang tìm quanh đây mấy bữa nay.",
    "Hóng thông tin từ bạn chủ bài để rủ thêm bạn đi cùng.",
    "Nhìn hình thôi đã thấy dễ chịu, tìm được chỗ yên như vậy giờ hơi khó.",
  ],
  ask_time: [
    "Mình cũng tò mò khung giờ này, canh đúng lúc vắng chụp lúc nào cũng đẹp hơn.",
    "Kinh nghiệm là đi sớm chút trời vừa mát lại đỡ đông người.",
    "Lót dép hóng câu trả lời để cuối tuần đi thử cho chuẩn giờ.",
    "Tầm ánh sáng dịu kiểu này thường không kéo dài lâu, bắt kịp đúng là hay.",
  ],
  ask_camera: [
    "Mình cũng thích kiểu giữ màu tự nhiên như vầy, đỡ bị bệt khi xem trên điện thoại.",
    "Ánh sáng đóng vai trò lớn nhất thật, đứng đúng hướng là ảnh khác hẳn.",
    "Hóng bí quyết chỉnh màu nhẹ của bạn chủ bài luôn nha.",
    "Nhìn độ nét rất vừa phải, xem lâu không bị chói mắt.",
  ],
  ask_recipe: [
    "Cho mình hóng công thức ké với nha, cuối tuần rảnh thử làm luôn.",
    "Nhìn đơn giản mà chỉn chu thật, mình cũng muốn tập làm theo.",
    "Ai có mẹo nhỏ thì chia sẻ thêm ở đây cho mọi người học hỏi với nhé.",
  ],
  ask_apply: [
    "Mình cũng đang quan tâm mảng này, hóng thêm chia sẻ từ team.",
    "Chúc bạn ứng tuyển thuận lợi và sớm gặp được môi trường phù hợp nhé.",
    "Thông tin chia sẻ rõ ràng thế này rất tiện cho ứng viên tham khảo.",
  ],
  ask_song: [
    "Mình cũng đang muốn tìm đúng tên bài nhạc nền này luôn.",
    "Hóng tên bài để thêm ngay vào playlist nghe buổi tối.",
    "Nhạc nhẹ thế này mở lúc làm việc hay thư giãn đều hợp.",
  ],
  default: [
    "Đồng ý với bạn luôn, xem qua là thấy dễ chịu liền.",
    "Mình cũng ấn tượng đúng điểm đó khi lướt qua bài này.",
    "Chuẩn quá, những chia sẻ tự nhiên thế này lúc nào cũng dễ mến.",
    "Góc nhìn hay quá, đọc bình luận của bạn thấy vui lây.",
    "Công nhận luôn, không cần phô trương vẫn giữ được sức hút riêng.",
    "Cũng đang định bình luận y hệt ý này luôn.",
    "Đúng gu mình thích nên phải dừng lại đọc thêm bình luận.",
    "Bình luận chuẩn ý quá, hoàn toàn đồng tình với bạn.",
    "Đọc bình luận thấy bầu không khí dễ chịu thật.",
    "Đọc mấy chia sẻ nhẹ nhàng thế này thấy cuối ngày bớt mệt hẳn.",
    "Rất thích cách mọi người tương tác văn minh như thế này.",
    "Mình cũng lưu lại luôn để khi cần mở ra xem lại.",
    "Chuẩn thật, chi tiết nhỏ nhưng làm cả bài có hồn hơn hẳn.",
    "Ý này rất hợp lý, cảm ơn bạn đã chia sẻ thêm góc nhìn nhé.",
    "Thật sự, càng xem kỹ càng thấy bài đăng chỉn chu hơn.",
    "Thích nhất là cảm giác chân thật từ cả bài đăng lẫn bình luận.",
  ],
};

// Deterministic reply suffix variations so high-volume reply threads never duplicate inside a post.
const REPLY_SOFT_TAILS = [
  "",
  " Chúc bạn cuối tuần thật thoải mái nha.",
  " Mong sẽ còn dịp trao đổi thêm với bạn.",
  " Có gì hay bạn cứ chia sẻ tiếp nhé.",
  " Nghe xong tự nhiên thấy vui cả ngày.",
  " Cảm ơn bạn đã dành thời gian ghé qua.",
  " Hy vọng sớm có thêm cập nhật mới.",
  " Thật sự rất trân trọng lời góp ý này.",
  " Đúng kiểu chia sẻ nhỏ mà có ích.",
  " Rất hợp để giữ tinh thần tích cực.",
  " Lần sau ghé lại chắc chắn sẽ ổn hơn nữa.",
  " Cứ giữ nhịp nhẹ nhàng vậy là đẹp nhất.",
];

// Gender-aware verified/KOL comments that still stay strictly grounded in topic & anchor!
const VERIFIED_COMMENT_TEMPLATES = {
  coffee: (a, p) => [
    `Góc uống ${a}${p ? ` ở ${p}` : ""} nhìn có gu quá, hôm nào rảnh phải ghé trải nghiệm mới được.`,
    `Ánh sáng quán này lên cùng ${a} dịu mắt thật sự, rất đúng tinh thần thư giãn.`,
    `Xem ${a} thấy muốn gác hết lịch quay lại ngồi một buổi yên tĩnh quá.`,
    `Đúng kiểu buổi sáng lý tưởng bên ${a}, nhìn thôi đã thấy dễ chịu rồi.`,
    `Cách bạn ghi lại góc ${a} tinh tế quá, màu sắc ấm áp vừa mắt.`,
    `Cuối tuần mà có ${a} ở không gian như vầy thì nạp lại năng lượng nhanh lắm.`,
  ],
  food: (a, p) => [
    `Nhìn ${a}${p ? ` ở ${p}` : ""} chỉn chu hấp dẫn ghê, lưu lại ngay để dịp sau đi thử.`,
    `Màu sắc món ${a} lên quá tự nhiên, xem lúc đói đúng là thử thách thật.`,
    `Cách bạn ghi lại ${a} rất gần gũi và ngon mắt.`,
    `Trình bày gọn gàng mà vẫn giữ đúng vẻ hấp dẫn của ${a}.`,
    `Đúng kiểu món nhìn một lần là nhớ, cuối tuần phải thử ${a} mới được.`,
  ],
  beach: (a, p) => [
    `Khung cảnh ${a}${p ? ` ở ${p}` : ""} trong veo đẹp quá, đúng chất nghỉ dưỡng.`,
    `Màu nước và ánh sáng của ${a} cân đối thật, nhìn là muốn xách máy lên đường.`,
    `Đứng trước ${a} yên bình thế này chắc đầu óc thoáng hẳn ra.`,
    `Góc rộng lấy trọn nét thoáng đãng của ${a}, xem thích mắt ghê.`,
  ],
  travel: (a, p) => [
    `Bộ ảnh ${a}${p ? ` tại ${p}` : ""} giàu cảm xúc quá, góc nhìn rất thoáng.`,
    `Nhịp kể chuyện trong ${a} nhẹ nhàng nhưng vẫn giữ được nét đặc trưng riêng.`,
    `Ánh sáng và màu sắc của ${a} đúng kiểu nhìn là muốn lên kế hoạch đi ngay.`,
    `Mỗi khung hình trong ${a} đều có điểm nhấn rõ ràng, xem rất cuốn.`,
  ],
  nature: (a) => [
    `Khoảnh khắc ${a} hiếm có thật, giữ nguyên sắc độ tự nhiên nhìn rất dễ chịu.`,
    `Đứng giữa khung cảnh ${a} này chắc nạp lại được rất nhiều cảm hứng mới.`,
    `Sắc độ mềm mại quanh ${a} lên hình đẹp một cách bình dị.`,
    `Những giây phút gặp ${a} như vầy ngoài đời chắc còn ấn tượng hơn nữa.`,
  ],
  work: (a) => [
    `Nhìn ${a} ngăn nắp và tập trung thế này rất truyền cảm hứng cho anh em làm nghề.`,
    `Tinh thần làm việc chỉn chu từ những chi tiết nhỏ trong ${a}, chúc dự án thật suôn sẻ.`,
    `Góc nhìn thực tế và gọn gàng quanh ${a}, rất đáng học hỏi.`,
    `Năng lượng tập trung cao độ trong ${a} nhìn là thấy hiệu quả liền.`,
  ],
  video: (a) => [
    `Nhịp cắt của ${a} mượt và vừa vặn quá, giữ được đúng cảm xúc ban đầu.`,
    `Góc máy và màu của ${a} rất ổn định, xem liền mạch không hề bị rối.`,
    `Cách dựng tiết tấu cho ${a} tinh tế thật, xem hết clip lúc nào không hay.`,
    `Khung hình chuyển mượt và giữ được chất tự nhiên riêng của ${a}.`,
    `Độ sáng và bố cục trong ${a} rất đều tay, xem lại lần nữa vẫn ưng.`,
  ],
  fashion: (a) => [
    `Tổng thể ${a} tối giản mà tinh tế, chọn ánh sáng cũng rất hợp chất liệu.`,
    `Cách phối ${a} gọn gàng và có cá tính riêng lắm.`,
    `Phom dáng và màu sắc của ${a} cân đối quá, nhìn rất chỉn chu.`,
  ],
  art: (a) => [
    `Bố cục của ${a} rất có chiều sâu, nét xử lý nhìn đầy cảm xúc.`,
    `Màu sắc và khoảng thở trên ${a} cân đối quá.`,
    `Nét thể hiện riêng trong ${a} nhìn rất cuốn hút.`,
  ],
  music: (a) => [
    `Giai điệu của ${a} êm tai quá, nghe lúc cần tập trung hay thư giãn đều hợp.`,
    `Cảm xúc trong ${a} nhẹ nhàng và rất dễ chạm.`,
    `Tiết tấu của ${a} mượt mà, nghe lặp lại vẫn không chán.`,
  ],
  general: (a) => [
    `Tinh thần và sự chỉn chu trong ${a} nhìn rất cuốn, giữ nhịp này đều nha.`,
    `Góc nhìn tự nhiên mà vẫn rất có chất riêng, xem xong thấy dễ chịu hẳn.`,
    `Rất thích cách bạn giữ sự chân thật trong từng khung hình.`,
    `Màu sắc nhẹ nhàng mà vẫn nổi bật được điểm nhấn chính.`,
    `Cách chia sẻ gần gũi và đều tay thế này xem lúc nào cũng thích.`,
  ],
};

function coprimePick(seed, index, len) {
  if (len <= 1) return 0;
  // Pick an odd step coprime-ish with len using mixed hash; final dedup Set guarantees 0 collision per post.
  const stepCandidates = [7, 11, 13, 17, 19, 23, 29, 31];
  let step = stepCandidates[fnv1a(`${seed}:step`) % stepCandidates.length];
  while (step > 1 && len % step === 0) step++;
  return (fnv1a(`${seed}:base`) + index * step) % len;
}

export function buildContextualComment({
  postId,
  index,
  postText = "",
  topic = "",
  postType = "image",
  isVerified = false,
  isHighVolume = false,
  usedKeys = null,
}) {
  const ctx = extractContentContext(postText, topic, postType);
  const resolvedTopic = ctx.topic;
  const safeAnchors = ctx.topicAnchors;
  const anchor = safeAnchors[fnv1a(`${postId}:anc:${index}`) % safeAnchors.length];
  const seed = `${postId}:cmt`;

  if (isVerified) {
    const fn = VERIFIED_COMMENT_TEMPLATES[resolvedTopic] || VERIFIED_COMMENT_TEMPLATES.general;
    const pool = fn(anchor, ctx.place);
    const baseText = pool[(fnv1a(`${postId}:ver:${index}`) + index) % pool.length];
    const followPool = FOLLOW_UPS_BY_INTENT.praise_mood;
    let finalText = normalizeSentence(baseText);
    if (usedKeys && usedKeys.has(normalizeCaptionKey(finalText))) {
      let resolved = false;
      for (let t = 0; t < followPool.length && !resolved; t++) {
        const f = followPool[(fnv1a(`${postId}:verf:${index}`) + t) % followPool.length];
        if (!f) continue;
        const cand = normalizeSentence(`${baseText}${f}`);
        if (!usedKeys.has(normalizeCaptionKey(cand))) {
          finalText = cand;
          resolved = true;
        }
      }
      for (let t = 0; t < HIGH_VOL_TAIL_NOTES.length && !resolved; t++) {
        const n = HIGH_VOL_TAIL_NOTES[(fnv1a(`${postId}:vert:${index}`) + t) % HIGH_VOL_TAIL_NOTES.length];
        if (!n) continue;
        const cand = normalizeSentence(`${baseText}${n}`);
        if (!usedKeys.has(normalizeCaptionKey(cand))) {
          finalText = cand;
          resolved = true;
        }
      }
      if (!resolved) {
        finalText = normalizeSentence(
          `${baseText}${followPool[(index + 1) % followPool.length] || ''}${HIGH_VOL_TAIL_NOTES[(index + 1) % HIGH_VOL_TAIL_NOTES.length] || ''}`
        );
      }
    }
    if (usedKeys) usedKeys.add(normalizeCaptionKey(finalText));
    return {
      text: finalText,
      intent: "praise_mood",
      topic: resolvedTopic,
      anchor,
    };
  }

  const baseEntries = TOPIC_COMMENTS[resolvedTopic] || TOPIC_COMMENTS.general;
  const entries =
    resolvedTopic === "work" && ctx.isHiring
      ? [...WORK_HIRING_COMMENTS, ...baseEntries]
      : baseEntries;

  const attemptCount = usedKeys ? 24 : 1;
  let lastResult = null;

  for (let attempt = 0; attempt < attemptCount; attempt++) {
    const mixIdx = index + attempt * 17;
    const entryPos = coprimePick(`${seed}:e`, mixIdx, entries.length);
    const [intent, builder] = entries[entryPos];
    const useAnchor = safeAnchors[(fnv1a(`${postId}:a:${mixIdx}`) + attempt) % safeAnchors.length];
    let sentence = builder(useAnchor, ctx.place);

    const isAskIntent = intent.startsWith("ask_") || sentence.includes("?");
    const followPool = FOLLOW_UPS_BY_INTENT[intent] || FOLLOW_UPS_BY_INTENT.praise_mood;
    const followIdx =
      attempt > 0 || isHighVolume || fnv1a(`${seed}:froll:${mixIdx}`) % 100 < 78
        ? coprimePick(`${seed}:f:${intent}`, mixIdx + attempt * 5, followPool.length)
        : 0;
    const follow = followPool[followIdx] || "";

    if (!isAskIntent && (isHighVolume || attempt >= 2 || fnv1a(`${seed}:lroll:${mixIdx}`) % 100 < 40)) {
      const lead = NATURAL_LEAD_INS[coprimePick(`${seed}:lead`, mixIdx + attempt * 3, NATURAL_LEAD_INS.length)];
      if (lead) {
        sentence = `${lead}${lcFirst(sentence)}`;
      }
    }

    let full = `${sentence}${follow}`;

    if (ctx.place && !sentence.includes(ctx.place) && (attempt >= 1 || (isHighVolume && mixIdx % 7 === 0))) {
      full += PLACE_CONTEXT_NOTE(ctx.place);
    }

    if (isHighVolume || attempt >= 1 || (!follow && fnv1a(`${seed}:htroll:${mixIdx}`) % 100 < 55)) {
      const tailNote = HIGH_VOL_TAIL_NOTES[coprimePick(`${seed}:tail`, mixIdx + Math.floor(mixIdx / entries.length), HIGH_VOL_TAIL_NOTES.length)];
      if (tailNote && !full.includes(tailNote.trim())) {
        full += tailNote;
      }
    }

    full = normalizeSentence(full);
    lastResult = { text: full, intent, topic: resolvedTopic, anchor: useAnchor };
    const key = normalizeCaptionKey(full);
    if (!usedKeys || !usedKeys.has(key)) {
      if (usedKeys) usedKeys.add(key);
      return lastResult;
    }
  }

  // Extremely rare fallback: combine with an orthogonal topic-safe time cue (never a numeric suffix like "(14)").
  const timeTail = ctx.timeCue ? ` Hợp xem vào ${ctx.timeCue} ghê.` : ` Đúng kiểu bình yên rất riêng.`;
  const fallbackText = normalizeSentence(`${lastResult.text}${timeTail}`);
  if (usedKeys) usedKeys.add(normalizeCaptionKey(fallbackText));
  return { ...lastResult, text: fallbackText };
}

const REPLY_SECOND_NOTES = [
  "",
  " Mong sớm có thêm bài chia sẻ tiếp theo.",
  " Không khí bài này thật sự dễ chịu.",
  " Đúng kiểu tương tác tích cực mà mình thích.",
  " Hy vọng sắp tới có dịp trải nghiệm giống vậy.",
  " Nhìn chung là rất ổn áp luôn.",
  " Rất vui khi mọi người đều có cùng cảm nhận.",
  " Cứ giữ tinh thần thoải mái này nha.",
  " Lâu lâu đọc lại vẫn thấy dễ mến.",
  " Những góc nhìn chân thật lúc nào cũng đáng quý.",
];

export function buildContextualReply({
  postId,
  index,
  replyIndex = 0,
  postText = "",
  topic = "",
  postType = "image",
  parentIntent = "praise_mood",
  isAuthorReply = false,
  parentGender = "",
  usedKeys = null,
}) {
  const ctx = extractContentContext(postText, topic, postType);
  const resolvedIntent = AUTHOR_REPLIES_BY_INTENT[parentIntent] ? parentIntent : "praise_mood";
  const pool = isAuthorReply
    ? AUTHOR_REPLIES_BY_INTENT[resolvedIntent]
    : (PEER_REPLIES_BY_INTENT[resolvedIntent] || PEER_REPLIES_BY_INTENT.default);
  const seed = `${postId}:rpl:${isAuthorReply ? "a" : "p"}:${resolvedIntent}`;
  const maxAttempts = usedKeys ? Math.min(pool.length * REPLY_SOFT_TAILS.length * 2, 160) : 1;
  let lastText = "";

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seq = index * 7 + replyIndex * 5 + attempt;
    const base = pool[coprimePick(`${seed}:b`, seq, pool.length)];

    const useTail = attempt > 0 || fnv1a(`${seed}:troll:${index}:${replyIndex}`) % 100 < 62;
    const tail = useTail
      ? REPLY_SOFT_TAILS[coprimePick(`${seed}:t`, seq + Math.floor(attempt / pool.length) * 3, REPLY_SOFT_TAILS.length)]
      : "";
    const extra = attempt >= 10
      ? REPLY_SECOND_NOTES[coprimePick(`${seed}:ex`, seq + attempt, REPLY_SECOND_NOTES.length)]
      : "";
    let candidate = normalizeSentence(`${base}${tail}${extra}`);

    // Guarantee gender neutrality for male commenters.
    if (parentGender === "men") {
      candidate = candidate.replace(/người đẹp/gi, "bạn");
    }

    lastText = candidate;
    const key = normalizeCaptionKey(candidate);
    if (!usedKeys || !usedKeys.has(key)) {
      if (usedKeys) usedKeys.add(key);
      return { text: candidate, intent: resolvedIntent };
    }
  }

  // Deterministic scan using safe same-topic anchor if a massive single slice exhausts primary combinations.
  const safeAnchor = ctx.topicAnchors[fnv1a(`${postId}:ranc:${index}:${replyIndex}`) % ctx.topicAnchors.length];
  for (let k = 0; k < REPLY_SECOND_NOTES.length; k++) {
    const alt = normalizeSentence(`${lastText} Mình cũng thích phần ${safeAnchor} này.${REPLY_SECOND_NOTES[k]}`);
    const altKey = normalizeCaptionKey(alt);
    if (!usedKeys || !usedKeys.has(altKey)) {
      if (usedKeys) usedKeys.add(altKey);
      return { text: alt, intent: resolvedIntent };
    }
  }
  const fallback = normalizeSentence(`${lastText} Phần ${safeAnchor} đúng là điểm nhấn.`);
  if (usedKeys) usedKeys.add(normalizeCaptionKey(fallback));
  return { text: fallback, intent: resolvedIntent };
}

export function randomNonRoundLikeCount(seedStr) {
  const h = fnv1a(`cmtlike:${seedStr}`);
  const r = h % 100;
  if (r < 38) return 0;
  if (r < 78) return 1 + (h % 11);
  return 12 + (h % 47);
}

export function computeVirtualCommentCount({ postId, likes = 50, type = "image", mediaCount = 1 }) {
  const h = fnv1a(`ccount:${postId}`);
  const ratio = 0.012 + ((h % 1000) / 1000) * 0.016;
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
  return buildContextualComment({ postId, index, postText, topic, postType }).text;
}

export function buildVirtualReplyText({
  postId,
  index,
  replyIndex = 0,
  postText = "",
  topic = "lifestyle",
  postType = "image",
  parentIntent = "praise_mood",
  isAuthorReply = false,
  parentGender = "",
}) {
  return buildContextualReply({
    postId,
    index,
    replyIndex,
    postText,
    topic,
    postType,
    parentIntent,
    isAuthorReply,
    parentGender,
  }).text;
}

export function buildVirtualCommentCreatedAt(postCreatedAt, count, index, seedStr) {
  const postMs = postCreatedAt ? new Date(postCreatedAt).getTime() : Date.now() - 3 * 86400000;
  const windowMs = Math.max(3600000, Math.min(Date.now() - postMs, 6 * 86400000));
  const h = fnv1a(`ctime:${seedStr}`);
  const offset = Math.floor(((index + 1) / (count + 2)) * windowMs * 0.9) + (h % 900000);
  return new Date(Math.min(Date.now() - 60000, postMs + 300000 + offset)).toISOString();
}
