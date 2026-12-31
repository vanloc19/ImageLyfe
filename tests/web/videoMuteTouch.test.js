import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const player = fs.readFileSync(new URL('../../apps/web/src/components/common/VideoPlayer.tsx', import.meta.url), 'utf8');

test('touch taps never open the volume slider; only a real mouse hover does', () => {
  assert.doesNotMatch(player, /onMouseEnter=\{allowVolumeSlider/);
  assert.match(player, /onPointerEnter=\{[\s\S]{0,160}pointerType === "mouse"[\s\S]{0,60}openVolumeSlider\(\)/);
  assert.match(player, /onPointerLeave=\{[\s\S]{0,160}pointerType === "mouse"[\s\S]{0,60}scheduleCloseVolumeSlider\(\)/);
});

test('the tap that lifts a policy mute never toggles sound back off', () => {
  assert.match(player, /const justUnlocked = Date\.now\(\) - lastPolicyUnlockAtRef\.current < 450;/);
  assert.match(player, /const nextMuted = justUnlocked \? false : !isMutedState;/);
});

test('a slide that stops playing shows its poster in the same render', () => {
  assert.match(player, /expectsPoster && \(!posterDismissed \|\| !isVideoFrameVisible\)/);
});
