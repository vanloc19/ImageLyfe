import { Story, User, ArchivedStorie, StoryMusic } from '@imagelyfe/db';
import { getVirtualStoriesByUser, getVirtualStoryGroupByStoryId, isVirtualStoryId, markVirtualStoryViewed, getVirtualUserByIdentifier, invalidateStoryCaches, invalidateCacheByPrefix, getCache, setCache, sendJsonWithEtag } from '@imagelyfe/common';
import { resolveAssets, attachAssets, uploadImage, uploadVideo, uploadAudio } from '@imagelyfe/media';
import { viewStory } from '../services/story.service.js';
import { getSocialIO } from '../sockets/socialIO.js';

// Lấy kho lưu trữ stories đã hết hạn
export const getArchivedStories = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: 'Bạn chưa đăng nhập hoặc token không hợp lệ' });
    }
    const myId = req.user.id;

    // Lấy tất cả stories đã archive của người dùng từ ArchivedStorie
    const archivedStories = await ArchivedStorie.find({
      author: myId
    })
      .populate('author', 'username profilePicture checkMark')
      .populate('viewers.user', 'username profilePicture')
      .sort({ createdAt: -1 })
      .lean();

    // Format stories mà không nhóm theo tháng
    const formattedStories = archivedStories.map(story => ({
      _id: story._id,
      media: story.media,
      mediaType: story.mediaType,
      mediaPublicId: story.mediaPublicId,
      caption: story.caption,
      createdAt: story.createdAt,
      expiresAt: story.expiresAt,
      isArchived: story.isArchived,
      viewCount: story.viewers?.length || 0,
      viewers: story.viewers || [],
      author: {
        _id: story.author._id,
        username: story.author.username,
        profilePicture: story.author.profilePicture,
        checkMark: story.author.checkMark
      },
      audio: story.audio || null,
      audioPublicId: story.audioPublicId || null,
      posterUrl: story.posterUrl || null,
      audioDuration: story.audioDuration || null,
      hasAudio: story.mediaType.includes('/audio'),
      isVideoWithAudio: story.mediaType === 'video/audio',
      isImageWithAudio: story.mediaType === 'image/audio',
      muteOriginalAudio: story.muteOriginalAudio || false,
      status: 'archived'
    }));

    res.status(200).json({
      success: true,
      archivedStories: formattedStories
    });

  } catch (error) {
    console.error('Lỗi khi lấy kho lưu trữ stories:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi lấy kho lưu trữ stories'
    });
  }
};

// Tạo story mới - hỗ trợ upload audio trực tiếp hoặc chọn nhạc từ kho StoryMusic
export const createStory = async (req, res) => {
  try {
    const {
      caption,
      posterDataUrl,
      musicId,
      audioUrl: bodyAudioUrl,
      audioStart: bodyAudioStart,
      audioDuration: bodyAudioDuration,
      videoDuration: bodyVideoDuration,
      muteOriginalAudio: bodyMuteOriginal,
      musicName,
      musicAuthor,
      musicImage,
      showMusicCard: bodyShowMusicCard,
      captionX: bodyCaptionX,
      captionY: bodyCaptionY,
    } = req.body;
    const authorId = req.user.id;

    // Kiểm tra có file media không
    const verified = req.body.assets && await resolveAssets(authorId,'story',req.body);
    const identity = verified ? {clientRequestId:req.body.clientRequestId, slideId:req.body.slideId} : {};
    if (verified) {
      if (typeof identity.slideId !== 'string' || !identity.clientRequestId.endsWith(':'+identity.slideId)) return res.status(400).json({message:'Mã tin không hợp lệ.'});
      const story = await Story.findOne({author:authorId,...identity}).populate('author','username profilePicture checkMark');
      if (story) return res.json({success:true,story});
    }
    if (!verified && !req.files?.media) {
      return res.status(400).json({
        success: false,
        message: 'Cần tải lên media cho story'
      });
    }

    const mediaFile = req.files?.media?.[0];
    const audioFile = verified?.[1] || req.files?.audio?.[0];

    // Tra cứu nhạc từ kho StoryMusic nếu người dùng chọn sẵn
    let selectedMusicDoc = null;
    if (!audioFile && musicId) {
      selectedMusicDoc = await StoryMusic.findById(musicId).lean();
    }

    if (verified && (musicId || bodyAudioUrl) && !selectedMusicDoc?.media) return res.status(400).json({message:'Nhạc không hợp lệ.'});
    const hasExternalMusic = Boolean(selectedMusicDoc?.media || bodyAudioUrl);
    const hasAnyAudio = Boolean(audioFile || hasExternalMusic);

    // Xác định loại media gốc
    const baseMediaType = verified?.[0]?.type || (mediaFile.mimetype.startsWith('image/') ? 'image' : 'video');

    // Lấy thông tin user để kiểm tra username
    const authorUser = await User.findById(authorId).lean();
    let isVanloc = false;
    if (authorUser && authorUser.username === 'vanloc19_6') {
      isVanloc = true;
    }

    // Xác định mediaType cuối cùng
    const mediaType = hasAnyAudio ? `${baseMediaType}/audio` : baseMediaType;

    // Upload media file
    let mediaResult;
    let videoDuration = null;
    if (baseMediaType === 'image') {
      mediaResult = verified?.[0] || await uploadImage(mediaFile.path, 'stories');
    } else {
      const posterBuffer =
        typeof posterDataUrl === 'string' && posterDataUrl.startsWith('data:image/')
          ? Buffer.from(posterDataUrl.split(',')[1] || '', 'base64')
          : null;
      mediaResult = verified?.[0] || await uploadVideo(mediaFile.path, 'stories', {
        posterBuffer,
        posterMime: /^data:(image\/[a-z0-9.+-]+);/i.exec(posterDataUrl || '')?.[1] || 'image/jpeg',
      });
      const parsedBodyDur = Number(bodyVideoDuration);
      const rawDur =
        Number(mediaResult.duration) ||
        (Number.isFinite(parsedBodyDur) && parsedBodyDur > 0 ? parsedBodyDur : null);
      if (rawDur) {
        videoDuration = Math.min(rawDur, 60);
        if (rawDur > 60.5 && !hasAnyAudio) {
          return res.status(400).json({
            success: false,
            message: 'Video gốc không được vượt quá 1 phút.'
          });
        }
      }
    }

    // Upload audio file nếu người dùng gửi file rời
    let audioResult = null;
    if (audioFile) {
      audioResult = verified?.[1] || await uploadAudio(audioFile.path, 'stories/audio');
    }

    // Tạo story mới
    const parsedCapX = Number(bodyCaptionX);
    const parsedCapY = Number(bodyCaptionY);
    const storyData = {
      ...identity,
      author: authorId,
      media: mediaResult.secure_url,
      mediaType,
      mediaPublicId: mediaResult.publicId,
      mediaProvider: mediaResult.provider,
      mediaStorageKey: mediaResult.storageKey,
      posterUrl: mediaResult.posterUrl || null,
      posterStorageKey: mediaResult.posterStorageKey || null,
      caption,
      showMusicCard: bodyShowMusicCard !== 'false',
      captionPos: {
        x: Number.isFinite(parsedCapX) ? Math.min(0.92, Math.max(0.08, parsedCapX)) : 0.5,
        y: Number.isFinite(parsedCapY) ? Math.min(0.88, Math.max(0.14, parsedCapY)) : 0.8,
      },
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    };

    if (videoDuration) {
      storyData.videoDuration = videoDuration;
    }

    // Gắn thông tin nhạc (ưu tiên file upload rời, nếu không thì dùng nhạc từ kho StoryMusic)
    if (audioResult) {
      storyData.audio = audioResult.secure_url;
      storyData.audioPublicId = audioResult.publicId;
      storyData.audioProvider = audioResult.provider;
      storyData.audioStorageKey = audioResult.storageKey;
      storyData.audioStart = Math.max(0, Number(bodyAudioStart) || 0);
      const targetDur =
        baseMediaType === 'video' && videoDuration
          ? Math.min(videoDuration, Number(audioResult.duration) || videoDuration)
          : Number(bodyAudioDuration) || audioResult.duration || 15;
      storyData.audioDuration = Math.max(3, Math.round(targetDur * 10) / 10);
      if (baseMediaType === 'video') {
        storyData.muteOriginalAudio = bodyMuteOriginal !== 'false';
      }
    } else if (hasExternalMusic) {
      const resolvedUrl = selectedMusicDoc?.media || bodyAudioUrl;
      const trackTotalDur = Number(selectedMusicDoc?.duration) || 30;
      const parsedStart = Math.max(
        0,
        Math.min(Number(bodyAudioStart) || 0, Math.max(0, trackTotalDur - 3))
      );
      const remaining = Math.max(3, trackTotalDur - parsedStart);
      const parsedReqDur = Number(bodyAudioDuration);

      // Nếu là video: thời lượng nhạc TỰ ĐỘNG khớp theo thời lượng thực của video!
      let finalAudioDuration;
      if (baseMediaType === 'video' && videoDuration) {
        finalAudioDuration = Math.min(videoDuration, remaining, 60);
      } else if (Number.isFinite(parsedReqDur) && parsedReqDur > 0) {
        finalAudioDuration = Math.min(parsedReqDur, remaining, 30);
      } else {
        finalAudioDuration = Math.min(15, remaining);
      }

      storyData.audio = resolvedUrl;
      storyData.audioPublicId = selectedMusicDoc?.mediaPublicId || null;
      storyData.audioProvider = selectedMusicDoc?.mediaProvider || null;
      storyData.audioStorageKey = selectedMusicDoc?.mediaStorageKey || null;
      storyData.audioStart = Math.round(parsedStart * 10) / 10;
      storyData.audioDuration = Math.max(3, Math.round(finalAudioDuration * 10) / 10);
      storyData.musicInfo = {
        nameMusic: selectedMusicDoc?.nameMusic || musicName || null,
        author: selectedMusicDoc?.author || musicAuthor || null,
        image: selectedMusicDoc?.image || musicImage || null,
      };
      if (baseMediaType === 'video') {
        storyData.muteOriginalAudio = bodyMuteOriginal !== 'false';
      }
    }

    const newStory = await Story.create(storyData);
    if (verified) await attachAssets(authorId, identity.clientRequestId,
      req.body.assets.flatMap(a => [a.assetId, a.posterAssetId].filter(Boolean)));
    await newStory.populate('author', 'username profilePicture checkMark');
    invalidateStoryCaches();

    res.status(201).json({
      success: true,
      message: 'Đã tạo story thành công',
      story: {
        ...newStory.toObject(),
        hasAudio: Boolean(newStory.audio),
        isVideoWithAudio: mediaType === 'video/audio',
        isImageWithAudio: mediaType === 'image/audio',
        videoDuration: videoDuration || newStory.videoDuration || null
      }
    });
  } catch (error) {
    if (error.uploadStatus) return res.status(error.uploadStatus).json({success:false,message:error.message});
    console.error('Lỗi khi tạo story:', error.name);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi tạo story'
    });
  }
};

// Lấy danh sách story của một người dùng (chỉ trả về _id và author)
// GỢI Ý: Để cập nhật view, FE nên gọi socket.emit('story:view', { storyId, userId }) khi user xem story
export const getStoriesByUser = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) {
      return res.status(400).json({ success: false, message: 'Thiếu userId hoặc username' });
    }

    // Cho phép tìm bằng _id hoặc username
    let user;
    if (/^[0-9a-fA-F]{24}$/.test(userId)) {
      user = await User.findById(userId).lean();
      if (!user) {
        user = await User.findOne({ username: userId }).lean();
      }
    } else {
      user = await User.findOne({ username: userId }).lean();
    }

    const viewerId = req.user?.id?.toString() || req.user?._id?.toString() || null;
    const storyUserCacheKey = `story:user:${String(userId).toLowerCase()}:${viewerId || "anon"}`;
    const cachedStoryUser = getCache(storyUserCacheKey);
    if (cachedStoryUser !== undefined) {
      return sendJsonWithEtag(req, res, cachedStoryUser, 30);
    }
    const sendStoryUser = (payload) => {
      setCache(storyUserCacheKey, payload, 60_000);
      return sendJsonWithEtag(req, res, payload, 30);
    };

    if (!user) {
      const virtualMeta = getVirtualUserByIdentifier(userId);
      if (virtualMeta?.username) {
        user = await User.findOne({ username: virtualMeta.username }).lean();
      }
    }

    if (!user) {
      const virtualResult = await getVirtualStoriesByUser(userId, viewerId);
      if (virtualResult) {
        return sendStoryUser({
          success: true,
          hasStory: virtualResult.hasStory,
          allViewed: virtualResult.allViewed,
          stories: virtualResult.stories,
        });
      }
      return res.status(404).json({ success: false, message: 'Không tìm thấy user' });
    }

    // Tất cả story đều hiển thị vĩnh viễn (chỉ ẩn khi đã archive)
    const storyQuery = {
      author: user._id,
      isArchived: false
    };

    const stories = await Story.find(storyQuery)
      .populate('author', 'username profilePicture checkMark')
      .sort({ createdAt: -1 })
      .lean();
    const mappedRealStories = stories.map((story) => ({
      ...story,
      hasAudio: !!story.audio,
      isVideoWithAudio: story.mediaType === 'video/audio',
      isImageWithAudio: story.mediaType === 'image/audio',
      hasViewed: viewerId
        ? Boolean(
            story.viewers?.some(
              (v) => (v.user || v._id)?.toString() === viewerId
            )
          )
        : false,
    }));

    const isSeededVirtual = Boolean(
      user.email?.endsWith('@virtual.ig.local') || user.isFake || user.isVirtual
    );
    const virtualResult = isSeededVirtual
      ? await getVirtualStoriesByUser(user.username, viewerId)
      : null;
    const mergedStories = [
      ...mappedRealStories,
      ...(Array.isArray(virtualResult?.stories) ? virtualResult.stories : []),
    ];
    const hasStory = mergedStories.length > 0;
    const allViewed =
      mergedStories.length > 0 && viewerId
        ? mergedStories.every((story) => story.hasViewed)
        : false;
    return sendStoryUser({
      success: true,
      hasStory, // trả về true/false
      allViewed,
      stories: mergedStories,
    });
  } catch (error) {
    console.error('Lỗi khi lấy stories theo user:', error);
    res.status(500).json({ success: false, message: 'Lỗi server khi lấy stories theo user' });
  }
};

// Lấy nhóm story theo một storyId cụ thể (hỗ trợ mở trực tiếp /story/:id trên mobile & PC)
export const getStoryByStoryId = async (req, res) => {
  try {
    const { storyId } = req.params;
    if (!storyId) {
      return res.status(400).json({ success: false, message: 'Thiếu storyId' });
    }
    const viewerId = req.user?.id?.toString() || req.user?._id?.toString() || null;

    if (isVirtualStoryId(storyId)) {
      const virtualGroup = await getVirtualStoryGroupByStoryId(storyId, viewerId);
      if (!virtualGroup) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy story' });
      }
      return res.status(200).json({
        success: true,
        ...virtualGroup,
      });
    }

    if (!/^[0-9a-fA-F]{24}$/.test(storyId)) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy story' });
    }

    const targetStory = await Story.findOne({ _id: storyId, isArchived: false })
      .populate('author', 'username profilePicture checkMark')
      .lean();
    if (!targetStory || !targetStory.author?._id) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy story' });
    }

    const authorStories = await Story.find({
      author: targetStory.author._id,
      isArchived: false,
    })
      .populate('author', 'username profilePicture checkMark')
      .sort({ createdAt: -1 })
      .lean();

    const mapped = authorStories.map((story) => ({
      ...story,
      hasAudio: !!story.audio,
      isVideoWithAudio: story.mediaType === 'video/audio',
      isImageWithAudio: story.mediaType === 'image/audio',
      hasViewed: viewerId
        ? Boolean(
            story.viewers?.some(
              (v) => (v.user || v._id)?.toString() === viewerId
            )
          )
        : false,
    }));

    const initialIndex = Math.max(
      0,
      mapped.findIndex((s) => String(s._id) === String(storyId))
    );

    return res.status(200).json({
      success: true,
      storyId: String(storyId),
      initialIndex,
      author: targetStory.author,
      stories: mapped,
    });
  } catch (error) {
    console.error('Lỗi khi lấy story theo storyId:', error);
    return res.status(500).json({ success: false, message: 'Lỗi server khi lấy story' });
  }
};

// Đánh dấu đã xem story (lưu trực tiếp vào DB)
export const markStoryViewed = async (req, res) => {
  try {
    const { storyId } = req.params;
    const userId = req.user?.id || req.user?._id;
    if (!storyId || !userId) {
      return res.status(400).json({ success: false, message: 'Thiếu storyId hoặc userId' });
    }
    if (isVirtualStoryId(storyId)) {
      const viewers = markVirtualStoryViewed(storyId, userId);
      invalidateCacheByPrefix(`story:home:groups:${String(userId)}:`);
      return res.status(200).json({ success: true, storyId, viewers });
    }
    const viewers = await viewStory(storyId, userId);
    if (!viewers) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy story' });
    }
    invalidateCacheByPrefix(`story:home:groups:${String(userId)}:`);
    const io = getSocialIO();
    if (io) {
      io.emit('story:viewed', { storyId, viewers });
    }
    return res.status(200).json({ success: true, storyId, viewers });
  } catch (error) {
    console.error('Lỗi khi đánh dấu đã xem story:', error);
    return res.status(500).json({ success: false, message: 'Lỗi server khi cập nhật đã xem story' });
  }
};

// Tìm không phân biệt dấu: "nhac" khớp "Nhạc"
const VIETNAMESE = ['aàáảãạăằắẳẵặâầấẩẫậ', 'dđ', 'eèéẻẽẹêềếểễệ', 'iìíỉĩị', 'oòóỏõọôồốổỗộơờớởỡợ', 'uùúủũụưừứửữự', 'yỳýỷỹỵ'];
const musicSearchRegex = (query) => {
  const plain = query.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
  const pattern = [...plain].map((char) => {
    const group = VIETNAMESE.find((letters) => letters[0] === char);
    return group ? `[${group}]` : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp(pattern, 'i');
};

// Kho nhạc, phân trang theo offset/limit và tìm theo q
export const getMusicStory = async (req, res) => {
  try {
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
    const q = String(req.query.q || '').trim().slice(0, 80);
    const regex = q && musicSearchRegex(q);
    const filter = regex ? { $or: [{ nameMusic: regex }, { author: regex }] } : {};
    const [musicList, total] = await Promise.all([
      StoryMusic.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
      StoryMusic.countDocuments(filter),
    ]);
    res.status(200).json({
      success: true,
      total,
      hasMore: offset + musicList.length < total,
      music: musicList.map(m => ({
        ...m,
        start: m.start || 0,
        end: m.end || (m.duration || null)
      }))
    });
  } catch (error) {
    console.error('Lỗi getMusicStory:', error);
    res.status(500).json({ success: false, message: 'Lỗi server khi lấy danh sách nhạc' });
  }
};



