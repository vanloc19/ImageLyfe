import mongoose from 'mongoose';
import { User } from '@imagelyfe/db';
import { VIRTUAL_USERS, getVirtualUserByIdentifier, VIRTUAL_STORY_CREATORS } from '@imagelyfe/common';

// Pre-computed bcrypt hash placeholder for virtual accounts (not used for login)
const VIRTUAL_PASSWORD_HASH = '$2b$10$VirtualMessengerSeededAccountOnlyPlaceholderHash';

export function collectVirtualCreators() {
  const byUsername = new Map();
  const ordered = [...VIRTUAL_USERS, ...VIRTUAL_STORY_CREATORS];
  for (const creator of ordered) {
    if (!creator?.username || byUsername.has(creator.username)) continue;
    byUsername.set(creator.username, creator);
  }
  return [...byUsername.values()];
}

// User-owned half of the old virtual messenger seed. services/chat calls this first, then seeds Note.
export async function seedVirtualUsers() {
  if (
    mongoose.connection.readyState !== 1 ||
    process.env.NODE_ENV === 'test' ||
    typeof User.bulkWrite !== 'function'
  ) {
    return;
  }

  const creators = collectVirtualCreators();
  if (creators.length === 0) return;

  const usernames = creators.map((c) => c.username);
  const existingUsers = await User.find({ username: { $in: usernames } })
    .select('_id username profilePicture fullName checkMark')
    .lean();
  const existingMap = new Map(existingUsers.map((u) => [u.username, u]));

  const now = Date.now();
  const userOps = [];
  for (let idx = 0; idx < creators.length; idx++) {
    const c = creators[idx];
    const existing = existingMap.get(c.username);
    const activeAgoMs = ((idx * 11 + 3) % 180) * 60 * 1000;
    const recentTs = new Date(now - activeAgoMs);

    if (!existing) {
      const emailSlug = c.username.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
      userOps.push({
        updateOne: {
          filter: { username: c.username },
          update: {
            $setOnInsert: {
              username: c.username,
              fullName: c.fullName || c.username,
              email: `${emailSlug}@virtual.ig.local`,
              password: VIRTUAL_PASSWORD_HASH,
              profilePicture: c.profilePicture || '',
              bio: c.bio || '',
              checkMark: Boolean(c.checkMark),
              gender: c.gender === 'women' ? 'female' : 'male',
              lastActive: recentTs,
              lastOnline: recentTs,
            },
          },
          upsert: true,
        },
      });
    } else if (
      (c.profilePicture && existing.profilePicture !== c.profilePicture) ||
      Boolean(c.checkMark) !== Boolean(existing.checkMark)
    ) {
      userOps.push({
        updateOne: {
          filter: { _id: existing._id },
          update: {
            $set: {
              ...(c.profilePicture ? { profilePicture: c.profilePicture } : {}),
              checkMark: Boolean(c.checkMark),
            },
          },
        },
      });
    }
  }

  if (userOps.length > 0) {
    await User.bulkWrite(userOps, { ordered: false }).catch(() => {});
  }
}

export async function ensureVirtualUserDoc(identifier) {
  if (!identifier || mongoose.connection.readyState !== 1) return null;
  const vUser = getVirtualUserByIdentifier(identifier);
  if (!vUser?.username) return null;

  const existing = await User.findOne({ username: vUser.username });
  if (existing) return existing;

  const safeEmailLocal = vUser.username.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  try {
    return await User.create({
      username: vUser.username,
      fullName: vUser.fullName || vUser.username,
      email: `${safeEmailLocal}@virtual.ig.local`,
      password: VIRTUAL_PASSWORD_HASH,
      profilePicture: vUser.profilePicture || '',
      bio: vUser.bio || '',
      checkMark: Boolean(vUser.checkMark),
      gender: vUser.gender === 'women' ? 'female' : 'male',
      isOnline: false,
      isPrivate: false,
      authType: 'local',
    });
  } catch {
    return await User.findOne({ username: vUser.username });
  }
}

// Resolves a direct-message receiver id, creating/syncing the shadow virtual User when needed.
export async function resolveVirtualMessageReceiverId(rawReceiverId) {
  if (!rawReceiverId) return null;
  const raw = String(rawReceiverId).trim();
  if (/^[0-9a-fA-F]{24}$/.test(raw)) return raw;

  const vUser = getVirtualUserByIdentifier(raw);
  if (!vUser) return null;

  const existing = await User.findOne({ username: vUser.username }).select('_id profilePicture').lean();
  if (existing) {
    // Keep shadow virtual user's avatar synced with latest pretty Vietnamese avatar
    if (vUser.profilePicture && existing.profilePicture !== vUser.profilePicture) {
      await User.updateOne({ _id: existing._id }, { $set: { profilePicture: vUser.profilePicture } }).catch(() => {});
    }
    return existing._id;
  }

  try {
    const created = await User.create({
      username: vUser.username,
      fullName: vUser.fullName || vUser.username,
      email: `${vUser.username.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}@virtual.ig.local`,
      password: `Virtual_${vUser._id}_Pass2026!`,
      profilePicture: vUser.profilePicture,
      bio: vUser.bio || '',
      checkMark: Boolean(vUser.checkMark),
      gender: vUser.gender === 'women' ? 'female' : 'male',
    });
    return created._id;
  } catch {
    const fallback = await User.findOne({ username: vUser.username }).select('_id').lean();
    return fallback?._id || null;
  }
}
