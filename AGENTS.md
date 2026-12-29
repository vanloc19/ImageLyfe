# ImageLyfe — Agent Guide

Instagram-style social app. npm-workspaces modular monolith: Next.js 15 / React 19 web, Express 5 + Socket.IO gateway, 6 domain services, 2 shared packages, MongoDB (Mongoose 8). Node 24 (`.nvmrc`). Backend is plain JS ESM; web is TypeScript strict.

This is the only agent guide. Do not scan the whole repo first: use the map below.

## Repository map

| Path | What lives there |
| --- | --- |
| `apps/web/` | Next.js App Router client (see Web app below) |
| `apps/gateway/` | `app.js` (bootstrap, cron, `/health`), `routes/index.routes.js` (mounts routers), `middlewares/socket.middleware.js` (presence, post/reel rooms) |
| `services/{auth,user,social,chat,notification,media}/` | Domain logic (see Backend services below) |
| `packages/db/` | All Mongoose models + `connectDB` |
| `packages/common/` | Auth middleware, rate limit, CORS, response sanitizer, caches, virtual (demo) content |
| `tests/` | `node --test`, grouped by area |
| `scripts/` | Architecture gate + DB maintenance scripts |
| `docs/`, `ARCHITECTURE.md` | Env keys, deploy, boundary rules |

## Where to look

| Task | Start at |
| --- | --- |
| Feed, posts, reels, comments, likes | `services/social/controllers/{home,post}.controller.js`, web `components/{feed,post,reels}/` |
| Stories, highlights | `services/social/controllers/{story,highlight}.controller.js`, web `components/story/` |
| DM, groups, notes | `services/chat/`, web `components/messenger/`, `store/{messengerSlice,inbox,groups}.ts` |
| Calls | `services/chat/services/{call,groupCall,sfuToken}.service.js`, web `components/call/` |
| Login, refresh, OAuth | `services/auth/controllers/auth.controller.js`, web `utils/authSession.ts`, `middleware.ts` |
| Profile, follow, search | `services/user/`, web `components/profile/` |
| Uploads, media URLs | `services/media/services/`, web `utils/mediaUrl.ts` |
| SEO, sitemaps | web `libs/{Seo,PostSeo,SitemapXml}.ts`, `app/*sitemap*` |

## Commands (run from repo root)

```bash
npm install                        # also installs the pre-commit hook
npm run dev                        # web :3000 + gateway :5000
npm run check                      # architecture gate (pre-commit + CI)
npm test                           # all tests (CI)
npm run check:types -w apps/web    # TypeScript (not in CI, run it anyway)
npm run lint -w apps/web           # ESLint
npm run build                      # web production build (CI; needs Google Fonts access; not while `next dev` runs, see verify-change)
```

## Hard rules

1. Import other workspaces only as `@imagelyfe/<name>`. No deep imports, no cross-workspace relative paths.
2. Only the owning service writes a model (table under Model ownership). Others call a function it exports.
3. `apps/web` imports no backend package. Small pure helpers are mirrored by hand (e.g. `utils/virtualPostIds.ts`).
4. Never put access tokens or user data in `localStorage`. Access token stays in RAM.
5. Call the API from web with `apiFetch` (`utils/authSession.ts`), never bare `fetch` for authenticated routes.
6. Never commit `.env*` or print secrets. Treat any configured `MONGODB_URI` as possibly production.
7. DB scripts: never run `backfill:media` without `--dry-run`, or any script with `--apply`, unless the user asks.
8. Report to the user in Vietnamese. Write code comments, skills and specs in English. User-facing strings and API `message` values are Vietnamese.
9. No commit or push unless the user asks. Keep existing uncommitted changes: inspect the diff before editing, never `reset` or `checkout` over them.
10. Never copy `.env` values, private chats or database records into docs or test fixtures.

## Working habits

- Reuse running `next dev` and `nodemon`; HMR and watch pick up edits. Restart only for config changes or a diagnosed failure, and only stop processes you started.
- Prefer the smallest fix. No new dependency for a one-off check.
- Scratch files go in `temp/<task>/`. For multi-step work, follow `specs/README.md` if it exists.

## CodeGraph (if `.codegraph/` exists)

One index at the repo root. Check `codegraph status`, run `codegraph sync` if stale; do not re-init. Query `codegraph_explore` with `projectPath` set to the repo root, 3-5 symbol names, `maxFiles: 4`; its source output counts as read. For client-to-server flows, search the literal HTTP path or socket event on both sides. Use `rg` for SCSS, route strings, config and logs.

## Backend services

### Layout

```
services/<name>/
  index.js        public API, the only export ("."): router + registerSocket
  routes/         Express routers
  controllers/    HTTP handlers
  services/       domain logic
  sockets/        Socket.IO handlers (chat, social)
  package.json    declare every @imagelyfe/* and npm dependency here
```

`.npmrc` uses `install-strategy=nested`, so an undeclared dependency may not resolve. `notification/index.js` and others export a no-op `registerSocket`; the gate requires it.

### Allowed dependencies

| Workspace | May import |
| --- | --- |
| auth | user, common, db |
| user | notification, media, common, db |
| social | user, notification, media, common, db |
| chat | user, notification, media, common, db |
| notification, media | common, db |
| packages/common | db (read-only, no model writes) |
| packages/db | nothing |

`social` and `user` need the chat seeder but may not import `chat`: the gateway injects it (`ensureVirtualMessengerSeeded`). Use the same injection when a dependency is not allowed.

### Model ownership (writes)

| Owner | Models |
| --- | --- |
| auth | RefreshToken |
| user | User, IssueReport |
| social | Post, Comment, Story, ArchivedStorie, Highlight, StoryMusic, VirtualInteraction |
| chat | Message, GroupConversation, GroupMessage, ChatPreference, ChatReport, Note |
| notification | Notification |
| media | MediaUsage, MediaMigrationBackup, UploadAsset |

A new model needs: file in `packages/db/models/`, export in `packages/db/index.js`, entry in `MODEL_OWNERS` in `scripts/check-architecture.mjs`.
`.save()` is allowed only in files listed in `saveAllowed` in that script; prefer `updateOne` / `findOneAndUpdate`.

### Conventions

- Auth: `verifyToken` / `optionalVerifyToken` from `@imagelyfe/common`; user is `req.user`.
- Response shape: `{ success, message?, ...data }`.
- `mediaMaskMiddleware` strips `password`, `*PublicId`, `*StorageKey`, `refreshTokenHash`, `__v` from every `res.json`. A field missing on the client is probably in that list.
- Register static routes before `/:id` routes.
- Routers needing Socket.IO receive `io` through `createRouter({ io })`.
- Env is loaded by `apps/gateway/config/env.config.js` from the gateway directory.

## Web app (`apps/web`)

### Layout (`src/`)

| Path | Role |
| --- | --- |
| `app/(main)/` | App shell routes (feed, reels, messages, profile `[id]`, story) |
| `app/(standalone)/` | Login/register, about, terms, privacy |
| `app/api/link-preview/` | The only local API route; all other `/api/*` is rewritten to the gateway |
| `components/<feature>/` | UI by feature, with co-located `*.module.scss` |
| `services/*Service.ts` | All REST calls |
| `store/` | Redux Toolkit (`messenger`, `followUnfollow`, `comments`, `story`) and Zustand (inbox, groups, presence, recent chats) |
| `contexts/` | User, Post, Story, Call, Theme providers; `AppProviders.tsx` wires them |
| `libs/` | `Env.ts`, `SocketClient.ts`, SEO builders, server session |
| `utils/` | Auth session, caches, media/iOS video helpers, `RouteConfig.ts` |

Alias: `@/*` = `src/*`. `utils/` and `types/` must not import from `app/`, `components/` or `templates/` (ESLint).

### Network

- REST: relative `/api` via `apiFetch` + `getApiBaseUrl()`.
- Use `src/upload/engine.ts` for browser uploads. Only legacy multipart uses `getUploadApiBaseUrl()`.
- Socket: `socketService` in `libs/SocketClient.ts`. Do not create a second `io()`.
- `BACKEND_ORIGIN` is server-only. Never expose it as `NEXT_PUBLIC_*`. Unset, the rewrite falls back to the **production** Render URL, so set it for local work.

### Gotchas

- A new route must be classified in `utils/RouteConfig.ts` (any single-segment path is treated as a public profile).
- A new external media/script host needs the CSP and often `images.remotePatterns` in `next.config.ts`.
- SCSS `variables`, `mixins`, `functions` are auto-injected; do not `@use` them again.
- Production CSS Module class names are hashed; do not target them by string.
- Many tests read source files as text and match with regex. Renaming or reformatting a component can fail tests with no behavior change.

## Known security gaps (do not copy these patterns)

- Several socket events trust IDs sent by the client (`joinUserRoom`, `userOnline`, `sendMessage`, `markMessageRead`, `comment:create`, `comment:like`, `post:like`). New events must take identity from the verified JWT.

Do not fix these as a side effect of another task; they need a client + server change. Remove an entry here once fixed.

## Git

When asked to commit: work on a branch (`fix/...`, `feat/...`), merge via PR. Conventional commits with scope: `fix(web): ...`, `feat(home): ...`, `perf(web): ...`. Note user-visible changes in `CHANGELOG.md` under Unreleased.

## Skills

Task playbooks in `.agents/skills/` (mirrored at `.claude/skills/`). Load the one that matches:
`run-local` · `trace-messaging` · `verify-loading-layout` · `add-api-endpoint` · `realtime-socket` · `web-ui` · `auth-session` · `media-upload` · `virtual-content` · `verify-change`

## Keep this current

If a path, command or rule here turns out to be wrong, fix the line in the same change.
