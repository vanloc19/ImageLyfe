# Deployment

Production runs on **Vercel** for the web app and **Render** for the gateway. Docker is for local development only.

## Render — gateway (`apps/gateway`)

[`render.yaml`](../render.yaml) defines a Node Web Service blueprint:

- **Runtime**: `node` (no Docker), plan `free`, region `singapore`
- **Build command**: `npm install` (from repository root; installs workspaces)
- **Start command**: `npm start` → `npm run start -w apps/gateway` → `node app.js`
- **Health check**: `/health`
- **Environment** (set in Render Dashboard; `sync: false` values are secrets):
  - Runtime: `NODE_ENV=production`, `TRUST_PROXY_HOPS=1` (trusts the Render proxy hop for `req.ip`, `req.secure` and `X-Forwarded-Proto`)
  - URLs: `FRONTEND_URL`, `ALLOWED_ORIGINS`
  - Core: `MONGODB_URI`, `JWT_SECRET`, `GOOGLE_APP_ID`, `GOOGLE_APP_SECRET`, `GOOGLE_CALLBACK_URL=https://imagelyfe.vercel.app/api/auth/google/callback` (production default when unset)
  - Media: `IMAGEKIT_URL_ENDPOINT_1..3`, `IMAGEKIT_PUBLIC_KEY_1..3`, `IMAGEKIT_PRIVATE_KEY_1..3`, `R2_*` (pools 1–3)
  - Optional: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`

Notes:

- On Render, `config/env.config.js` ignores `.env.local`; `RENDER=true` is set by the platform and values come from Dashboard environment variables.
- The repo root is the Render service root (no subdirectory root needed); `render.yaml` keeps the Node runtime.
- `npm install` runs `prepare: husky || true`, so the install does not fail when husky or git hooks are unavailable.
- ffmpeg is not required for the gateway runtime; only the operational backfill script uses it locally.
- Auth cookies (`ig_rt`, `ig_rt_vault`, `ig_session_hint`, `oauth_google_state`) are `HttpOnly` (except the JS-readable `ig_session_hint` hint), `Secure` in production, `SameSite=Lax`, and never set a `Domain` attribute. Behind the Vercel rewrite they are first-party on `imagelyfe.vercel.app`.
- CORS is only needed for localhost/dev and for the direct Socket.IO handshake. Production REST/auth traffic is same-origin through the Vercel `/api/*` rewrite.

## Vercel — web (`apps/web`)

Configure the Vercel project with:

- **Root Directory**: `apps/web`
- **Framework preset**: Next.js (Next.js 15.3.9, Turbopack dev; production `next build` / `next start`)
- Vercel installs npm workspaces from the repository root automatically.

Environment variables (Vercel Project → Settings → Environment Variables):

| Key | Notes |
| --- | --- |
| `BACKEND_ORIGIN` | **Server-only** gateway origin for the Next.js `/api/:path*` rewrite and SSR metadata (e.g. `https://social-api-xwub.onrender.com`; falls back to that Render domain when unset). Never use `NEXT_PUBLIC_` for this value. |
| `NEXT_PUBLIC_SOCKET_URL` | Direct Socket.IO gateway URL (WebSocket bypasses the Vercel rewrite; still visible in browser traffic) |
| `NEXT_PUBLIC_UPLOAD_URL` | Optional direct gateway origin for large multipart uploads (post/story/avatar/highlight/messenger uploads bypass the 4.5MB Vercel rewrite body limit; falls back to `NEXT_PUBLIC_SOCKET_URL`) |
| `NEXT_PUBLIC_SITE_URL` | Production site URL for canonical/OG metadata |
| `NEXT_PUBLIC_SITE_NAME` | Site brand name |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_BING_SITE_VERIFICATION`, `NEXT_PUBLIC_YANDEX_VERIFICATION` | Optional verification tags |
| `NEXT_PUBLIC_MEDIA_HOSTS`, `NEXT_PUBLIC_MEDIA_ORIGINS` | Optional extra media hosts/origins |

Notes:

- `NEXT_PUBLIC_*` values and the server-only `BACKEND_ORIGIN` rewrite target are read at build time; redeploy after changing them.
- Browser API/auth calls use relative `/api/*`; Next.js rewrites `/api/:path*` → `${BACKEND_ORIGIN}/api/:path*` so the gateway domain stays hidden and the HttpOnly refresh cookie remains first-party. `/api/link-preview` is a local Next Route Handler and still takes precedence.
- The Google sign-in button redirects to `/api/auth/google/start` (same-origin). Set `GOOGLE_CALLBACK_URL=https://imagelyfe.vercel.app/api/auth/google/callback` on Render and add `https://imagelyfe.vercel.app/api/auth/google/callback` as an Authorized redirect URI in Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs (remove the old `https://social-api-xwub.onrender.com/api/auth/google/callback` URI).
- Socket.IO (`NEXT_PUBLIC_SOCKET_URL`) and large multipart uploads (`NEXT_PUBLIC_UPLOAD_URL`) intentionally bypass the rewrite because WebSockets and request bodies over Vercel's ~4.5MB rewrite limit cannot be proxied reliably; those requests still reveal the Render domain.
- Set `FRONTEND_URL` and `ALLOWED_ORIGINS` on Render to the production Vercel origin (e.g. `https://imagelyfe.vercel.app`) for the direct Socket.IO handshake.

## Post-deploy checks

```bash
curl -fsS https://imagelyfe.vercel.app/api/auth/check   # should be routed to the gateway (401 JSON, not Render HTML)
curl -fsS https://<render-service>.onrender.com/health
```

Expect `{"status":"ok","service":"imagelyfe-api",...}`. Then confirm login, feed, media playback and Socket.IO from the Vercel domain.

## Local Docker (not for production)

`docker-compose.yml` builds `docker/web.Dockerfile` and `docker/gateway.Dockerfile` (gateway image includes `ffmpeg`). Images never contain `.env*` files or certificates (`.dockerignore` at the repo root excludes them), and compose injects runtime configuration from the shell environment. See [development.md](development.md).
