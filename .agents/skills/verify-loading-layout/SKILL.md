---
name: verify-loading-layout
description: Use when fixing skeleton size, loading flicker, layout jumps, or responsive geometry in the client.
---

# Verify loading layout

Compare the actual loading and loaded DOM in the same viewport. Matching avatar sizes alone does not prove layout stability.

## Owners
- Message list: `front-end/src/components/Messenger/SiderBar.tsx`.
- Skeleton: `front-end/src/Skeleton/siderbar.tsx`.
- Shared sidebar/search breakpoints: `components/Messenger/Messenger.module.scss`.
- Full screen: `/messages`; floating preview: home `MessengerPreview -> MessengerModal -> MessengerComponent` with `preview=true`.
- `useDelayedLoading` controls initial visibility; Zustand `hasLoaded` suppresses later skeletons. Use a new browser context for each cold-load case, not a warm reload.

## Reusable browser check
Read `temp/sidebar-layout/check.js`, then pass its absolute path as `filename` to Playwright `browser_run_code_unsafe`. It is a Playwright callback, not a standalone Node script. Requires client at port 3000.

The check mounts actual UI with synthetic API responses, holds recent-chats pending, measures loading geometry, releases data, then compares sidebar/header/search/first rows/avatar/text boxes. Coverage: 1440, 900, 768, 622, 390px plus desktop floating preview; tolerance 1 CSS pixel. It fails by throwing on drift. Assert before fixing, rerun after.

Also run `temp/sidebar-layout/selected-reload.js` with the same Playwright tool. It samples every animation frame during cold load AND actual reload of `/messages?id=...`, with delayed recent chats/messages and a long selected username. Expected full-page sidebar: 400px above 1024, 320px at 623–1024, viewport width <=622. This catches intrinsic flex min-width changes that endpoint-only skeleton comparisons miss. Scope selectors to Messenger CSS modules: the navigation sidebar also contains `__sidebar`.

Fixture contracts:
- localStorage: synthetic `authToken`, `id`, `username`, `cached_user_profile`.
- `/api/auth/check`, `/api/user/getUser/*`: `{user}`.
- `/api/messenger/recent-chats`: array of `{user,lastMessage}`; `/users`: array.
- Home preview also needs `/getPostHome`: `{posts:[],hasMore:false,total:0}`, `/getStoryHome`: `{stories:[]}`, `/suggestUsers`: `{users:[]}`. Returning `[]` for every endpoint can crash the home view, hiding the modal.
- Intercept all API calls and socket traffic in the isolated context. HTTP `context.route` does NOT intercept WebSockets: also call `context.routeWebSocket(/socket\.io/, socket => socket.close())` before navigation. Close each context in finally. An invalid synthetic ID reaching the live presence handler can crash the backend with a Mongoose CastError. Do not query private messages, write database fixtures, or present this as live-auth verification.

## Fix checklist
Compare flex basis/min-width, outer borders, header controls, input native sizing, wrapping tab labels, scroll container, row padding/gap, text line boxes, avatar size and responsive cutoffs. Reuse real component CSS. Keep decorative placeholders aria-hidden and non-focusable. Avoid adding timers, new state, or changing data flow to mask geometry problems.

Wait for modal animation completion before measuring. Select visible placeholders: a mobile back-button skeleton is intentionally hidden on desktop. Review both loading and loaded visuals; capture only synthetic data under temp/sidebar-layout. Finish with browser checks against the HMR-updated app using run-local; keep dev services running. Isolate any necessary production build from active dev output.
