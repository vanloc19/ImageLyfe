---
name: navigate-project
description: Use when locating feature ownership, tracing client/server dependencies, or estimating change impact in this project.
---

# Navigate the project

Read root AGENTS.md's feature map first. Use the existing per-submodule graph, not a repo-wide grep or a new index.

## Recipe
1. Choose client `front-end` or API `bach-end`. The root has no package.json and no default CodeGraph project.
2. Check `codegraph status <submodule>`; if stale, `codegraph sync <submodule>`. Both indexes already exist. Never init repeatedly.
3. Call `codegraph_explore` with absolute `projectPath`, 3–5 relevant symbol names, and `maxFiles: 4`. Source in its result is Read-equivalent. Follow only missing edges, not every imported component.
4. For cross-layer work, find the literal HTTP path or socket event at the client boundary, then query the backend graph for its handler. Compare request, response, and state update explicitly; graphs do not join the repositories.
5. Check targeted working-tree diffs before editing. Both submodules can already be dirty; a root diff only shows submodule status, not their source changes.

## Starting queries
| Concern | Client query | Backend query |
| --- | --- | --- |
| Session | `ProtectedRoute checkAuth UserProvider` | `verifyToken login` |
| Message list | `SiderBar getRecentChats useRecentChatsStore` | `getRecentChats getUserMessages` |
| Message delivery | `MessengerComponent sendMessage addMessage` | `sendMessage handleMessages` |
| Feed | `Home PostProvider getPostHome` | `getPostHome` |
| Stories | `StoryProvider getStoryById StoryModal` | `viewStory archiveExpiredStories` |

Use Read/exact rg for SCSS, route strings, package scripts and logs; graph search is not a CSS layout engine. `src/server` is client HTTP code, while `bach-end/server` contains realtime services. `SiderBar` exists for navigation and messaging: include its directory in queries.

## Validation
A useful result names the owner, the entry point, and the next data boundary with file:line evidence. Check the cited source before adopting worker conclusions. In particular recent chats use Zustand even though conversation state uses Redux.

Known index limitation: backend initialization may list ENOENT for tracked-but-deleted legacy helpers; compare errors.log with git status, do not resurrect deleted files. Keep `.codegraph/` excluded separately in both submodules.
