---
name: add-api-endpoint
description: Add or change a REST endpoint, controller, or Mongoose model in ImageLyfe. Use for any backend HTTP work.
---

# Add or change an endpoint

1. Pick the owning service from the model being written (root `AGENTS.md`, Backend services).
2. Add the handler in `controllers/`, logic in `services/`, route in `routes/`. Put it above any `/:id` route. Add `verifyToken` unless it is deliberately public; check that the user owns the resource.
3. New service router only: mount it in `apps/gateway/routes/index.routes.js`.
4. Need another service's function: export it from that service's `index.js`, declare the dependency in `package.json`, respect the dependency table.
5. Caching: if the data appears in a cached read, call the matching `invalidate{Feed,Story,User,Notification}Caches()` after the write. Cached reads use `getOrSetCache` and `sendJsonWithEtag` (`packages/common/utils/responseCache.js`).
6. Notifications: `createNotification({ user, type, fromUser, post, comment })` from `@imagelyfe/notification`.
7. Posts, stories, comments: handle virtual IDs (skill `virtual-content`).
8. Web side: add the call in `apps/web/src/services/` with `apiFetch`, add types, invalidate the SWR key with `invalidateSWR(prefix)` (`utils/fastCache.ts`).
9. Add a test under `tests/<area>/`, then run skill `verify-change`.
