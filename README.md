<div align="center">

# ImageLyfe — Full-Stack ImageLyfe

**A production-grade social media platform engineered with Next.js 15, React 19, Express 5, MongoDB, Socket.IO, and WebRTC.**

[![CI](https://github.com/vanloc19/InstagramCLone/actions/workflows/ci.yml/badge.svg)](https://github.com/vanloc19/InstagramCLone/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-ImageLyfe.vercel.app-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://ImageLyfe.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-15.3.9-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Express-5.1-303030?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%208-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?style=for-the-badge&logo=socket.io&logoColor=white)](https://socket.io/)

<br />

<img src="https://cdn.jsdelivr.net/gh/vanloc19/ImageLyfe@main/docs/images/desktop-home-feed.jpeg" alt="ImageLyfe Desktop Home Feed" width="100%" />

</div>

---

## Executive Summary

**ImageLyfe** is an end-to-end ImageLyfe-class web application built with a focus on real-world product polish, low-latency real-time interactions, and responsive parity across desktop and mobile browsers (including iOS Safari).

The repository is organized as an npm-workspaces monorepo: a Next.js client (`apps/web`), an Express + Socket.IO gateway (`apps/gateway`), six domain services (`services/*`), two shared packages (`packages/*`) and a root test suite (`tests/`). Module boundaries are enforced by a static architecture gate (`npm run check`). See [ARCHITECTURE.md](ARCHITECTURE.md) for the diagram and rules, and [CHANGELOG.md](CHANGELOG.md) for the history.

---

## Product Showcase

### Stories, Highlights & Adaptive Viewer

<div align="center">
  <img src="https://cdn.jsdelivr.net/gh/vanloc19/ImageLyfe@main/docs/images/stories-highlights-viewer.jpeg" alt="Stories and Highlights Full-Screen Viewer" width="100%" />
  <p><strong>Immersive Stories &amp; Highlights Stage</strong><br /><sub>Multi-album Highlights carousel, adaptive ambient backdrop, synced background audio, owner viewer analytics, and direct Story replies &amp; heart reactions into Messenger.</sub></p>
</div>

### Real-Time Direct Messenger & 24h Notes

<div align="center">
  <img src="https://cdn.jsdelivr.net/gh/vanloc19/ImageLyfe@main/docs/images/direct-messenger-notes.jpeg" alt="Direct Messenger Inbox with 24-Hour Notes and Call History" width="100%" />
  <p><strong>Direct &amp; Group Messaging Hub</strong><br /><sub>24-hour Notes tray, online presence &amp; Story rings, message recall/reply/media attachments, WebRTC call records, and cursor-paginated inbox caching.</sub></p>
</div>

### Modern Dark Authentication

<div align="center">
  <img src="https://cdn.jsdelivr.net/gh/vanloc19/ImageLyfe@main/docs/images/auth-login-screen.jpeg" alt="Dark Split-Screen Login and Google OAuth" width="100%" />
  <p><strong>Split-Screen Sign-In &amp; Onboarding</strong><br /><sub>JWT session lifecycle, Google OAuth integration, and dark-first authentication experience.</sub></p>
</div>

### Mobile Web Experience (iOS Safari)

<div align="center">
  <img src="https://cdn.jsdelivr.net/gh/vanloc19/ImageLyfe@main/docs/images/mobile-ios-home-feed.jpeg" alt="Mobile Feed on iOS Safari" width="320" />
  <p><strong>Responsive Mobile Parity</strong><br /><sub>Auto-hiding header &amp; bottom navigation bar, edge-to-edge feed media, Stories tray, and native-feel swipe navigation.</sub></p>
</div>

---

## Core Engineering Highlights

### Feed, Reels & Media Pipeline
- **Virtualized Home Feed**: Custom window virtualizer with aspect-ratio caching (`videoAspectCache`) to eliminate scroll jitter and layout shifts across mixed photo, carousel, and vertical/landscape video posts.
- **Reels Experience**: Vertical `scroll-snap` Reels feed with ambient glow on desktop, full-bleed adaptive viewport on mobile, synced fallback music tracks, and instant modal comment sheets.
- **Intelligent Video Playback**: Exclusive single-video playback coordinator, global volume/mute state, modal playback handoff, and H.264/AAC media normalization for cross-browser compatibility.
- **Public SSR & SEO**: Server-rendered metadata, OpenGraph/Twitter cards, and JSON-LD structured data for public profiles, posts, and Reels.
- **ImageKit + Cloudflare R2 storage**: images upload to ImageKit, video/audio to Cloudflare R2, across three sequential pools with quota guards and a private signed R2 proxy (`/api/media/r2/:pool/*key`).

### Stories & Highlights
- **24-Hour Stories & Archival**: Image/video story composer with cropping, music overlays, draggable captions, real-time viewer tracking, and scheduled background archival (`node-cron`).
- **Resolution-Aware Desktop Stage**: Portrait and landscape stories adapt cleanly with resolution-aware ceilings so landscape videos stay sharp on large monitors without over-upscaling.
- **Unified Story Replies**: Replying or reacting with ❤️ attaches the Story media directly to Messenger with `"đã trả lời tin"` context and real-time Socket.IO delivery.

### Real-Time Messenger & WebRTC Calling
- **Direct & Group Conversations**: Cursor-paginated inbox (`GET /api/messenger/inbox`), instant Redux + Zustand state sync, typing/presence indicators, swipe-to-reply, recall, delete-for-me, chat nicknames, mute, block, and report controls.
- **24-Hour Notes**: Ephemeral status bubbles displayed at the top of Messenger with audience filtering and direct reply support.
- **Floating Mini Messenger**: Persistent bottom-right chat popover synchronized with the full `/messages` store so conversations stay live across routes.
- **Non-Blocking WebRTC Calls**: Direct and group audio/video calls with Twilio ICE/TURN negotiation, LiveKit SFU for group calls, screen sharing, remote mirror toggle, multi-device call handling, and immediate peer connection without blocking on browser mic/camera permission prompts.

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                       apps/web — Next.js 15 / React 19                   │
│  App Router (SSR SEO + CSR App Shell) · TypeScript · Tailwind v4 + SCSS │
│  State Ownership: Redux Toolkit (Messages/Stories/Follow) · Zustand      │
│  (Inbox/Presence/Groups) · React Context (User/Post/Story/Call)          │
└───────────────────────────────┬──────────────────────┬───────────────────┘
                                │ REST (HTTPS + JWT)   │ Socket.IO + WebRTC
                                ▼                      ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     apps/gateway — Express 5 / Node.js ESM               │
│  Mounts service routers · Socket auth/presence · Errors · /health · Cron │
├──────────────────────────────────────────────────────────────────────────┤
│  services: auth · user · social · chat · notification · media            │
│  each: controllers/ · routes/ · services/ · sockets/ · index.js API      │
├──────────────────────────────────────────────────────────────────────────┤
│  packages: common (middlewares, cache, helpers) · db (Mongoose models)   │
└───────────────┬───────────────────────────────────────────┬──────────────┘
                │ Mongoose 8                                │ External APIs
                ▼                                           ▼
┌───────────────────────────────┐           ┌──────────────────────────────┐
│       MongoDB Atlas / 6+      │           │ ImageKit · Cloudflare R2     │
│ Users · Posts · Comments      │           │ Google OAuth · Twilio ICE    │
│ Messages · Groups · Stories   │           │ LiveKit SFU · FFmpeg         │
│ Highlights · Notes · Notifs   │           └──────────────────────────────┘
└───────────────────────────────┘
```

Full Mermaid diagram and enforced boundary rules: [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Repository Structure

One Git repository as an npm-workspaces monorepo:

```text
ImageLyfe/
├── .github/workflows/ci.yml        # CI: check, test, build
├── .husky/pre-commit               # Runs npm run check before commit
├── apps/
│   ├── web/                        # Next.js 15 App Router client (Port 3000)
│   │   └── src/                    # app, components, contexts, store, services, utils, ...
│   └── gateway/                    # Express 5 + Socket.IO API gateway (Port 5000)
│       ├── app.js                  # HTTP/Express + Socket.IO bootstrap
│       ├── routes/index.routes.js  # Mounts service routers under /api/*
│       └── middlewares/            # Socket.IO auth/presence
├── docker/
│   ├── web.Dockerfile              # Local web image
│   └── gateway.Dockerfile          # Local gateway image (includes ffmpeg)
├── docs/
│   ├── images/                     # Product showcase screenshots
│   ├── development.md              # Local setup, env keys, scripts, Docker
│   └── deploy.md                   # Vercel + Render deployment
├── packages/
│   ├── common/                     # Shared middlewares, caches, helpers
│   └── db/                         # Mongoose models and DB connection
├── scripts/
│   ├── check-architecture.mjs      # Static architecture gate (rules 1-5)
│   └── backfillCloudinaryMedia.js  # Media migration backfill tool
├── services/
│   ├── auth/                       # Login, Google OAuth, refresh rotation
│   ├── user/                       # Profiles, follow graph, ranking, seeds
│   ├── social/                     # Posts, feed, stories, highlights, admin
│   ├── chat/                       # Messenger, groups, notes, calls, SFU
│   ├── notification/               # Notifications
│   └── media/                      # ImageKit/R2 pools, R2 media proxy
│       └── (each: controllers/, routes/, services/, sockets/, index.js)
├── tests/                          # Root tests grouped by service
│   ├── chat/  user/  media/  common/  web/  scripts/
├── .dockerignore  .editorconfig  .gitattributes  .gitignore  .npmrc  .nvmrc
├── ARCHITECTURE.md  CHANGELOG.md  LICENSE  README.md
├── build.sh                        # check + test + build
├── docker-compose.yml              # Local web + gateway + MongoDB
├── package.json  package-lock.json
└── render.yaml                     # Render deployment blueprint (Node runtime)
```

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend Core** | Next.js `15.3.9` (App Router + Turbopack), React `19`, TypeScript `5` |
| **State & Data** | Redux Toolkit `2.8`, Zustand `5.0`, SWR `2.3`, React Context |
| **UI & Motion** | Tailwind CSS `v4`, Sass/SCSS Modules, Framer Motion `12`, Lucide & React Icons, Swiper `11` |
| **Media & Real-Time** | Socket.IO Client `4.8`, WebRTC / PeerJS `1.5`, LiveKit `2.26`, CropperJS / React Easy Crop |
| **Backend Core** | Node.js `24` (ESM), Express `5.1`, Socket.IO `4.8`, Mongoose `8.14` (MongoDB `6+`) |
| **Auth, Security & Infra** | JWT, Google Auth Library, Bcrypt, Helmet, CORS, Compression, `node-cron` |
| **Media & Comms Services** | ImageKit, Cloudflare R2, Multer, `fluent-ffmpeg`, Twilio (TURN/ICE), LiveKit SFU |

---

## API & Real-Time Surface

Service routers are mounted in [`apps/gateway/routes/index.routes.js`](apps/gateway/routes/index.routes.js):

| Prefix | Service | Responsibility |
| --- | --- | --- |
| `/api/auth` | `services/auth` | Registration, login, Google OAuth, token/session verification, account switching |
| `/api/user` | `services/user` | Profiles, follow/unfollow, avatar upload, privacy & account preferences |
| `/api/home` | `services/social` | Paginated personalized home feed & suggestions |
| `/api/posts` | `services/social` | Post CRUD, Reels feed, likes, comments & nested replies |
| `/api/story` | `services/social` | Story creation, active stories feed, view tracking & archive |
| `/api/highlights` | `services/social` | Profile Story Highlight albums CRUD |
| `/api/admin` | `services/social` | Administrative utilities & moderation endpoints |
| `/api/messenger` | `services/chat` | Cursor-paginated inbox, direct & group messaging, recall/delete, Notes, chat preferences |
| `/api/ice-token` | `services/chat` | Ephemeral WebRTC STUN/TURN credentials |
| `/api/notification` | `services/notification` | Real-time & persisted interaction notifications |
| `/api/media` | `services/media` | Private R2 media streaming proxy (`/api/media/r2/:pool/*key`) |

**Socket.IO Real-Time Channels:** Online presence snapshots, direct & group message delivery/read receipts/recalls, live likes & nested comments, Story view analytics, notifications, and WebRTC direct/group call signaling (`callUser`, `direct:join`, `webrtc-offer/answer/ice-candidate`, `group:call-*`).

---

## Local Development

Full guide with environment keys: [docs/development.md](docs/development.md).

### Prerequisites

- **Node.js** `24` (see `.nvmrc`)
- **MongoDB** `>= 6.x` (local instance, Docker, or MongoDB Atlas)
- **FFmpeg** installed on `PATH` only for the media backfill script
- Accounts/keys for **ImageKit**, **Cloudflare R2**, **Google OAuth**, and optionally **Twilio** / **LiveKit**

### 1. Clone & Install

```bash
git clone https://github.com/vanloc19/InstagramCLone.git
cd InstagramCLone
npm install
```

### 2. Environment Configuration

Create `.env` (and optional `.env.local`) files in `env/backend/` and `env/frontend/` — never commit secrets. Key names are documented in [docs/development.md](docs/development.md#environment-files).

### 3. Start Services

```bash
npm run dev                        # web :3000 + gateway :5000 together
# or separately:
npm run dev -w apps/web            # http://localhost:3000
npm run server -w apps/gateway     # http://localhost:5000
```

### Or run with Docker (local only)

```bash
docker compose up --build          # mongo + gateway :5000 + web :3000
```

### Scripts Reference

| Scope | Command | Description |
| --- | --- | --- |
| root | `npm run dev` | Start web dev server and gateway watcher together |
| root | `npm run check` | Architecture gate rules 1–5 |
| root | `npm test` | Root test suite (`tests/**/*.test.js`) |
| root | `npm run build` | Build `apps/web` for production |
| root | `bash build.sh` | check + test + build |
| `apps/web` | `npm run dev` / `build` / `start` | Next.js dev (`:3000`), production build & start |
| `apps/web` | `npm run lint` / `check:types` | ESLint / TypeScript check |
| `apps/gateway` | `npm run server` / `start` | Nodemon dev / production Node server (`:5000`) |

---

## Deployment

- **Frontend**: **Vercel** ([ImageLyfe.vercel.app](https://ImageLyfe.vercel.app)) with Root Directory `apps/web`.
- **Backend**: **Render** via [`render.yaml`](render.yaml) (Node runtime, root at repository root, build `npm install`, start `npm start`, health check `/health`).
- Docker files are for local development only.

Details and environment variables: [docs/deploy.md](docs/deploy.md).

---

## License & Author

MIT License — Copyright © 2026 **Tô Văn Lộc** (see [LICENSE](LICENSE)).
Built for educational and portfolio demonstration purposes. Not affiliated with ImageLyfe or Meta Platforms, Inc.

**Maintainer — (`@vanloc19`)**
- Live App: [ImageLyfe.vercel.app](https://ImageLyfe.vercel.app)
- GitHub: [@vanloc19](https://github.com/vanloc19)
- Email: [tovanloc19@gmail.com](mailto:tovanloc19@gmail.com)
- Facebook: [vanloc1963](https://www.facebook.com/vanloc1963/)
