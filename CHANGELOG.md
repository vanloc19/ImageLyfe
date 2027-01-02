# Changelog

All notable changes to ImageLyfe, built from the repository git history.

## Unreleased

### Suggestions
- Suggested accounts now list nearby people first, ahead of verified or popular accounts that are farther away.
- Approximate location no longer shows an exact distance for nearby accounts.
- Read the visitor's IP from the forwarded chain so location is not taken from the proxy server.

### Account recovery
- Stop classifying stored accounts as demo users solely by email or matching persona name; preserve their IDs and stored profile content.
- Do not overwrite existing account avatars or verification badges through demo seeding.

### Profile tabs
- The Saved tab only appears on your own profile.
- Profile tab skeletons show only when loading is slow, with four tiles on desktop.
- Fix the Saved tab requesting the saved list in an endless loop.

### Reels, feed and music
- iPhone: opening a Home video in Reels hands the playing video over without pausing or seeking it, so picture and sound no longer drop until the clip loops.
- iPhone: try to fix the picture freezing while sound keeps playing after opening a Reel from the feed.
- iPhone: retry a Reel that stops by itself right after opening from the feed, muted if iOS refuses sound.
- Mobile Reels: the back arrow stays visible; the title and "+" fade faster, and only from the fourth Reel on.
- Show wide videos whole in Reels with edge glows instead of cropping them.
- Opening a Home video in Reels and going back continues playback from where it was.
- Home comment box shows your avatar, with emoji and post sharing one slot.
- The music library loads page by page and is searched on the server, including Vietnamese text without accents.
- Demo posts show larger like and comment counts.

### Composers
- Full emoji picker with Vietnamese search in chat, comments, notes and post captions.
- Send file attachments from chat.
- Center the text and icons in the chat composer.
- Emoji picker: Instagram-style layout, stays open for multiple picks, and no longer pauses the video behind it.
- Desktop Reels: comments keep the video playing, follow the active Reel while scrolling, and no longer clip the emoji picker.

### Post menu
- Edit caption, hide like count, turn comments off, share, copy link, embed, about, block and report now work.
- Remove the doubled line above Cancel.

### Mobile web parity
- Tapping an Explore post on mobile opens a full-screen vertical viewer.
- Swiping between tabs shows a preview of the destination tab, warmed from cached data.
- Fix landscape videos jumping from small to full size in Story, Highlight and Reels.
- Hide the hairline of the next Reel that could show at the bottom edge.

### Story viewer
- Stories that take too long to load now end in a retry prompt instead of an endless spinner; hovering a post or profile avatar with a mouse loads them ahead of the click.

### Shared uploads and mobile composer
- Upload directly to ImageKit and R2 through one persistent browser queue, with interrupted-transfer recovery, private chat delivery and duplicate-publication protection.
- Show background post progress on the profile, keep Messenger media pending inline, and share success/error feedback across upload and account operations.
- Preserve original video audio, allow Reel segments up to three minutes, and keep the mobile Post/Story editor full-height with an inline grid of selected media.
- Watch gateway workspace dependencies in development so controller and model changes reload automatically.

### Mobile playback
- Toggle sound immediately when tapping the speaker button on touch screens; the volume slider now opens only on mouse hover.
- Stop carousels at the first and last item instead of dragging past the edge.
- Keep sound on iPhone when swiping to a video inside a Home carousel by reusing the gesture-authorized player.
- Keep the gesture-authorized player on iPhone across Reel, Home overlay and Story transitions while preloading the next clip.
- Restore Reel playback after reversing a swipe, align interrupted touch snaps and keep Reel and Story posters until the first frame is presented.
- Keep Story video fit stable when returning to a slide (its poster no longer overrides the video size), and improve the tablet portrait layout.
- Keep bounded video preloading without whole-video Blob caching. Retain gesture-owned native media on WebKit and support vertical Reel swipes without native snap prediction.
- Stabilize mobile Reel sizing and swipe settling, cancel stale comment-close scroll corrections, and keep the mute button reachable without moving when its slider opens.
- Preserve original and separate-track audio across mobile Reel navigation, including reverse swipes and Home overlays, while keeping browser-policy mute separate from user mute and respecting playback locks.
- Start audio on confirmed Reels and Story swipes before the transition finishes. Keep passing clips silent and respect mute, manual pause and call interruptions.
- Reuse prepared video across Home, carousels, posts and Highlights, and resume the correct clip after closing comments.

### Same-origin API proxy
- Web REST/auth calls now use relative `/api/*` backed by a Next.js rewrite to server-only `BACKEND_ORIGIN` (Render fallback), so the gateway domain no longer appears in the Google OAuth flow or normal browser API traffic.
- Google OAuth callback moved to `GOOGLE_CALLBACK_URL` (production default `https://imagelyfe.vercel.app/api/auth/google/callback`); auth cookies use `SameSite=Lax` without a hardcoded domain and trust proxy stays enabled.
- Socket.IO (`NEXT_PUBLIC_SOCKET_URL`) and large uploads (`NEXT_PUBLIC_UPLOAD_URL`) keep their direct gateway path and remain documented as intentional backend-origin exposure.

### Repository layout and tooling
- Split every service under `services/*` into `controllers/`, `routes/`, `services/` and `sockets/`; `index.js` stays at the service root with unchanged public API.
- Grouped root `tests/` by service (`chat`, `user`, `media`, `common`, `web`, `scripts`) with the same test count.
- Added root project files: `.editorconfig`, `.gitattributes`, `.nvmrc`, `.dockerignore`, `.husky/pre-commit`, `.github/workflows/ci.yml`, `build.sh`, `docker/web.Dockerfile`, `docker/gateway.Dockerfile` (with ffmpeg), `docker-compose.yml`, `ARCHITECTURE.md`, `docs/development.md`, `docs/deploy.md`, MIT `LICENSE`, and service screenshots under `docs/images/`.
- Added Husky `pre-commit` running `npm run check`; root `prepare` script uses `husky || true`.

## 2026-12-24

### Added
- Monorepo refactor: npm workspaces with `apps/web`, `apps/gateway`, `services/{auth,user,social,chat,notification,media}`, `packages/{db,common}` and root `tests/`.
- Architecture check script (`scripts/check-architecture.mjs`, `npm run check`).
- Media storage migration from Cloudinary to ImageKit (images, 3 pools) and Cloudflare R2 (video/audio, 3 pools), including private R2 delivery, backfill tooling (`scripts/backfillCloudinaryMedia.js`, `npm run backfill:media`) and `render.yaml` env vars.
- Mobile UI polish: full-viewport upload modal, always-visible crop grid, larger mobile typography and navigation (PR #15).

### Fixed
- Restored R2 video playback and virtual media posters/avatars (PR #14).
- Stopped lingering Reels audio during fast scroll (PR #9).
- Removed dark ambient shadow and adjusted mobile Story/Reels transitions (PR #10, reverted in PR #11).

## 2026-12-23

### Fixed
- Synced Story progress with playback and switched authors without waiting for metadata (PR #8).

## 2026-12-22

### Added
- Unlimited groups/calls with LiveKit SFU, user ranking, paginated search/notifications, smart voice DSP and image ambient glow (PR #3).

### Fixed
- Preserved auth sessions across access/refresh token rotation and multi-tab races (PR #1).
- Voice noise-gate DSP, Opus DTX and anti-howl guard for calls.
- Eliminated iOS Reels/Story video startup lag (PR #2), rebuilt iOS Reels/Story video continuity with a persistent video and native scroll-snap Story pager (PR #5).
- Restored feed framing, call anti-howling/media lock/mobile tab, and removed link-preview localStorage (PR #4).
- Polished mobile story, profile and notification loading UX (PR #6); made mobile Story pager navigation instant (PR #7).

## 2026-12-18

### Fixed
- Scoped unread tab alerts to the tab session, cleared tab alert on reload and restored incoming message/call alerts.

## 2026-12-16

### Added
- Strengthened ImageLyfe brand SEO, structured data and visible guest landing content.
- Aligned frontend architecture with Next.js boilerplate and polished PWA/cache.
- Kept mobile bottom sidebar fixed on scroll in iOS standalone PWA mode.

## 2026-12-12

### Added
- ImageLyfe SEO, multi-account switcher, post tagging and GeoIP/device tracking.

## 2026-12-10

### Added
- Rebrand to ImageLyfe, light/system theme, SEO/OG and Reels 3D glow.
- Upgraded Story carousel, large-screen Sidebar/Reels, Messenger link previews and Reels autoplay.

### Fixed
- Portaled Create Post modal outside the mobile sidebar stacking context.

## 2026-12-09

### Added
- iOS shared video pool, media prefetching, SWR caching, randomized feeds and instant profile navigation.
- Hardened auth with HttpOnly refresh rotation, RAM access tokens, encrypted media gateway, obfuscated CSS modules, media copy protection and env-only URLs.

### Fixed
- Public SSR SEO for root/posts/reels and guest interaction guards.
- iOS video auto-unmute, mobile initial frame sizing, Story audio stop on swipe and Story video transitions.
- Stopped pooled video leak on slide switch; added AddStory skeleton and avatar cache.
- Polished media upload, feed deduplication, messaging stories, Reels restore and large-screen responsive UI.
- Mobile Reels scroll-snap, full-height cover poster, SiderBar flash, mini Messenger empty chats, mobile comments, Explore navigation and call UI fixes.

## 2026-12-07

### Added
- Tab alert audio notifications and favicon updates.

### Changed
- Upgraded Next.js to 15.3.9 and React to 19.0.9 for CVE-2025-66478.
- Rebranded SEO metadata and auth screens.

### Fixed
- Public SSR SEO, desktop Story layout, mobile feed scroll and video call UI fixes.

## 2026-12-06

### Added
- Imported client and server into a single repository.
