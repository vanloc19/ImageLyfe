/**
 * One shared <audio> for photo-post music, so the feed and the post detail view hand the same track
 * over without restarting it. Each visible post claims the player; the detail view outranks the feed.
 */
type Claim = { url: string; priority: number };

const claims: Claim[] = [];
const positions = new Map<string, number>();
const blockedListeners = new Set<(blocked: boolean) => void>();
let audio: HTMLAudioElement | null = null;
let loadedUrl = "";

const setBlocked = (blocked: boolean) => blockedListeners.forEach((listener) => listener(blocked));

function load(url: string) {
  if (!audio) {
    audio = new Audio();
    audio.loop = true;
  }
  if (loadedUrl !== url) {
    if (loadedUrl) positions.set(loadedUrl, audio.currentTime);
    audio.src = url;
    audio.currentTime = positions.get(url) ?? 0;
    loadedUrl = url;
  }
  return audio;
}

function play(url: string) {
  const player = load(url);
  if (!player.paused) return setBlocked(false);
  player.play().then(
    () => {
      setBlocked(false);
      listen(false);
    },
    (error: { name?: string }) => {
      // AbortError only means a newer pause or track change won the race.
      if (error?.name !== "NotAllowedError") return;
      setBlocked(true);
      listen(true);
    },
  );
}

const current = () => claims.reduce<Claim | undefined>((top, claim) => (!top || claim.priority >= top.priority ? claim : top), undefined);

function sync() {
  const claim = current();
  if (claim) play(claim.url);
  else {
    audio?.pause();
    listen(false);
  }
}

// Browsers refuse sound until the visitor touches the page (e.g. after a reload): retry on that touch.
function retry(event: Event) {
  // The speaker button handles its own taps.
  if ((event.target as Element | null)?.closest?.("[data-music-toggle]")) return;
  sync();
}

function listen(on: boolean) {
  if (typeof window === "undefined") return;
  const method = on ? "addEventListener" : "removeEventListener";
  window[method]("pointerup", retry, true);
  window[method]("keydown", retry, true);
}

/** Returns the release function. The switch is deferred so a hand-over in one render never pauses. */
export function claimMusic(url: string, priority = 0) {
  const claim = { url, priority };
  claims.push(claim);
  queueMicrotask(sync);
  return () => {
    claims.splice(claims.indexOf(claim), 1);
    queueMicrotask(sync);
  };
}

/** Call from a click handler: some browsers only allow the first play() inside the gesture. */
export const unlockMusic = (url: string) => play(url);

export function subscribeMusicBlocked(listener: (blocked: boolean) => void) {
  blockedListeners.add(listener);
  return () => {
    blockedListeners.delete(listener);
  };
}
