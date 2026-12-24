# Architecture

ImageLyfe is a modular monolith in an npm workspaces monorepo. One repository holds the Next.js client, the Express gateway, six domain services and two shared packages. The boundaries below are enforced statically by `npm run check` (`scripts/check-architecture.mjs`).

## System overview

```mermaid
flowchart TB
  subgraph apps["apps"]
    WEB["apps/web<br/>Next.js 15 · React 19 · TypeScript"]
    GW["apps/gateway<br/>Express 5 · Socket.IO · :5000"]
  end

  subgraph services["services (public API: @imagelyfe/name)"]
    AUTH["auth<br/>login · OAuth · refresh tokens"]
    USER["user<br/>profiles · follow · ranking · seed"]
    SOCIAL["social<br/>posts · feed · stories · highlights · admin"]
    CHAT["chat<br/>messenger · groups · notes · calls · SFU"]
    NOTIF["notification<br/>notifications"]
    MEDIA["media<br/>uploads · ImageKit/R2 pools · proxy"]
  end

  subgraph packages["packages"]
    COMMON["common<br/>middlewares · helpers · cache"]
    DB["db<br/>Mongoose models · connection"]
  end

  MONGO[("MongoDB")]
  EXT["External services<br/>Google OAuth · ImageKit · Cloudflare R2 · Twilio ICE · LiveKit SFU"]

  WEB -- "Same-origin /api/* rewrite (REST + auth)" --> GW
  WEB -- "Direct Socket.IO + large multipart uploads" --> GW
  GW --> AUTH & USER & SOCIAL & CHAT & NOTIF & MEDIA

  AUTH --> USER
  USER --> NOTIF & MEDIA
  SOCIAL --> USER & NOTIF & MEDIA
  CHAT --> USER & NOTIF & MEDIA
  AUTH & USER & SOCIAL & CHAT & NOTIF & MEDIA --> COMMON
  COMMON --> DB
  AUTH & USER & SOCIAL & CHAT & NOTIF & MEDIA --> DB
  AUTH & MEDIA & CHAT -.-> EXT
  DB --> MONGO
```

## Runtime flow

1. `apps/web` renders the App Router UI. REST and auth calls use relative `/api/*`; `next.config.ts` rewrites `/api/:path*` to `${BACKEND_ORIGIN}/api/:path*` (server-only env, Render fallback) so the gateway origin stays hidden and the HttpOnly refresh cookie stays first-party. Socket.IO (`NEXT_PUBLIC_SOCKET_URL`) and large multipart uploads (`NEXT_PUBLIC_UPLOAD_URL`, fallback socket origin) intentionally connect directly to the gateway because WebSockets and bodies over Vercel's rewrite limit are not proxied.
2. `apps/gateway` loads `config/env.config.js`, connects MongoDB, applies common middleware (`cors`, `helmet`, `compression`, `mediaMaskMiddleware`), mounts every service router in `routes/index.routes.js`, registers Socket.IO handlers, schedules expired-story archival and listens on `PORT` (default `5000`).
3. Each service exposes `createRouter()` (or `router`) and `registerSocket()` through its root `index.js`. Controllers handle HTTP, services hold domain logic, sockets hold realtime handlers.
4. `packages/db` owns the Mongoose models; only the owning service may write a given model. `packages/common` provides shared middleware, helpers and caches.

## Service layout

Every service under `services/<name>/` uses the same folders (folders exist only when the service has files for them):

```text
services/<name>/
├── controllers/   # HTTP handlers
├── routes/        # Express routers
├── services/      # domain logic and helpers
├── sockets/       # Socket.IO handlers (chat, social)
├── index.js       # public API: exports only "."
└── package.json   # @imagelyfe/<name>
```

## Boundary rules (enforced by `npm run check`)

| Rule | Requirement |
| --- | --- |
| 1 | Each service exports router + socket handler through `index.js`; `package.json#exports` only exposes `"."`. |
| 2 | No deep imports (`@imagelyfe/x/y`), no cross-package relative imports, tests import only `@imagelyfe/<name>`. |
| 3 | Declared dependencies follow the allowed direction table (e.g. `packages/common` may depend on `db` only; `apps/web` imports no backend package). |
| 4 | No dependency cycles; services and packages never import from `apps/`. |
| 5 | Model writes (`create`, `update*`, `delete*`, saved docs) happen only in the owning service. |

## Monorepo packages

| Workspace | Package | Role |
| --- | --- | --- |
| `apps/web` | `@imagelyfe/web` | Next.js 15 / React 19 client |
| `apps/gateway` | `@imagelyfe/gateway` | Express 5 + Socket.IO gateway |
| `services/auth` | `@imagelyfe/auth` | Authentication, OAuth, token rotation |
| `services/user` | `@imagelyfe/user` | Users, follow graph, ranking, virtual seeds |
| `services/social` | `@imagelyfe/social` | Home feed, posts, stories, highlights, admin |
| `services/chat` | `@imagelyfe/chat` | Messenger, groups, notes, calls, SFU tokens |
| `services/notification` | `@imagelyfe/notification` | Notifications |
| `services/media` | `@imagelyfe/media` | ImageKit/R2 upload pools and R2 media proxy |
| `packages/db` | `@imagelyfe/db` | Mongoose models and DB connection |
| `packages/common` | `@imagelyfe/common` | Middlewares, cache, ranking helpers |

## Tooling

- `scripts/check-architecture.mjs` — architecture gate (rules 1–5).
- `scripts/backfillCloudinaryMedia.js` — operational media migration script (mutates DB; run deliberately).
- `tests/` — root test suite grouped by service (`tests/chat`, `tests/user`, `tests/media`, `tests/common`, `tests/web`, `tests/scripts`).
- `docker-compose.yml` + `docker/*.Dockerfile` — local web + gateway + MongoDB stack.
- `render.yaml` — production gateway blueprint (Node runtime).
