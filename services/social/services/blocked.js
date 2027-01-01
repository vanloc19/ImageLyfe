import { ChatPreference } from "@imagelyfe/db";

// Authors this viewer blocked; their posts are left out of the viewer's feeds.
export async function getBlockedAuthorIds(userId) {
  if (!userId) return new Set();
  const rows = await ChatPreference.find({ ownerId: userId, blocked: true })
    .select("targetUserId")
    .lean();
  return new Set(rows.map((row) => String(row.targetUserId)));
}
