---
name: trace-messaging
description: Use when investigating message lists, unread state, conversation caching, send/receive events, or messenger preview behavior.
---

# Trace messaging

Messaging has separate transport and state paths. Locate the failing boundary before editing.

## Ownership chain
1. `/messages` route -> `MessengerClientWrapper` -> `components/Messenger/index.tsx`. Home floating UI uses `components/MessengerPreview/MessengerModal.tsx` -> the same component with `isModal`/`preview` flags.
2. `Messenger/SiderBar.tsx` displays recent/available users and selection. `MainChat.tsx` and `MessageInput.tsx` own conversation presentation/composition.
3. Redux `store/messengerSlice.ts` owns selected user, per-user conversation cache, messages, pagination and loading flags. Zustand `store/recentChatsStore.ts` owns recent-chat ordering and `hasLoaded`. Updating one does not automatically update the other.
4. HTTP client `src/server/messenger.tsx` builds `/api/messenger/*` requests; `src/server/socket.tsx` owns realtime transport. Follow exact callers from graph rather than assuming every send uses the same path.
5. API `routes/messenger.routes.js` maps HTTP to `controllers/messenger.controller.js`, including send, pagination, recent chats, unread counts, mark-as-read and delete.
6. `middlewares/socket.middleware.js` registers `handleMessages` from `server/message.service.js`. Its `sendMessage` event persists through the Message model and emits updates. Both HTTP and socket paths must retain authentication/ownership checks.

## Focused queries
Client graph: `SiderBar getRecentChats useRecentChatsStore`, then `MessengerComponent addMessage fetchMessages` if needed.
Backend graph: `getRecentChats sendMessage handleMessages`. Always set projectPath to the corresponding submodule.

Use exact event/path searches to confirm wire names. Inspect `MessageData`, `RecentChat` and user ID normalization: server/socket IDs can arrive as strings or populated objects. Trace optimistic temporary IDs versus persisted IDs before diagnosing duplicate messages. Verify selected conversation when delayed pagination responses resolve.

## Verification matched to change
- Layout only: use verify-loading-layout; do not touch auth, stores, timers or database.
- Cache/selection: test A -> B while A's request is pending; loaded conversations and unread counts must not leak across users.
- Delivery/read status: requires authorized test accounts and actual HTTP/socket integration. Synthetic browser tests prove UI state only; do not claim delivery from a mocked response.
- Preview: check open/close/reopen and full-page navigation; the same state may survive component remounts.

Keep fixtures synthetic. Do not send real messages, mark private chats read, delete history, create accounts, or run helper/admin scripts merely to inspect behavior. Record any unverified live transport behavior explicitly.
