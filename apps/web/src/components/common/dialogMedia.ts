import { acquireVideoModalLock, releaseVideoModalLock, isVideoModalLocked } from './videoPlayerCoordinator';
import { isActiveCallMediaLocked } from '@/utils/callMediaLock';
import { isSharedVideoStandby, isStoryVideoStandby, pauseStandby } from '@/utils/iosVideoPool';

// Include portals and nested dialogs, but leave detached encoders and call streams alone.
const selector = '[role="dialog"], [role="alertdialog"], dialog[open], [data-story-modal-root="true"], [data-reels-overlay="true"]';
export function observeDialogs() {
  const held = new Map<HTMLMediaElement, { preload: string; source: string; playing: boolean; muted: boolean }>();
  let stack: Element[] = [];
  let locked = false;
  const block = (el: HTMLMediaElement) => {
    const top = stack.at(-1);
    if (!top || el.srcObject || el.dataset.callMedia === 'true' || top.contains(el)) return false;
    // The Reels overlay and Story prepare one parked video outside their portal.
    if (top.matches('[data-reels-overlay]') && el.paused && el.muted && isSharedVideoStandby(el)) return false;
    // Story also prepares its audio there.
    if (top.matches('[data-story-modal-root]')) {
      if (el.paused && el.muted && isStoryVideoStandby(el)) return false;
      if (el instanceof HTMLAudioElement && (el.dataset.storySrc || (el.paused && el.dataset.preloadSrc))) return false;
    }
    return true;
  };
  const remember = (el: HTMLMediaElement) => {
    if (!block(el) || held.has(el)) return;
    // Feed players restore themselves through the coordinator, including manual pause and visibility.
    const managed = !el.dataset.modalPlayer && (el.dataset.managedPlayer || el.dataset.poolOwner);
    held.set(el, {
      preload: el.preload, source: el.currentSrc || el.src, muted: el.muted,
      playing: !managed && !el.paused && !el.ended,
    });
  };
  const pause = (el: HTMLMediaElement) => {
    if (!block(el)) return;
    remember(el);
    if (!el.paused) el.pause();
    if (el.preload !== 'none') el.preload = 'none';
  };
  const sync = () => {
    const next = Array.from(document.querySelectorAll(selector)).filter(el => el.getClientRects().length && !el.closest('[hidden],[aria-hidden="true"]'));
    stack = [...stack.filter(el => next.includes(el)), ...next.filter(el => !stack.includes(el))];
    const top = stack.at(-1);
    const dialog = !!top && !top.matches('[data-reels-overlay],[data-story-modal-root]');
    pauseStandby(dialog);
    if (top) {
      const media = document.querySelectorAll<HTMLMediaElement>('audio,video');
      media.forEach(remember);
      if (dialog && !locked && !isVideoModalLocked()) { locked = true; acquireVideoModalLock(); }
      media.forEach(pause);
    }
    const resume: HTMLMediaElement[] = [];
    for (const [el, state] of held) {
      if (el.isConnected && block(el)) continue;
      held.delete(el);
      el.preload = state.preload as HTMLMediaElement['preload'];
      if (!el.isConnected || state.source !== (el.currentSrc || el.src) || el.srcObject) continue;
      // Promotion keeps the same URL, but the standby's mute no longer applies.
      if (!el.dataset.managedPlayer && !el.dataset.poolOwner && !el.dataset.storySrc) el.muted = state.muted;
      if (state.playing && !el.dataset.userPaused) resume.push(el);
    }
    if (locked && (!top || top.matches('[data-story-modal-root],[data-reels-overlay]'))) { locked = false; releaseVideoModalLock(); }
    if (!document.hidden && !isActiveCallMediaLocked()) {
      for (const tag of ['VIDEO','AUDIO']) {
        const el = resume.find(node => node.tagName === tag);
        if (el && !Array.from(document.querySelectorAll<HTMLMediaElement>(tag)).some(node => !node.paused)) void el.play().catch(() => undefined);
      }
    }
  };
  const onPlay = (event: Event) => { if (event.target instanceof HTMLMediaElement) pause(event.target); };
  const observer = new MutationObserver(records => {
    if (records.some(r => r.type === 'attributes' || [...r.addedNodes,...r.removedNodes].some(n => n instanceof Element && (n.matches(selector + ',video,audio') || n.querySelector(selector + ',video,audio'))))) sync();
  });
  observer.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:['open','role','aria-modal','aria-hidden','hidden','data-reels-overlay','data-story-modal-root']});
  document.addEventListener('play',onPlay,true);
  sync();
  return () => {
    observer.disconnect();
    pauseStandby(false);
    document.removeEventListener('play',onPlay,true);
    for (const [el,state] of held) el.preload = state.preload as HTMLMediaElement['preload'];
    if (locked) releaseVideoModalLock();
  };
}
