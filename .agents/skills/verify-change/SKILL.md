---
name: verify-change
description: Verify an ImageLyfe change before saying it is done or committing.
---

# Verify

```bash
npm run check
npm test
npm run check:types -w apps/web    # if web changed
npm run lint -w apps/web           # if web changed
npm run build                      # if web changed
```
One file: `node --test tests/chat/group.test.js`.

- Tests need no real database; they stub model methods. Follow that pattern and import via `@imagelyfe/<name>`.
- `tests/web/` asserts on source text. If one fails after a refactor, confirm behavior is preserved before updating the assertion; do not delete it.
- If `next dev` is running, build into another folder: `NEXT_DIST_DIR=.next-verify npm run build`. Afterwards delete `apps/web/.next-verify` and check `git diff apps/web/tsconfig.json`; Next may add the folder there.
- The build downloads Google Fonts. Offline failure there is environmental; report it as not verified.
- UI, socket and auth changes need a manual check in the browser. Say so if you could not do it.
- Report exactly what ran and what did not.
