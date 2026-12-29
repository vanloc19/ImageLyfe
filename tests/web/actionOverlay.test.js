import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const root = new URL("../../apps/web/src/", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8").catch((error) => {
  if (error.code === "ENOENT") return "";
  throw error;
});

const [overlay, helper, report, account, postModal, coordinator, prefetch, pool, player] = await Promise.all([
  read("components/common/LoadingOverlay.tsx"),
  read("components/common/ActionOverlay.tsx"),
  read("components/navigation/ReportProblemModal.tsx"),
  read("components/setting/AccountContent.tsx"),
  read("components/post/PostModal.tsx"),
  read("components/common/videoPlayerCoordinator.ts"),
  read("utils/mediaPrefetch.ts"),
  read("utils/iosVideoPool.ts"),
  read("components/common/VideoPlayer.tsx"),
]);

test("LoadingOverlay keeps its existing upload API while supporting shared operations", () => {
  assert.match(overlay, /status\?: "uploading" \| "success" \| "error" \| null/);
  assert.match(overlay, /export interface LoadingOverlayProps/);
  assert.match(overlay, /label\?: string/);
});

test("ActionOverlay offers one common lifecycle API with no added controls", () => {
  assert.match(helper, /export (?:default )?function ActionOverlay/);
  assert.match(helper, /acquireVideoModalLock/);
  assert.match(helper, /releaseVideoModalLock/);
  assert.doesNotMatch(helper, /suspendMediaPrefetch/); // The coordinator owns the suspension.
  assert.match(helper, /LoadingOverlayProps/);
  assert.match(helper, /LoadingOverlay/);
  assert.doesNotMatch(helper, /<button/);
});

test("report success and failure use the shared gradient operation UI", () => {
  assert.match(report, /<ActionOverlay/);
  assert.match(report, /status="success"/);
  assert.match(report, /status="error"/);
});

test("profile save success and failure use the shared gradient operation UI", () => {
  assert.match(account, /<ActionOverlay/);
  assert.match(account, /status="success"/);
  assert.match(account, /status="error"/);
});

test("post deletion exposes pending, success, and error through the shared operation UI", () => {
  assert.match(postModal, /<ActionOverlay/);
  assert.match(postModal, /status="uploading"/);
  assert.match(postModal, /status="success"/);
  assert.match(postModal, /status="error"/);
});

test("nested modal and operation locks pause prefetch and resume only at final release", () => {
  assert.match(coordinator, /suspendMediaPrefetch/);
  assert.match(coordinator, /pumpMediaPrefetch/);
  assert.match(coordinator, /modalLockCount === 0/);
  assert.match(prefetch, /export function suspendMediaPrefetch/);
  assert.match(prefetch, /prefetchSuspensionCount/);
  assert.match(pool, /pauseAllPoolVideos/);
  assert.match(pool, /clearStandby\(feedPool\)/);
  assert.match(pool, /clearStandby\(storyPool\)/);
  assert.match(coordinator, /video\.srcObject/);
  assert.match(player, /data-managed-player/);
  assert.match(player, /subscribeModalLock/);
  assert.match(player, /modalPausedByLock/);
  assert.match(player, /const mayResume = wasPlayingBeforeModalLock &&[\s\S]*?!userPausedRef\.current &&[\s\S]*?!isActiveCallMediaLocked\(\);\s*if \(mayResume\) attemptPlay\(video\)/);
  assert.match(coordinator, /firstLock/);
  assert.match(coordinator, /wasLocked && !isLocked/);
});
