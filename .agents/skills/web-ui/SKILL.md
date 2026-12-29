---
name: web-ui
description: Build or fix UI in apps/web: components, SCSS, theming, state, responsive and iOS Safari video behavior.
---

# Web UI work

1. Find the existing component in `components/<feature>/` and extend it; several are very large (`StoryViewer`, `VideoPlayer`, `ReelsView`), so search inside them before reading whole files.
2. Styling: follow the file's approach (SCSS Module or Tailwind v4). Reuse `$ig-*` tokens (`styles/_variables.scss`), mixins such as `flex-center`, `type-body`, `respond(xs|sm|md|lg)`.
3. State: put it where the feature already keeps it (Redux, Zustand, or context). Do not add a second store for the same data.
4. Video and audio: go through `components/common/videoPlayerCoordinator.ts` and `utils/iosVideoPool.ts`. A new raw `<video>` breaks one-at-a-time playback and iOS audio unlock.
5. Body scroll lock: `utils/bodyScrollLock.ts`.
6. Check mobile width and desktop; iOS Safari is a first-class target.
7. Before renaming anything, search `tests/web/` for the file name.
8. Run skill `verify-change`.
