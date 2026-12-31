// Signs the person out after 60 minutes with no pointer, key or touch (this device or any other tab of the site), with a warning 2 minutes before.
// It never signs anyone out while something is holding it (a payment that is waiting for the chain).
import { showToast, dismissToast } from './toast';
import { testHooks } from './testHooks';

export const IDLE_MS = 60 * 60 * 1000; export const WARN_BEFORE_MS = 2 * 60 * 1000;
const SHARED = 'tb_active';                       // last activity time, shared by all tabs (not secret)
const holds = new Set<string>();
export function holdIdle(id: string) { holds.add(id); }
export function releaseIdle(id: string) { holds.delete(id); }

interface Handlers { onExpire: () => void; texts: () => { warn: string; stay: string } }
let stop: (() => void) | null = null;

export function startIdle(h: Handlers): () => void {
  stop?.();
  const t = testHooks();
  const idle = Math.min(IDLE_MS, t.idleMs || IDLE_MS); const warnAt = Math.max(0, idle - Math.min(WARN_BEFORE_MS, t.warnMs || WARN_BEFORE_MS));
  let last = Date.now(), lastWrite = 0, warned = false, done = false;
  const touch = () => {
    const n = Date.now(); if (n - last < 500) return; last = n;
    if (warned) { warned = false; dismissToast('idle'); }
    if (n - lastWrite > 15000) { lastWrite = n; try { localStorage.setItem(SHARED, String(n)); } catch { /* private mode */ } }
  };
  const ev: Array<[string, boolean]> = [['pointerdown', true], ['pointermove', true], ['keydown', true], ['touchstart', true], ['wheel', true], ['scroll', true]];
  ev.forEach(([n, c]) => window.addEventListener(n, touch, { passive: true, capture: c }));
  try { localStorage.setItem(SHARED, String(last)); } catch { /* private mode */ }
  const tick = () => {
    if (done) return;
    let seen = last; try { const o = Number(localStorage.getItem(SHARED)); if (o > seen && o <= Date.now()) seen = o; } catch { /* nothing */ }   // activity in another tab counts
    if (holds.size) { last = Date.now(); warned = false; dismissToast('idle'); return; }   // a payment is waiting: counts as activity, so a fresh 60 minutes starts when it ends
    const gone = Date.now() - seen;
    if (gone >= idle) { done = true; dismissToast('idle'); h.onExpire(); return; }
    if (gone >= warnAt && !warned) { warned = true; const tx = h.texts(); showToast({ id: 'idle', text: tx.warn, tone: 'warn', ttl: 0, action: { label: tx.stay, run: () => { last = 0; touch(); } } }); }
  };
  const timer = window.setInterval(tick, 1000);
  const vis = () => { if (document.visibilityState === 'visible') tick(); };
  document.addEventListener('visibilitychange', vis);
  stop = () => { done = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', vis); ev.forEach(([n, c]) => window.removeEventListener(n, touch, { capture: c } as EventListenerOptions)); dismissToast('idle'); stop = null; };
  return stop;
}
