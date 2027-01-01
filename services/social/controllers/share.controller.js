import mongoose from 'mongoose';
import { Post, Share, Story, User } from '@imagelyfe/db';
import { VIRTUAL_HOME_FEED, invalidateStoryCaches } from '@imagelyfe/common';
import { SHARE_AUDIENCES } from '../services/shares.js';

async function postExists(postId) {
  if (mongoose.isValidObjectId(postId)) return Boolean(await Post.exists({ _id: postId }));
  return VIRTUAL_HOME_FEED.some((post) => post._id === postId);
}

export const sharePost = async (req, res) => {
  try {
    const postId = String(req.params.postId || '');
    const caption = String(req.body?.caption || '').trim().slice(0, 500);
    const audience = req.body?.audience ?? 'public';
    if (!SHARE_AUDIENCES.includes(audience)) {
      return res.status(400).json({ success: false, message: 'Đối tượng không hợp lệ' });
    }
    if (!(await postExists(postId))) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy bài viết' });
    }
    await Share.findOneAndUpdate(
      { author: req.user.id, postId },
      { caption, audience },
      { upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ success: true });
  } catch (error) {
    console.error('Lỗi khi chia sẻ bài viết:', error.name);
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ' });
  }
};

export const unsharePost = async (req, res) => {
  try {
    await Share.deleteOne({ author: req.user.id, postId: String(req.params.postId || '') });
    return res.json({ success: true });
  } catch (error) {
    console.error('Lỗi khi gỡ chia sẻ:', error.name);
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ' });
  }
};

// The story points at the post's media without owning it; deleting the post removes these stories.
export const shareToStory = async (req, res) => {
  try {
    const postId = String(req.params.postId || '');
    const post = mongoose.isValidObjectId(postId)
      ? await Post.findById(postId).select('author type fileUrl posterUrl media').lean()
      : VIRTUAL_HOME_FEED.find((item) => item._id === postId);
    if (!post) return res.status(404).json({ success: false, message: 'Không tìm thấy bài viết' });

    const authorId = String(post.author?._id ?? post.author ?? '');
    if (authorId !== String(req.user.id) && mongoose.isValidObjectId(authorId)) {
      const author = await User.findById(authorId).select('isPrivate').lean();
      if (author?.isPrivate) {
        return res.status(403).json({ success: false, message: 'Bài viết của tài khoản riêng tư' });
      }
    }

    const first = post.media?.[0];
    const media = first?.url || post.fileUrl;
    if (!media) return res.status(400).json({ success: false, message: 'Bài viết không có ảnh hoặc video' });

    const identity = { author: req.user.id, sharedPostId: postId };
    if (!(await Story.exists({ ...identity, expiresAt: { $gt: new Date() } }))) {
      await Story.create({
        ...identity,
        media,
        mediaPublicId: `share:${req.user.id}:${postId}:${Date.now()}`,
        mediaType: (first?.type || post.type) === 'video' ? 'video' : 'image',
        posterUrl: first?.posterUrl || post.posterUrl || null,
      });
      invalidateStoryCaches();
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('Lỗi khi chia sẻ lên tin:', error.name);
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ' });
  }
};
