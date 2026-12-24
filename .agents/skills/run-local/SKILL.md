---
name: run-local
description: Use when starting the InstagramClone client or server, checking local service health, or verifying browser UI and loading skeletons.
---

# Run locally

Use the current checkout and preserve existing data and dirty changes.

| Service | Directory | Command | URL |
| --- | --- | --- | --- |
| API | `bach-end` | `npm run server` | `http://localhost:5000` |
| Client | `front-end` | `npm run dev` | `http://localhost:3000` |

1. Check `ss -ltnp '( sport = :3000 or sport = :5000 )'`. Reuse healthy project services; never kill an unidentified process. Existing `node_modules` and `.env` are normally sufficient.
2. Start missing services with background Bash calls from their directories. Read startup logs: Next.js must report ready and backend must report MongoDB connected.
3. Verify API transport: `curl --fail --max-time 15 'http://localhost:5000/socket.io/?EIO=4&transport=polling'`. Expect HTTP 200 and an Engine.IO handshake, not a successful root 404.
4. Open the client with isolated headless Playwright and inspect the actual screen and console. Google OAuth can reject localhost with an origin error; report separately, do not change OAuth configuration as part of startup.
5. For authenticated layout checks without a test account, intercept browser API requests with synthetic fixtures. Do not bypass server auth, reuse personal browser cookies, create database users, or claim mocked checks prove live login/messages. Delay the list response to measure skeleton and resolved row bounding boxes at desktop and mobile sizes. Reuse `temp/sidebar-layout/` checks if present, after reading them.
6. Keep Next.js dev HMR and nodemon watch running during ordinary source edits; verify the updated UI directly. Do not routinely stop/restart either service. Restart only when startup/config changes require it or a diagnosed process failure needs recovery. If production build is necessary, isolate its output/workspace from active dev `.next/` instead of interrupting the user's app. Report build failures honestly; do not fix unrelated files.

Local-only instructions and fixtures belong in root `AGENTS.md`, `.Codex/`, `specs/`, and `temp/`; verify `git check-ignore -v` before delivery. No commit or push.

Common mistakes: `bach-end` is not `back-end`; root has no npm app; a ready log alone does not verify UI; a static screenshot cannot prove loading geometry remains stable.
