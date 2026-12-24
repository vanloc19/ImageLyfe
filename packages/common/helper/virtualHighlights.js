import { REAL_VIRTUAL_VIDEOS } from './realVirtualVideos.js';
import { VIRTUAL_HOME_FEED } from './realisticEngagement.js';

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const PHOTO_POOL = (() => {
  const urls = [];
  const seen = new Set();
  for (const post of VIRTUAL_HOME_FEED) {
    if (post.type === 'image' && post.fileUrl && !seen.has(post.fileUrl)) {
      seen.add(post.fileUrl);
      urls.push({ url: post.fileUrl, caption: post.caption || '' });
    }
    if (Array.isArray(post.media)) {
      for (const m of post.media) {
        if (m?.type === 'image' && m.url && !seen.has(m.url)) {
          seen.add(m.url);
          urls.push({ url: m.url, caption: post.caption || '' });
        }
      }
    }
  }
  return urls;
})();

const HIGHLIGHT_THEMES = [
  { title: 'Đà Lạt 🌲', captions: ['Sáng sớm sương mù Đà Lạt 🌫️', 'Ly cà phê ấm giữa đồi thông ☕', 'Hoàng hôn chill cực kỳ ✨'] },
  { title: 'Cà phê ☕', captions: ['Góc quen cuối tuần ☕', 'Matcha đá xay siêu ngon 🍵', 'Ngồi chill đọc sách cả buổi 📖'] },
  { title: 'OOTD ✨', captions: ['Outfit hôm nay nhẹ nhàng thôi 👗', 'Lên đồ dạo phố cuối tuần 💫', 'Gương quen mỗi sáng 🪞'] },
  { title: 'Du lịch 🌊', captions: ['Biển xanh nắng vàng ☀️', 'Lưu lại cung đường siêu đẹp 🚗', 'Một chuyến đi chữa lành 🌴'] },
  { title: 'Foodie 🍜', captions: ['Quán ruột không thể bỏ qua 😋', 'Tối nay ăn gì cho ngon ta 🥢', 'Bánh ngọt chiều mưa 🍰'] },
  { title: 'Film 🎞️', captions: ['Cuộn film mới tráng xong 📷', 'Khoảnh khắc bình yên qua ống kính 35mm', 'Nắng chiều xuyên qua tán lá 🍃'] },
  { title: 'Vibes 🎶', captions: ['Mood hôm nay rất vui 🎀', 'Nhạc hay cho ngày năng động 🎧', 'Ánh đèn thành phố về đêm 🌃'] },
  { title: 'Besties 💖', captions: ['Cuối tuần cùng hội bạn thân 🥰', 'Đi đâu cũng vui miễn có nhau ✨', 'Kỷ niệm đáng nhớ 2026 💕'] },
];

function buildVideoThumb(videoUrl) {
  if (!videoUrl) return '';
  if (videoUrl.includes('/video/upload/') && videoUrl.endsWith('.mp4')) {
    return videoUrl
      .replace('/video/upload/', '/video/upload/so_1.5,w_480,c_limit/')
      .replace(/\.mp4$/i, '.jpg');
  }
  return '';
}

export function getVirtualHighlightsForUser(virtualUser) {
  if (!virtualUser?.username) return [];
  const seedBase = hashString(virtualUser.username);
  const albumCount = 4 + (seedBase % 2); // 4 to 5 clean albums per creator
  const highlights = [];
  const usedUrls = new Set();

  // Strictly exclusive highlight video ownership:
  // Featured women (36) use their dedicated highlightRealVideoIndex (72..107) — zero overlap with Reels, Stories, or any other creator!
  // Other virtual creators never borrow another creator's videos.
  const exclusiveHighlightVid =
    typeof virtualUser.highlightRealVideoIndex === 'number' &&
    REAL_VIRTUAL_VIDEOS[virtualUser.highlightRealVideoIndex]
      ? REAL_VIRTUAL_VIDEOS[virtualUser.highlightRealVideoIndex]
      : null;

  // Deterministic permutation of PHOTO_POOL per user so zero photos repeat across albums
  const photoTotal = PHOTO_POOL.length;
  const photoStep = photoTotal > 7 ? 7 : 1;
  let photoCursor = photoTotal > 0 ? seedBase % photoTotal : 0;

  const takeUniquePhoto = () => {
    if (photoTotal === 0) return null;
    for (let tries = 0; tries < photoTotal; tries++) {
      const candidate = PHOTO_POOL[(photoCursor + tries * photoStep) % photoTotal];
      if (candidate?.url && !usedUrls.has(candidate.url)) {
        photoCursor = (photoCursor + (tries + 1) * photoStep) % photoTotal;
        usedUrls.add(candidate.url);
        return candidate;
      }
    }
    return null;
  };

  for (let a = 0; a < albumCount; a++) {
    const theme = HIGHLIGHT_THEMES[(seedBase + a * 3) % HIGHLIGHT_THEMES.length];
    const slideCount = 3 + ((seedBase + a) % 2); // 3 to 4 unique slides per album
    const items = [];
    let coverUrl = '';

    for (let s = 0; s < slideCount; s++) {
      const createdAt = new Date(
        Date.now() - ((a * 19 + s * 4 + 2) % 90) * 86400000
      ).toISOString();

      // Place creator's own exclusive highlight video on album 0, slide 0 only
      if (a === 0 && s === 0 && exclusiveHighlightVid && !usedUrls.has(exclusiveHighlightVid.url)) {
        usedUrls.add(exclusiveHighlightVid.url);
        const posterUrl =
          exclusiveHighlightVid.posterUrl || buildVideoThumb(exclusiveHighlightVid.url);
        coverUrl = posterUrl;
        items.push({
          _id: `vhitem_${virtualUser.username}_${a}_${s}`,
          media: exclusiveHighlightVid.url,
          mediaType: 'video',
          posterUrl: posterUrl || null,
          caption: exclusiveHighlightVid.caption || theme.captions[0],
          createdAt,
        });
        continue;
      }

      const photo = takeUniquePhoto();
      if (photo) {
        if (!coverUrl) {
          coverUrl = photo.url;
        }
        items.push({
          _id: `vhitem_${virtualUser.username}_${a}_${s}`,
          media: photo.url,
          mediaType: 'image',
          caption: theme.captions[s % theme.captions.length] || photo.caption,
          createdAt,
        });
      }
    }

    if (!coverUrl && items[0]) {
      coverUrl =
        items[0].mediaType === 'image'
          ? items[0].media
          : items[0].posterUrl || buildVideoThumb(items[0].media);
    }

    if (items.length > 0) {
      highlights.push({
        _id: `vhl_${virtualUser.username}_${a}`,
        owner: String(virtualUser._id || virtualUser.id || ''),
        title: theme.title,
        coverUrl: coverUrl || virtualUser.profilePicture || '',
        items,
        isVirtual: true,
        createdAt: items[0].createdAt,
      });
    }
  }

  return highlights;
}
