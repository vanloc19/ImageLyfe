import mongoose from 'mongoose';
import fs from 'fs';
import { Highlight, Post, User } from '@imagelyfe/db';

async function ownedItems(owner, raw) {
  const items = parseJsonItems(raw);
  if (!items.length) return [];
  const urls = items.map(item => item.media);
  const posts = await Post.find({author: owner, $or: [{fileUrl: {$in: urls}}, {'media.url': {$in: urls}}]})
    .select('fileUrl type provider storageKey posterUrl posterStorageKey media').lean();
  const sources = new Map();
  for (const post of posts) {
    sources.set(post.fileUrl, post);
    for (const item of post.media || []) sources.set(item.url, item);
  }
  return items.map(item => {
    const source = sources.get(item.media);
    if (!source) throw Object.assign(new Error('Bạn chỉ có thể chọn nội dung đã đăng của mình.'), { uploadStatus: 403 });
    const { type, provider, storageKey, posterUrl, posterStorageKey } = source;
    return {...item, mediaType: type, provider, storageKey, posterUrl, posterStorageKey};
  });
}
import { getVirtualUserByIdentifier, getVirtualHighlightsForUser } from '@imagelyfe/common';
import { resolveAssets, attachAssets, deleteUploaded, uploadImage, uploadVideo } from '@imagelyfe/media';

async function releaseItems(items) {
  const keys = new Set(items.flatMap(item => [item.storageKey, item.posterStorageKey]).filter(Boolean));
  for (const key of keys) {
    // Only registered direct uploads are eligible; another post or album may still own them.
    await deleteUploaded(key).catch(() => console.warn('Chưa dọn được tệp tin nổi bật.'));
  }
}

async function removeAlbum(id, owner, version, res) {
  const deleted = await Highlight.findOneAndDelete({_id:id, owner, __v:version});
  if (!deleted) return res.status(409).json({success:false, message:'Tin nổi bật đã thay đổi.'});
  await releaseItems(deleted.items);
  return res.status(200).json({success:true, deleted:true, id});
}

function sanitizeTitle(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 40);
}

function parseJsonItems(rawItems) {
  if (!rawItems) return [];
  let parsed = rawItems;
  if (typeof rawItems === 'string') {
    try {
      parsed = JSON.parse(rawItems);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const valid = [];
  for (const entry of parsed) {
    if (!entry || typeof entry.media !== 'string' || !entry.media.trim()) continue;
    valid.push({
      media: entry.media.trim(),
      mediaType: entry.mediaType === 'video' ? 'video' : 'image',
      posterUrl: typeof entry.posterUrl === 'string' ? entry.posterUrl.trim() : '',
      caption: typeof entry.caption === 'string' ? entry.caption.trim().slice(0, 200) : '',
      createdAt: entry.createdAt ? new Date(entry.createdAt) : new Date(),
    });
  }
  return valid;
}

async function highlightFiles(req, owner) {
  if (!req.body?.assets) return uploadFilesToItems(req.files);
  if (!req.body.assets.length) return [];
  const assets = await resolveAssets(owner, 'highlight', req.body);
  return assets.map(({secure_url, type, provider, storageKey, posterUrl, posterStorageKey}) => ({
    media:secure_url, mediaType:type, provider, storageKey, posterUrl, posterStorageKey, createdAt:new Date()
  }));
}
async function uploadFilesToItems(files) {
  if (!Array.isArray(files) || files.length === 0) return [];
  const uploaded = [];
  for (const file of files) {
    try {
      if (file.mimetype?.startsWith('video/')) {
        const res = await uploadVideo(file.path, 'highlights/videos');
        uploaded.push({
          media: res.secure_url,
          mediaType: 'video',
          provider: res.provider,
          storageKey: res.storageKey,
          posterUrl: res.posterUrl || '',
          caption: '',
          createdAt: new Date(),
        });
      } else {
        const res = await uploadImage(file.path, 'highlights/images');
        uploaded.push({
          media: res.secure_url,
          mediaType: 'image',
          provider: res.provider,
          storageKey: res.storageKey,
          caption: '',
          createdAt: new Date(),
        });
      }
    } finally {
      if (file.path) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
    }
  }
  return uploaded;
}

function deriveCover(explicitCover, items) {
  if (typeof explicitCover === 'string' && explicitCover.trim()) {
    return explicitCover.trim();
  }
  const firstImage = items.find((i) => i.mediaType === 'image');
  if (firstImage) return firstImage.media;
  const firstVideo = items.find((i) => i.mediaType === 'video');
  if (firstVideo?.posterUrl) return firstVideo.posterUrl;
  if (firstVideo && firstVideo.media.includes('/video/upload/') && firstVideo.media.endsWith('.mp4')) {
    return firstVideo.media
      .replace('/video/upload/', '/video/upload/so_1.0,w_480,c_limit/')
      .replace(/\.mp4$/i, '.jpg');
  }
  return items[0]?.media || '';
}

export const getUserHighlights = async (req, res) => {
  try {
    const { identifier } = req.params;
    if (!identifier) {
      return res.status(400).json({ success: false, message: 'Thiếu định danh người dùng' });
    }

    let dbUser = null;
    if (mongoose.Types.ObjectId.isValid(identifier)) {
      dbUser = await User.findById(identifier)
        .select('_id username email profilePicture isFake isVirtual')
        .lean();
    }
    if (!dbUser) {
      dbUser = await User.findOne({ username: identifier })
        .select('_id username email profilePicture isFake isVirtual')
        .lean();
    }

    const virtualUser = getVirtualUserByIdentifier(dbUser?.username || identifier);
    if (!dbUser && virtualUser?.username) {
      dbUser = await User.findOne({ username: virtualUser.username })
        .select('_id username email profilePicture isFake isVirtual')
        .lean();
    }
    const isSeededVirtual = Boolean(
      dbUser?.email?.endsWith('@virtual.ig.local') ||
        dbUser?.isFake ||
        dbUser?.isVirtual ||
        (!dbUser && virtualUser)
    );

    const realHighlights = dbUser
      ? await Highlight.find({ owner: dbUser._id }).sort({ createdAt: -1 }).lean()
      : [];

    const virtualHighlights = isSeededVirtual && virtualUser
      ? getVirtualHighlightsForUser(virtualUser)
      : [];

    return res.status(200).json({
      success: true,
      highlights: [...realHighlights, ...virtualHighlights],
    });
  } catch (error) {
    console.error('Lỗi khi tải tin nổi bật:', error);
    return res.status(500).json({ success: false, message: 'Không thể tải tin nổi bật' });
  }
};

export const createHighlight = async (req, res) => {
  try {
    const ownerId = req.user._id || req.user.id;
    const title = sanitizeTitle(req.body?.title) || 'Tin nổi bật';

    const jsonItems = await ownedItems(ownerId, req.body?.items);
    const clientRequestId = req.body?.assets ? req.body.clientRequestId : undefined;
    if (req.body?.assets) {
      if (typeof clientRequestId !== 'string' || !/^[\w:-]{8,128}$/.test(clientRequestId)) return res.status(400).json({message:'Mã tạo tin không hợp lệ.'});
      const highlight = await Highlight.findOne({owner:ownerId,clientRequestId});
      if (highlight) return res.json({success:true,highlight});
    }
    const uploadedItems = await highlightFiles(req, ownerId);
    const items = [...jsonItems, ...uploadedItems];

    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn ít nhất một ảnh, video hoặc tin đã đăng.',
      });
    }

    const coverUrl = deriveCover(req.body?.coverUrl, items);

    const created = await Highlight.create({owner: ownerId, clientRequestId, title, coverUrl, items});
    if (uploadedItems.length && clientRequestId) await attachAssets(ownerId,clientRequestId,req.body.assets.flatMap(a=>[a.assetId,a.posterAssetId].filter(Boolean)));

    return res.status(201).json({
      success: true,
      highlight: created,
    });
  } catch (error) {
    if (error.uploadStatus) return res.status(error.uploadStatus).json({success:false,message:error.message});
    console.error('Lỗi khi tạo tin nổi bật:', error.name);
    return res.status(500).json({ success: false, message: 'Không thể tạo tin nổi bật' });
  }
};

export const updateHighlight = async (req, res) => {
  try {
    const ownerId = String(req.user._id || req.user.id);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'ID tin nổi bật không hợp lệ' });
    }

    const highlight = await Highlight.findById(id);
    if (!highlight) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tin nổi bật' });
    }
    if (String(highlight.owner) !== ownerId) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền sửa tin nổi bật này' });
    }

    const nextTitle = sanitizeTitle(req.body?.title);
    if (nextTitle) highlight.title = nextTitle;

    const removeIds = Array.isArray(req.body?.removeItemIds)
      ? new Set(req.body.removeItemIds.map(String))
      : null;
    const removed = highlight.items.filter(item => removeIds?.has(String(item._id)));
    if (removeIds && removeIds.size > 0) {
      highlight.items = highlight.items.filter((item) => !removeIds.has(String(item._id)));
    }

    const addedJsonItems = await ownedItems(ownerId, req.body?.addItems);
    const addedUploadedItems = await highlightFiles(req, ownerId);
    if (addedJsonItems.length > 0 || addedUploadedItems.length > 0) {
      highlight.items.push(...addedJsonItems, ...addedUploadedItems);
    }

    if (highlight.items.length === 0) {
      return await removeAlbum(id, ownerId, highlight.__v, res);
    }

    const cover = typeof req.body?.coverUrl === 'string' && req.body.coverUrl.trim() || highlight.coverUrl;
    highlight.coverUrl = deriveCover(highlight.items.some(item => item.media === cover || item.posterUrl === cover) ? cover : '', highlight.items);

    if (req.body?.assets) {
      const request = req.body.clientRequestId;
      if (typeof request !== 'string' || !/^[\w:-]{8,128}$/.test(request)) return res.status(400).json({message:'Mã cập nhật không hợp lệ.'});
      const updated = await Highlight.findOneAndUpdate(
        {_id:id, owner:ownerId, appliedUploads: {$ne: request}, __v:highlight.__v},
        {$set:{title:highlight.title, items:highlight.items, coverUrl:highlight.coverUrl}, $addToSet:{appliedUploads:request}, $inc:{__v:1}},
        {new:true,runValidators:true}
      );
      const saved = updated || await Highlight.findOne({_id:id,owner:ownerId,appliedUploads:request});
      if (!saved) return res.status(409).json({message:'Tin nổi bật đã thay đổi.'});
      if (updated) await releaseItems(removed);
      await attachAssets(ownerId,request,req.body.assets.flatMap(a=>[a.assetId,a.posterAssetId].filter(Boolean)));
      return res.json({success:true,highlight:saved});
    }
    await highlight.save();
    await releaseItems(removed);
    return res.status(200).json({ success: true, highlight });
  } catch (error) {
    if (error.uploadStatus) return res.status(error.uploadStatus).json({success:false,message:error.message});
    console.error('Lỗi khi cập nhật tin nổi bật:', error.name);
    return res.status(500).json({ success: false, message: 'Không thể cập nhật tin nổi bật' });
  }
};

export const deleteHighlight = async (req, res) => {
  try {
    const ownerId = String(req.user._id || req.user.id);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'ID tin nổi bật không hợp lệ' });
    }

    const highlight = await Highlight.findById(id);
    if (!highlight) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tin nổi bật' });
    }
    if (String(highlight.owner) !== ownerId) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xóa tin nổi bật này' });
    }

    return await removeAlbum(id, ownerId, highlight.__v, res);
  } catch (error) {
    console.error('Lỗi khi xóa tin nổi bật:', error);
    return res.status(500).json({ success: false, message: 'Không thể xóa tin nổi bật' });
  }
};
