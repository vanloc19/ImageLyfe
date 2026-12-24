import crypto from 'crypto';
import { User } from '@imagelyfe/db';

const DEFAULT_PROFILE_PICTURE =
  'https://thumbs.dreamstime.com/b/default-avatar-profile-icon-vector-social-media-user-portrait-176256935.jpg';

// Presence updates originate from the gateway socket layer and auth routes.
export async function syncOnlineState(userId, { isOnline, now = new Date() } = {}) {
  if (isOnline) {
    return User.findByIdAndUpdate(
      userId,
      { isOnline: true, lastActive: now, lastOnline: now },
      { new: true }
    )
      .select('showActivityStatus')
      .lean();
  }
  await User.findByIdAndUpdate(userId, { isOnline: false, lastActive: now, lastOnline: now });
  return null;
}

// Keeps .save() on the loaded document so the User pre-save hook (password hashing) still runs.
export async function touchLastActive(user) {
  user.lastActive = new Date();
  await user.save();
  return user;
}

export async function setUserLastActive(userId, lastActive = new Date()) {
  await User.findByIdAndUpdate(userId, { lastActive });
}

export async function createLocalUser({ username, fullName, email, phoneNumber, password }) {
  const newUser = new User({
    username,
    fullName,
    email,
    phoneNumber,
    password,
    authType: 'local',
  });
  await newUser.save();
  return newUser;
}

export async function findOrCreateGoogleUser({ googleId, email, name, picture }) {
  let user = await User.findOne({ $or: [{ googleId }, { email }] });

  if (!user) {
    const usernameBase = email.split('@')[0].replace(/[^a-zA-Z0-9._]/g, '') || 'user';
    let username = usernameBase;
    let counter = 1;

    let existingUsername = await User.findOne({ username });
    while (existingUsername) {
      username = `${usernameBase}${counter}`;
      counter++;
      existingUsername = await User.findOne({ username });
    }

    const password =
      crypto.randomBytes(12).toString('hex') + crypto.randomBytes(8).toString('hex');

    user = new User({
      googleId,
      username,
      fullName: name || username,
      email,
      password,
      profilePicture: picture || undefined,
      authType: 'google',
      lastActive: new Date(),
    });

    await user.save();
  } else {
    let changed = false;
    if (!user.googleId) {
      user.googleId = googleId;
      user.authType = 'google';
      changed = true;
    }
    if (
      picture &&
      (!user.profilePicture || user.profilePicture === DEFAULT_PROFILE_PICTURE)
    ) {
      user.profilePicture = picture;
      changed = true;
    }
    user.lastActive = new Date();
    if (changed) {
      await user.save();
    } else {
      await User.findByIdAndUpdate(user._id, { lastActive: user.lastActive });
    }
  }

  return user;
}

export async function setUserPasswordResetCode(userId, codeHash, expiresAt) {
  await User.findByIdAndUpdate(userId, {
    $set: {
      passwordResetCodeHash: codeHash,
      passwordResetExpiresAt: expiresAt,
    },
  });
}

// Keeps .save() on the loaded document so the User pre-save hook hashes the new password.
export async function resetUserPassword(user, newPassword) {
  user.password = newPassword;
  user.passwordResetCodeHash = null;
  user.passwordResetExpiresAt = null;
  await user.save();
  return user;
}

export async function attachPostToUser(userId, postId) {
  await User.findByIdAndUpdate(userId, {
    $addToSet: { posts: postId },
  });
}

export async function detachPostFromUser(userId, postId) {
  await User.findByIdAndUpdate(userId, { $pull: { posts: postId } });
}

export async function setUserLastOnline(userId, lastActive) {
  await User.findByIdAndUpdate(userId, { lastOnline: lastActive });
}

export async function toggleUserSavedPost(userId, rawPostId) {
  const user = await User.findById(userId).select('savedPosts');
  if (!user) return null;

  const current = Array.isArray(user.savedPosts)
    ? user.savedPosts.map((id) => String(id))
    : [];
  const exists = current.includes(rawPostId);

  const nextSaved = exists
    ? current.filter((id) => id !== rawPostId)
    : [rawPostId, ...current];

  user.savedPosts = nextSaved;
  await user.save();

  return {
    saved: !exists,
    postId: rawPostId,
    savedPostIds: nextSaved,
  };
}
