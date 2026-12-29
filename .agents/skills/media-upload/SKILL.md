---
name: media-upload
description: Work on image, video or audio uploads, storage pools, media URLs or playback sources.
---

# Media

- Images go to ImageKit, video and audio to Cloudflare R2; 3 pools each, filled in order with quota guards.
- Use `uploadImage` / `uploadVideo` / `uploadAudio` / `uploadMultipleFiles` from `@imagelyfe/media`. They return `{ secure_url, publicId, provider, storageKey }`; store provider and storageKey.
- HTTP uploads use the `upload` multer middleware from `@imagelyfe/media` (writes to `temp/`, 100 MB cap).
- R2 objects may be served by `GET /api/media/r2/:pool/*key`.
- Web: upload to `getUploadApiBaseUrl()`; render URLs through `utils/mediaUrl.ts`.
- `publicId` and `storageKey` fields are stripped from responses by design.
- Old Cloudinary URLs still exist in data; do not assume one provider.
- Env keys: `docs/development.md`. Tests: `tests/media/`.
