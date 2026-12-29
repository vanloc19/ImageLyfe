---
name: trace-messaging
description: Use when investigating message lists, unread state, conversation caching, send/receive events, or the mini messenger.
---

# Trace messaging

Find the failing boundary (UI, store, HTTP, socket, database) before editing.

## Client (`apps/web/src`)
- Full page: `app/(main)/messages/page.tsx` -> `components/messenger/MessengerClientWrapper.tsx` -> `MessengerWorkspace.tsx`.
- Mini: `MessengerPreview.tsx` / `MessengerModal.tsx` -> the same `MessengerWorkspace` with `preview` / `isModal`.
- List: `ConversationList.tsx`. Direct chat: `MainChat.tsx`, `MessageInput.tsx`. Group: `GroupConversation.tsx`.
- `InboxSync.tsx` owns app-wide inbox loading and socket subscriptions; views do not fetch the inbox themselves.

## State (update the right one)
| Store | Holds |
| --- | --- |
| `store/inbox.ts` (Zustand) | inbox paging, `ready`, empty recipients |
| `store/recentChatsStore.ts` (Zustand) | direct chat rows and order |
| `store/groups.ts` (Zustand) | groups and group messages |
| `store/presenceStore.ts` (Zustand) | online status |
| `store/messengerSlice.ts` (Redux) | selected user, per-user message cache, paging |

## Network and server (`services/chat`)
- HTTP: `apps/web/src/services/{MessengerService,GroupService,NoteService}.ts` -> `routes/{messenger,group,note}.routes.js` -> `controllers/` (`inbox.controller.js` serves `GET /api/messenger/inbox`).
- Socket: `libs/SocketClient.ts` -> `services/message.service.js` (`sendMessage`, `markMessageRead`), `services/composer.service.js` (`composer:send`, with ack).
- Sending uses both socket and HTTP paths. Follow the exact caller. New checks must cover both; see the security gaps in root `AGENTS.md`.

## Checks
- IDs may arrive as strings or populated objects; compare normalized values.
- Duplicates: trace `tempId` against the persisted `_id`.
- Switch A -> B while A's request is pending: messages and unread counts must not leak.
- Preview: open, close, reopen, then go to the full page.
- Existing tests: `tests/chat/`.
- Mocked browser tests prove UI state only, not delivery. Live delivery needs authorized test accounts.
- Do not message real users, mark private chats read, delete history or run admin scripts just to look.
