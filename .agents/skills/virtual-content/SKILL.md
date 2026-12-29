---
name: virtual-content
description: Handle virtual (seeded demo) users, posts, reels, stories and comments. Use whenever code reads or writes by post, story, comment or user ID.
---

# Virtual content

Much of the feed is generated in code (`packages/common/helper/`), not stored in MongoDB.

| Kind | ID shape | Check |
| --- | --- | --- |
| post / reel | `f1d0` + 20 hex, legacy `vpost_*` | `isVirtualPostId` |
| story | `f1d1...`, legacy `vstory_*` | `isVirtualStoryId` |
| comment | `vcmt_*` | `isVirtualCommentId` |
| user | `vuser_*` | `isVirtualUserId` |

- A virtual post ID looks like an ObjectId but `Post.findById` returns nothing. Branch before querying: `getVirtualPostById`.
- Likes on virtual items are stored in `VirtualInteraction` (owned by social).
- `vcmt_*` and `vuser_*` are not ObjectIds; do not pass them to ObjectId fields.
- ID hashing is duplicated in `apps/web/src/utils/virtualPostIds.ts`; change both or redirects break (`tests/common/virtualPostIds.test.js`).
- `realVirtualVideos.js` and `realisticEngagement.js` are thousands of lines of data. Search them, never read them whole.
- Maintenance scripts are dry run unless `--apply`.
