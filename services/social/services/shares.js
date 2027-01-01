import { Share, User } from '@imagelyfe/db';

const SHARE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

export const SHARE_AUDIENCES = ['public', 'friends', 'only_me'];

// "friends" means both sides follow each other. Rows without an audience are public.
export function canSeeShare(row, viewerId, followerIds) {
  const authorId = String(row.author?._id ?? row.author);
  if (authorId === String(viewerId)) return true;
  if (row.audience === 'only_me') return false;
  if (row.audience === 'friends') return followerIds.has(authorId);
  return true;
}

// Recent shares from the viewer and people they follow, newest per post.
export async function getFeedShares(userId, blockedIds) {
  if (!userId) return new Map();
  const viewer = await User.findById(userId).select('following followers').lean();
  const followerIds = new Set((viewer?.followers || []).map(String));
  const authors = [userId, ...(viewer?.following || []).map(String)].filter((id) => !blockedIds.has(id));
  const rows = await Share.find({
    author: { $in: authors },
    updatedAt: { $gt: new Date(Date.now() - SHARE_WINDOW_MS) },
  })
    .sort({ updatedAt: -1 })
    .limit(20)
    .populate('author', 'username fullName profilePicture')
    .lean();
  const byPost = new Map();
  for (const row of rows) {
    if (!row.author || byPost.has(row.postId) || !canSeeShare(row, userId, followerIds)) continue;
    byPost.set(row.postId, {
      _id: row.author._id,
      username: row.author.username,
      fullName: row.author.fullName,
      profilePicture: row.author.profilePicture,
      caption: row.caption,
      createdAt: row.updatedAt,
    });
  }
  return byPost;
}

// Moves shared posts to the top (share order) so each post still appears once.
export function liftSharedPosts(items, shares) {
  if (!shares.size) return items;
  const found = new Map();
  const rest = [];
  for (const item of items) {
    const id = String(item.post._id);
    if (shares.has(id)) found.set(id, item);
    else rest.push(item);
  }
  return [...[...shares.keys()].filter((id) => found.has(id)).map((id) => found.get(id)), ...rest];
}
