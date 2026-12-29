---
name: verify-loading-layout
description: Use when fixing skeleton size, loading flicker, layout jumps, or responsive geometry in the web app.
---

# Verify loading layout

Compare the loading and loaded DOM in the same viewport. Matching avatar sizes alone proves nothing.

## Owners (`apps/web/src`)
- Conversation list: `components/messenger/ConversationList.tsx`; its skeleton: `SiderBarSkeleton` in `components/skeleton/SidebarSkeleton.tsx`.
- Chat pane skeletons: `components/skeleton/MessengerSkeleton.tsx`.
- Styles: `components/messenger/MessengerWorkspace.module.scss`, shared by skeleton and real list.
- The list skeleton shows while the inbox is not ready and there are no cached rows. Use a new browser context for each cold load.

Full-page sidebar width: 400px above 1024, 320px at 769-1024, 100% at 768 and below. Check 1440, 900, 768, 390 and the desktop mini messenger, tolerance 1px. Also sample frames during a reload of `/messages?id=...` with a long username.

## Mock fixtures (isolated context, set up before navigation)
- Cookie `ig_session_hint=1` for localhost. The session is not read from `localStorage`.
- `/api/auth/refresh`: `{success:true, accessToken:"synthetic", expiresIn:3600, user:{_id, id, username, fullName}}`, IDs 24-hex.
- `/api/messenger/inbox`: `{items:[{kind:"direct",chat:{user,lastMessage}}], hasMore:false, nextCursor:null}`. Hold this response to measure the skeleton.
- Every other `/api/**` call: match the shape its `services/*Service.ts` function expects. A blanket `[]` can crash views.
- `context.route` does not catch WebSockets: also `context.routeWebSocket(/socket\.io/, s => s.close())`.
- Block direct calls to `localhost:5000`. Close each context in `finally`.

Scripts under `temp/sidebar-layout/` written before the monorepo move use old paths, endpoints and `localStorage` auth. Update them against this list before trusting a result.

## Fix checklist
Flex basis and min-width, borders, header controls, input intrinsic size, tab label wrapping, scroll container, row padding and gap, line height, avatar size, breakpoints. Reuse the real component's CSS. Keep placeholders `aria-hidden` and unfocusable. No timers or new state to hide a geometry mismatch. Wait for modal animations before measuring.
