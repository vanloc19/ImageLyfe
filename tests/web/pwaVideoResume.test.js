import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const player = readFileSync(
  new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url),
  'utf8',
);

test('iOS Home Screen app restarts the active video after returning to foreground', () => {
  assert.match(player, /import \{ isIOSStandalonePwa \} from "@\/components\/common\/IOSDetector"/);
  const effect = player.match(/if \(!autoPlay \|\| !isIOSStandalonePwa\(\)\) return;[\s\S]*?\}, \[autoPlay, attemptPlay, getActiveVideo\]\);/)?.[0];
  assert.ok(effect, 'resume effect exists');
  assert.match(effect, /userPausedRef\.current \|\| video\.dataset\.userPaused\) return/);
  assert.match(effect, /else if \(!video\.paused\) video\.pause\(\);\s*attemptPlay\(video\)/);
  assert.match(effect, /removeEventListener\("visibilitychange"/);
});
