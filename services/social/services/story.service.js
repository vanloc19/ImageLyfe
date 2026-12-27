import mongoose from 'mongoose';
import { Story } from '@imagelyfe/db';

// Cập nhật view cho story nguyên tử, tránh VersionError khi HTTP và Socket gọi song song
export const viewStory = async (storyId, userId) => {
  if (!storyId || !userId) return null;
  if (!mongoose.isValidObjectId(storyId) || !mongoose.isValidObjectId(userId)) {
    return null;
  }

  const storyObjectId = new mongoose.Types.ObjectId(storyId);
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const now = new Date();

  // Single atomic aggregation-pipeline update removes stale entry for userId
  // and appends the latest timestamp without relying on Mongoose __v save().
  const updated = await Story.findOneAndUpdate(
    { _id: storyObjectId },
    [
      {
        $set: {
          viewers: {
            $concatArrays: [
              {
                $filter: {
                  input: { $ifNull: ['$viewers', []] },
                  as: 'v',
                  cond: {
                    $and: [
                      { $ne: [{ $ifNull: ['$$v.user', null] }, null] },
                      { $ne: ['$$v.user', userObjectId] },
                    ],
                  },
                },
              },
              [{ _id: userObjectId, user: userObjectId, viewedAt: now }],
            ],
          },
        },
      },
    ],
    { new: true }
  )
    .populate('viewers.user', 'username fullName profilePicture')
    .lean();

  if (!updated) return null;

  // Deduplicate populated viewers defensively (handles legacy duplicate rows)
  const viewerMap = new Map();
  for (const v of updated.viewers || []) {
    const populated = v?.user;
    const id = populated?._id?.toString?.();
    if (!id) continue;
    const existing = viewerMap.get(id);
    if (!existing || new Date(existing.viewedAt) < new Date(v.viewedAt)) {
      viewerMap.set(id, {
        _id: populated._id,
        user: populated._id,
        username: populated.username,
        fullName: populated.fullName,
        profilePicture: populated.profilePicture,
        viewedAt: v.viewedAt,
      });
    }
  }
  // Loại bỏ tác giả khỏi viewers
  const authorId = (updated.author?._id || updated.user?._id || updated.author || updated.user || '').toString();
  return Array.from(viewerMap.values()).filter((v) => v._id.toString() !== authorId);
};
