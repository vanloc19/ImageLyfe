# Deployment

Production runs on **Vercel** for the web app and **Render** for the gateway. Docker is for local development only.

## Render — gateway (`apps/gateway`)

[`render.yaml`](../render.yaml) defines a Node Web Service blueprint:

- **Runtime**: `node` (no Docker), plan `free`, region `singapore`
- **Build command**: `npm install` (from repository root; installs workspaces)
- **Start command**: `npm start` → `npm run start -w apps/gateway` → `node app.js`
- **Health check**: `/health`
- **Environment** (set in Render Dashboard; `sync: false` values are secrets):
  - Runtime: `NODE_ENV=production`, `TRUST_PROXY_HOPS=1`
  - URLs: `FRONTEND_URL`, `ALLOWED_ORIGINS`
  - Core: `MONGODB_URI`, `JWT_SECRET`, `GOOGLE_APP_ID`, `GOOGLE_APP_SECRET`, `GOOGLE_REDIRECT_URI` (optional, defaults to `<host>/api/auth/google/callback`)
  - Media: `IMAGEKIT_URL_ENDPOINT_1..3`, `IMAGEKIT_PUBLIC_KEY_1..3`, `IMAGEKIT_PRIVATE_KEY_1..3`, `R2_*` (pools 1–3)
  - Optional: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`

Notes:

- On Render, `config/env.config.js` ignores `.env.local`; `RENDER=true` is set by the platform and values come from Dashboard environment variables.
- The repo root is the Render service root (no subdirectory root needed); `render.yaml` keeps the Node runtime.
- `npm install` runs `prepare: husky || true`, so the install does not fail when husky or git hooks are unavailable.
- ffmpeg is not required for the gateway runtime; only the operational backfill script uses it locally.

## Vercel — web (`apps/web`)

Configure the Vercel project with:

- **Root Directory**: `apps/web`
- **Framework preset**: Next.js (Next.js 15.3.9, Turbopack dev; production `next build` / `next start`)
- Vercel installs npm workspaces from the repository root automatically.

Environment variables (Vercel Project → Settings → Environment Variables):

| Key | Notes |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Public Render gateway URL (browser REST data calls and OAuth start) |
| `NEXT_PUBLIC_SOCKET_URL` | Socket.IO gateway URL |
| `BACKEND_INTERNAL_URL` | Gateway URL for server-side rewrites (`/api/v1/*`) and SSR metadata |
| `NEXT_PUBLIC_SITE_URL` | Production site URL for canonical/OG metadata |
| `NEXT_PUBLIC_SITE_NAME` | Site brand name |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_BING_SITE_VERIFICATION`, `NEXT_PUBLIC_YANDEX_VERIFICATION` | Optional verification tags |
| `NEXT_PUBLIC_MEDIA_HOSTS`, `NEXT_PUBLIC_MEDIA_ORIGINS` | Optional extra media hosts/origins |

Notes:

- `NEXT_PUBLIC_*` values are inlined at build time; redeploy after changing them.
- Auth traffic goes through same-origin `/api/v1/auth/*` rewrites to keep the HttpOnly refresh cookie first-party; `BACKEND_INTERNAL_URL` must be reachable from Vercel serverless functions.
- Set `FRONTEND_URL` and `ALLOWED_ORIGINS` on Render to the production Vercel origin (e.g. `https://imagelyfe.vercel.app`), and add `<gateway>/api/auth/google/callback` to Google OAuth authorized redirect URIs.

## Post-deploy checks

```bash
curl -fsS https://<render-service>.onrender.com/health
```

Expect `{"status":"ok","service":"imagelyfe-api",...}`. Then confirm login, feed, media playback and Socket.IO from the Vercel domain.

## Local Docker (not for production)

`docker-compose.yml` builds `docker/web.Dockerfile` and `docker/gateway.Dockerfile` (gateway image includes `ffmpeg`). Images never contain `.env*` files or certificates (`.dockerignore` at the repo root excludes them), and compose injects runtime configuration from the shell environment. See [development.md](development.md).
