# Local development

## Prerequisites

- **Node.js 24** (see `.nvmrc`; `nvm use`)
- **npm** (workspaces; `.npmrc` sets `install-strategy=nested`)
- **MongoDB 6+** locally, via Docker, or a MongoDB Atlas URI
- **ffmpeg** on `PATH` only if you run `scripts/backfillCloudinaryMedia.js` (`fluent-ffmpeg` is installed in the gateway image too)

## Install

```bash
git clone https://github.com/vanloc19/InstagramCLone.git
cd InstagramCLone
npm install
```

`npm install` runs the root `prepare` hook (`husky || true`) which installs the pre-commit hook running `npm run check`.

## Environment files

Never commit `.env*` files. The gateway loads `env/backend/.env` and then overrides with `env/backend/.env.local` unless `RENDER=true`.

### `env/backend/.env` / `env/backend/.env.local`

| Key | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `TRUST_PROXY_HOPS` | Runtime mode, port (default `5000`), reverse-proxy hop count |
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | JWT signing secret |
| `FRONTEND_URL`, `ALLOWED_ORIGINS` | Allowed browser origins (CORS + OAuth redirects) |
| `GOOGLE_APP_ID`, `GOOGLE_APP_SECRET`, `GOOGLE_CALLBACK_URL` | Google OAuth (production default `https://imagelyfe.vercel.app/api/auth/google/callback`; dev default `<host>/api/auth/google/callback`) |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Optional TURN/ICE credentials (falls back to public STUN) |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Group call SFU (optional fallback providers via `LIVEKIT_FALLBACK_*`) |
| `IMAGEKIT_URL_ENDPOINT_1..3`, `IMAGEKIT_PUBLIC_KEY_1..3`, `IMAGEKIT_PRIVATE_KEY_1..3` | Image upload pools |
| `R2_ACCESS_KEY_ID[_2|_3]`, `R2_SECRET_ACCESS_KEY[_2|_3]`, `R2_ENDPOINT[_2|_3]`, `R2_BUCKET[_2|_3]`, `R2_PUBLIC_URL[_2|_3]` | Video/audio upload pools |
| `MEDIA_ENCRYPTION_KEY` | Optional key for media URL encryption |
| `R2_PRIVATE_BUCKET_1..3` | Separate non-public buckets on the corresponding R2 accounts for DM/group video and audio. No public fallback. |
| `MEDIA_ADMIN_IDS` | Comma-separated user IDs allowed to upload music. Empty denies all. |
| `UPLOAD_CLEANUP` | Set to `1` only on an approved target to sweep expired sessions every 15 minutes. |
| `LEGACY_UPLOADS` | Set to `1` before deploying a rollback client built with `NEXT_PUBLIC_LEGACY_UPLOADS=1`. |

Direct uploads require a MongoDB replica set or sharded cluster with transactions and the declared unique indexes. Use independent provider accounts for the three budgets; buckets on one account share its allowance. Check existing usage before enabling writes. The gateway signs JSON grants, not file bodies. Configure R2 CORS on both bucket types for the actual web origins, `PUT`, `GET`, `HEAD`, `Content-Type`, `If-None-Match`, `Range` and exposed `ETag`. Configure an abort-incomplete-multipart lifecycle longer than the 24h resume window (e.g. two days). Use a public custom domain for production video delivery; never expose the private bucket. Confirm ImageKit V2 and signed private delivery on each pool. Monthly operation counters are estimates: signed retries and CDN reads require provider-side monitoring.

### `env/frontend/.env` / `env/frontend/.env.local`

| Key | Purpose |
| --- | --- |
| `BACKEND_ORIGIN` | Server-only gateway origin used by the Next.js `/api/:path*` rewrite and SSR metadata (local: `http://localhost:5000`) |
| `NEXT_PUBLIC_LEGACY_UPLOADS` | Set to `1` at build time only for rollback with gateway `LEGACY_UPLOADS=1`. |
| `NEXT_PUBLIC_UPLOAD_URL` | Legacy multipart gateway origin only; defaults to `NEXT_PUBLIC_SOCKET_URL`. |
| `NEXT_PUBLIC_SOCKET_URL` | Socket.IO origin (local: `http://localhost:5000`) |
| `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SITE_NAME` | Canonical site URL and brand name for SEO metadata |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION`, `NEXT_PUBLIC_BING_SITE_VERIFICATION`, `NEXT_PUBLIC_YANDEX_VERIFICATION` | Optional SEO verification tags |
| `NEXT_PUBLIC_MEDIA_HOSTS`, `NEXT_PUBLIC_MEDIA_ORIGINS` | Extra allowed media hosts/origins |

## Run locally

```bash
# Using the locally installed MongoDB (terminal 1 and 2, or one command):
npm run dev                 # web (http://localhost:3000) + gateway (http://localhost:5000)

# Or individually:
npm run dev -w apps/web     # Next.js 15 + Turbopack, :3000
npm run server -w apps/gateway   # Express + Socket.IO with nodemon, :5000
```

Health check: `curl http://localhost:5000/health`.

## Checks and scripts

| Command | What it does |
| --- | --- |
| `npm run check` | Architecture gate rules 1–5 (`scripts/check-architecture.mjs`) |
| `npm test` | Root test suite (`node --test "tests/**/*.test.js"`) |
| `npm run build` | Production build of `apps/web` |
| `bash build.sh` | `check` + `test` + `build` in one go |
| `npm run backfill:media -- --dry-run` | Media migration dry run (DB-writing unless `--dry-run`) |
| `npm run lint -w apps/web` | ESLint for the web app |
| `npm run check:types -w apps/web` | TypeScript check |

## Docker local stack

```bash
docker compose up --build
```

Starts MongoDB (`127.0.0.1:27017`, volume `mongo-data`), the gateway (`:5000`) and the web app (`:3000`). Secrets are not baked into images: `.dockerignore` excludes `.env*`, `certs/` and `node_modules`, and compose passes runtime values from your shell environment (unset values fall back to local defaults). Override keys in your shell before `docker compose up`:

```bash
ALLOWED_ORIGINS=http://localhost:3000 FRONTEND_URL=http://localhost:3000 \
JWT_SECRET=change-me MONGODB_URI=mongodb://mongo:27017/imagelyfe \
GOOGLE_CALLBACK_URL=http://localhost:3000/api/auth/google/callback \
docker compose up --build
```

Local browser API/auth calls use relative `/api/*` (Next rewrite to `BACKEND_ORIGIN=http://gateway:5000`); direct uploads use signed provider grants (only rollback uses `NEXT_PUBLIC_UPLOAD_URL=http://localhost:5000`) and Socket.IO uses `NEXT_PUBLIC_SOCKET_URL=http://localhost:5000`.

Docker is intended for local runs only; deployments are described in [deploy.md](deploy.md).

## Notes

- Keep `next dev` and `nodemon` running while editing source; restart only for config changes.
- Never run `scripts/backfillCloudinaryMedia.js` without `--dry-run` against data you care about.
- Service folders and imports must follow `ARCHITECTURE.md`; the pre-commit hook blocks violations.
