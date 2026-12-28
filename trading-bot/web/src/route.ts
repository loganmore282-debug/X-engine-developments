// The signed-in address, kept in the hash: #/home, #/bot, #/mt5, #/plan, #/me, plus the pages inside Profile (#/me/security, #/me/support)
// and #/notifications. Pushing through navigate() marks the history entry as ours, so a "Back" arrow on a page can use the real Back
// (the phone's Back button does the same) and only falls back to the parent page when the page was opened directly.
import { useSyncExternalStore } from 'react';

export type Tab = 'home' | 'bot' | 'mt5' | 'plan' | 'me';
export interface Loc { tab: Tab | null; sub: string; page: 'tab' | 'notifications' }
const TAB_RE = /^#\/(home|bot|mt5|plan|me)(?:\/([a-z]+))?$/;

export function parseHash(h: string = location.hash): Loc {
  if (h === '#/notifications') return { tab: null, sub: '', page: 'notifications' };
  const m = h.match(TAB_RE);
  return { tab: ((m ? m[1] : 'home') as Tab), sub: m && m[2] ? m[2] : '', page: 'tab' };
}

const subs = new Set<() => void>();
const ping = () => subs.forEach((f) => f());
if (typeof window !== 'undefined') { window.addEventListener('hashchange', ping); window.addEventListener('popstate', ping); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash, () => '');

const toTop = () => window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
export function navigate(hash: string, opts: { replace?: boolean } = {}) {
  if (location.hash === hash) { toTop(); return; }
  try { opts.replace ? history.replaceState({ x: 1 }, '', hash) : history.pushState({ x: 1 }, '', hash); } catch { location.hash = hash; }
  ping(); toTop();
}
// Back arrow on a sub page: the real Back when we got here from inside the app, else straight to the parent.
export function goBack(parent: string) {
  if (history.state && (history.state as { x?: number }).x) history.back(); else navigate(parent, { replace: true });
}
