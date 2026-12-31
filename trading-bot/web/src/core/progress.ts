// What the network is doing right now, for the thin top bar and the status banner. api() reports here; nothing else writes.
//  pending  = calls in flight that the user is waiting for (background refreshes are "quiet" and do not count)
//  retrying = GET calls waiting to try again after a 429 / 5xx / dropped connection (the "busy, retrying" banner)
//  failing  = the last call could not reach the server at all (with navigator.onLine this drives the offline banner)
import { createStore } from './store';

export interface NetState { pending: number; retrying: number; failing: boolean; online: boolean }
export const net = createStore<NetState>({ pending: 0, retrying: 0, failing: false, online: typeof navigator === 'undefined' ? true : navigator.onLine });

export const workStart = () => net.set((s) => ({ ...s, pending: s.pending + 1 }));
export const workEnd = () => net.set((s) => ({ ...s, pending: Math.max(0, s.pending - 1) }));
export const retryStart = () => net.set((s) => ({ ...s, retrying: s.retrying + 1 }));
export const retryEnd = () => net.set((s) => ({ ...s, retrying: Math.max(0, s.retrying - 1) }));
export const reachable = (ok: boolean) => net.set((s) => (s.failing === !ok ? s : { ...s, failing: !ok }));

// Calls made inside withQuiet() are background refreshes: the top bar stays still for them.
let quiet = false;
export const isQuiet = () => quiet;
export function withQuiet<T>(on: boolean, fn: () => T): T { const was = quiet; quiet = on; try { return fn(); } finally { quiet = was; } }

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => net.set((s) => ({ ...s, online: true, failing: false })));
  window.addEventListener('offline', () => net.set((s) => ({ ...s, online: false })));
}
