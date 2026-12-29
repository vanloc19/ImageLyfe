---
name: realtime-socket
description: Add or change Socket.IO events in ImageLyfe: chat, comments, likes, presence, notifications, call signaling.
---

# Socket events

## Where handlers live
| Events | File |
| --- | --- |
| presence, `joinPostRoom` / `joinReelRoom` | `apps/gateway/middlewares/socket.middleware.js` |
| direct messages, read receipts | `services/chat/services/message.service.js`, `composer.service.js` |
| direct / group calls | `services/chat/services/{call,groupCall}.service.js` |
| group auth and rooms | `services/chat/services/groupAuth.js` |
| comments, likes, story views | `services/social/sockets/social.socket.js` |
| client | `apps/web/src/libs/SocketClient.ts` |

## Rooms
`<userId>` (DMs), `group:user:<id>` (server-managed, clients cannot join it), `post_<id>`, `reel_<id>`.

## Rules
- Identity comes from the verified token, never from the payload. See `authenticateGroupSocket` for verification; anonymous sockets are still allowed to connect, so each new event must reject them.
- Validate IDs (`validId`), check membership or ownership, catch errors inside the handler.
- Add the emitter and matching `on`/`off` pair to `socketService`; remove listeners in effect cleanup.
- Changing a payload changes both sides in the same commit.
- Attachments over the socket are limited by `COMPOSER_TRANSPORT_LIMIT`.
