// The signed-in address, kept in the hash: #/home, #/charts, #/bot, #/history, #/me (the account), plus the pages inside the account (#/mt5, #/me/plan, #/me/security, #/me/support)
// and #/notifications, #/terms, #/privacy, #/cookies, #/about. Pushing through navigate() marks the history entry as ours, so a "Back" arrow on a page can use the real Back
// (the phone's Back button does the same) and only falls back to the parent page when the page was opened directly.
// This file also remembers how far each page was scrolled: Back returns to that spot, going forward starts at the top.
import { useSyncExternalStore } from 'react';

export type Tab = 'home' | 'charts' | 'bot' | 'history' | 'me';
export const TAB_ORDER: Tab[] = ['home', 'charts', 'bot', 'history', 'me'];
export interface Loc { tab: Tab | null; sub: string; page: 'tab' | 'notifications' }
const TAB_RE = /^#\/(home|charts|bot|history|me)(?:\/([a-z]+))?$/;

export function parseHash(full: string = location.hash): Loc {
  const h = full.split('?')[0];   // #/charts?pair=EURUSD
  if (h === '#/plan') return { tab: 'me', sub: 'plan', page: 'tab' };   // the old Plan address
  if (h === '#/mt5') return { tab: 'me', sub: 'mt5', page: 'tab' };   // the MT5 link: reached from Home, Bot and Account
  if (h === '#/notifications') return { tab: null, sub: '', page: 'notifications' };
  const legal = h.match(/^#\/(terms|privacy|cookies|about)$/); if (legal) return { tab: 'me', sub: legal[1], page: 'tab' };   // public addresses, drawn inside the account when signed in
  const m = h.match(TAB_RE);
  return { tab: ((m ? m[1] : 'home') as Tab), sub: m && m[2] ? m[2] : '', page: 'tab' };
}
// One word per screen, used for the page transition and for remembering the scroll position.
export const viewKey = (l: Loc) => (l.page === 'notifications' ? 'notifications' : l.sub ? `${l.tab}/${l.sub}` : (l.tab as string));
// Left-to-right position of a screen: tabs 0-4, a page inside a tab sits just after its tab, notifications after everything.
export const viewRank = (l: Loc) => (l.page === 'notifications' ? 9 : TAB_ORDER.indexOf(l.tab as Tab) + (l.sub ? 0.5 : 0));

/** The pair a link asks the chart to show, once: the address goes back to normal. */
export function takePair(): string | null { const m = location.hash.match(/^#\/charts\?pair=([^&]{1,30})$/); if (!m) return null; history.replaceState(history.state, '', '#/charts'); return decodeURIComponent(m[1]); }

export type NavKind = 'init' | 'push' | 'pop';
let kind: NavKind = 'init';
let activeKey = viewKey(parseHash());
const scrollPos = new Map<string, number>();
let pending: number | null = null;       // where the screen that is about to appear should start (null = top)
try { const saved = JSON.parse(sessionStorage.getItem('tb_scroll') || '{}') as Record<string, number>; Object.entries(saved).forEach(([k, v]) => { if (typeof v === 'number') scrollPos.set(k, v); }); const nav = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type; if (nav === 'reload' || nav === 'back_forward') pending = scrollPos.get(activeKey) ?? null; } catch { /* nothing saved */ }

const subs = new Set<() => void>();
const ping = () => subs.forEach((f) => f());
if (typeof window !== 'undefined') {
  try { history.scrollRestoration = 'manual'; } catch { /* old browser */ }   // we put the page back ourselves, after its content has loaded
  const onPop = () => { kind = 'pop'; activeKey = viewKey(parseHash()); pending = scrollPos.get(activeKey) ?? null; ping(); };
  window.addEventListener('hashchange', onPop); window.addEventListener('popstate', onPop);
  let raf = 0;
  window.addEventListener('scroll', () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; scrollPos.set(activeKey, window.scrollY); }); }, { passive: true });
  window.addEventListener('pagehide', () => { try { sessionStorage.setItem('tb_scroll', JSON.stringify(Object.fromEntries(scrollPos))); } catch { /* nothing */ } });
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash, () => '');
export const navKind = () => kind;
// Taken once by the screen that has just appeared: the saved scroll position (only after Back), then forgotten.
export function takeScroll(): number | null { const p = pending; pending = null; return p && p > 0 ? p : null; }

const toTop = (smooth = false) => window.scrollTo({ top: 0, left: 0, behavior: (smooth ? 'smooth' : 'instant') as ScrollBehavior });
export function navigate(hash: string, opts: { replace?: boolean } = {}) {
  if (location.hash === hash) { toTop(true); return; }
  scrollPos.set(activeKey, window.scrollY);
  try { opts.replace ? history.replaceState({ x: 1 }, '', hash) : history.pushState({ x: 1 }, '', hash); } catch { location.hash = hash; }
  kind = 'push'; activeKey = viewKey(parseHash()); pending = null;
  ping(); toTop();
}
// Back arrow on a sub page: the real Back when we got here from inside the app, else straight to the parent.
export function goBack(parent: string) {
  if (history.state && (history.state as { x?: number }).x) history.back(); else navigate(parent, { replace: true });
}
