---
name: auth-session
description: Change or debug login, logout, token refresh, Google OAuth, account switching, or protected routes.
---

# Auth and session

## Model
- Access token (1h): RAM only, sent as `Authorization: Bearer`.
- Refresh token (24h, rotating with reuse detection): HttpOnly `ig_rt` cookie, first-party through the `/api/*` rewrite.
- Other cookies: `ig_rt_vault` (saved accounts), `ig_session_hint` (JS-readable), `oauth_google_state`, `ig_signed_out`.

## Files
`services/auth/{routes,controllers,services}`, `packages/common/middlewares/auth.middleware.js`, web `utils/authSession.ts`, `middleware.ts`, `utils/RouteConfig.ts`, `components/auth/`.

## Invariants
- A 401 for an expired access token must never clear the refresh cookie.
- Only one refresh in flight; concurrent refreshes look like token reuse and revoke the session.
- Wrap account switching in `beginAccountSwitch()` / `endAccountSwitch()`.
- No cookie `Domain` attribute; `SameSite=Lax`.
- Keep the rate limiters on auth routes.
- Changing the OAuth callback also needs `GOOGLE_CALLBACK_URL` and the Google Console redirect URI.

Test by hand: reload, two tabs, idle past expiry, switch account, logout.
