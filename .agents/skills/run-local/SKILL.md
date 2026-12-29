---
name: run-local
description: Use when starting the ImageLyfe web app or gateway, checking local service health, or smoke-testing the UI in a browser.
---

# Run locally

| Service | Command (repo root) | URL |
| --- | --- | --- |
| Gateway | `npm run server -w apps/gateway` | `http://localhost:5000` |
| Web | `npm run dev -w apps/web` | `http://localhost:3000` |

`npm run dev` starts both.

1. Check `ss -ltnp '( sport = :3000 or sport = :5000 )'`. Reuse healthy project services; never kill an unidentified process.
2. Check env files exist: `apps/gateway/.env`, `apps/web/.env.local`. Web needs `BACKEND_ORIGIN=http://localhost:5000` and `NEXT_PUBLIC_SOCKET_URL=http://localhost:5000`. **Without `BACKEND_ORIGIN`, `/api/*` goes to the production gateway.** Keys: `docs/development.md`. Do not print values, reinstall or reseed by default.
3. Start missing services in the background and read their logs: Next reports ready; the gateway logs `Kết nối MongoDB thành công`.
4. `curl --fail --max-time 15 http://localhost:5000/health` returns `{"status":"ok",...}`.
5. Open the client in an isolated headless Playwright context and inspect the screen and console. A login screen does not prove authenticated views work.
6. Google OAuth may reject localhost; report it separately and leave OAuth config alone.

Without a test account, mock browser requests (fixtures in `verify-loading-layout`) and say the result is mocked. Never reuse personal browser cookies, bypass server auth or create database users.
