import type { Socket } from 'socket.io-client';

export type CallWindowSession = { directCallId: string; peerId: string } | { callId: string };
export const CALL_WINDOW_OPENED = 'call:window-opened';

export function isMobileCallClient(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return mobileUa || (coarsePointer && window.innerWidth <= 900);
}

/**
 * Open the call UI in a separate browser tab on mobile (no popup geometry string so iOS/Android
 * open a real switchable tab, letting users keep browsing in another tab while talking) and a
 * Messenger-sized popup window on desktop.
 */
export function openCallWindow(
  url = 'about:blank',
  desktopWindowName = 'CallWindow',
  browser: Pick<Window, 'open'> = window
): Window | null {
  if (isMobileCallClient()) {
    return browser.open(url, '_blank');
  }
  return browser.open(url, desktopWindowName, 'width=1100,height=760,resizable=yes');
}

export function callWindowId(session: CallWindowSession) {
  return 'directCallId' in session ? session.directCallId : session.callId;
}

// Runs in the persistent provider, never in a conversation's mount lifecycle.
export function watchCallWindow(child: Window, id: string, complete: (closed: boolean) => void) {
  let finished = false;
  const dispose = () => { window.removeEventListener('message', receive); window.clearInterval(timer); };
  const finish = (closed: boolean) => {
    if (finished) return;
    finished = true; dispose(); complete(closed);
  };
  const receive = (event: MessageEvent) => {
    if (event.origin === window.location.origin && event.source === child && event.data?.type === 'call:complete' && event.data.id === id) finish(false);
  };
  const timer = window.setInterval(() => { if (child.closed) finish(true); }, 500);
  window.addEventListener('message', receive);
  return dispose;
}

export function announceCallWindow(child: Window, session: CallWindowSession) {
  const detail = { child, session };
  window.dispatchEvent(new CustomEvent(CALL_WINDOW_OPENED, { detail }));
  // A promotion opens its group popup from the direct popup; transfer ownership
  // to the original same-origin provider before the direct popup is closed.
  try {
    if (window.location.pathname === '/call-modal' && window.opener?.location.origin === window.location.origin) {
      window.opener.dispatchEvent(new CustomEvent(CALL_WINDOW_OPENED, { detail }));
    }
  } catch { /* A detached opener does not prevent local resource cleanup. */ }
}

export function notifyCallComplete(id: string) {
  try {
    const opener = window.opener;
    opener?.postMessage({ type: 'call:complete', id }, window.location.origin);
    if (opener?.opener && opener.opener !== window) opener.opener.postMessage({ type: 'call:complete', id }, window.location.origin);
  } catch { /* Closed opener. */ }
}

export function callAck<T extends { ok: boolean; message?: string }>(socket: Socket, event: string, payload: object): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(10000).emit(event, payload, (timeout: Error | null, result: T) => {
      if (timeout || !result?.ok) reject(new Error(result?.message || 'Không thể kết nối cuộc gọi. Vui lòng thử lại.'));
      else resolve(result);
    });
  });
}

// Own only resources acquired by this call; late permissions cannot revive it.
export class CallResources {
  closed = false;
  private streams = new Set<MediaStream>();
  private peers = new Set<RTCPeerConnection>();
  private cleanups: (() => void)[] = [];
  ownStream(stream: MediaStream) {
    if (this.closed) { stream.getTracks().forEach(track => track.stop()); return false; }
    this.streams.add(stream); return true;
  }
  ownPeer(peer: RTCPeerConnection) {
    if (this.closed) { peer.close(); return false; }
    this.peers.add(peer); return true;
  }
  onDispose(cleanup: () => void) {
    if (this.closed) cleanup(); else this.cleanups.push(cleanup);
  }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.cleanups.splice(0).forEach(cleanup => cleanup());
    for (const peer of this.peers) {
      peer.onicecandidate = null; peer.ontrack = null;
      peer.onconnectionstatechange = null; peer.oniceconnectionstatechange = null; peer.onnegotiationneeded = null;
      peer.close();
    }
    for (const track of new Set([...this.streams].flatMap(stream => stream.getTracks()))) track.stop();
    this.peers.clear(); this.streams.clear();
  }
}
