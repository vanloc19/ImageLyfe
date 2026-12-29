---
name: media-upload
description: Work on image, video or audio uploads, storage pools, media URLs or playback sources.
---

# Media

- Images go to ImageKit, video and audio to Cloudflare R2; 3 pools each, filled in order with quota guards.
- Web: enqueue via `src/upload/engine.ts` with a stable submission ID. Use `apiFetch` for init/complete and publishing metadata only. Never send app credentials to storage.
- Resolve verified assets with `@imagelyfe/media`, store provider and storageKey, attach only published IDs. Private chat uses authorized `/api/media/private/:id` links, never public delivery.
- Multer, `getUploadApiBaseUrl()` and server uploads are rollback paths only. Retain legacy `GET /api/media/r2/:pool/*key` reads; render via `utils/mediaUrl.ts`.
- `publicId` and `storageKey` fields are stripped from responses by design.
- Old Cloudinary URLs still exist in data; do not assume one provider.
- Env keys: `docs/development.md`. Tests: `tests/media/`.
