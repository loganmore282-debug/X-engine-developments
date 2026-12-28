// Light / dark theme. The choice is saved on this device ("light", "dark" or "system" = follow the phone). Changing it spreads from the tapped spot as a circle, where the browser supports it.
import { useEffect, useState } from 'react';
import { reducedMotion } from './util';

export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'tb_theme';
const mq = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);
export const getPref = (): ThemePref => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; } };
export const resolve = (p: ThemePref): 'light' | 'dark' => (p === 'system' ? (mq()?.matches ? 'dark' : 'light') : p);
export const current = (): 'light' | 'dark' => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function paint(t: 'light' | 'dark') {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0A0D12' : '#F3F5F9');
  window.dispatchEvent(new CustomEvent('tb:theme', { detail: t }));
}

type VT = { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
export function setPref(pref: ThemePref, origin?: { x: number; y: number }) {
  try { if (pref === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref); } catch { /* private mode: the choice just will not be remembered */ }
  const next = resolve(pref);
  if (next === current()) return;
  const doc = document as Document & VT;
  const root = document.documentElement;
  if (doc.startViewTransition && !reducedMotion()) {
    const x = origin ? origin.x : window.innerWidth / 2; const y = origin ? origin.y : 0;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const t = doc.startViewTransition(() => paint(next));
    t.ready.then(() => {
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(0.22, 0.7, 0.2, 1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(() => {});
    return;
  }
  if (reducedMotion()) { paint(next); return; }
  root.classList.add('theme-fade'); paint(next); window.setTimeout(() => root.classList.remove('theme-fade'), 450);
}

export function useTheme() {
  const [pref, setP] = useState<ThemePref>(getPref); const [theme, setT] = useState<'light' | 'dark'>(current);
  useEffect(() => {
    const on = (e: Event) => setT((e as CustomEvent<'light' | 'dark'>).detail);
    const follow = () => { if (getPref() === 'system') { paint(resolve('system')); } };
    window.addEventListener('tb:theme', on); const m = mq(); m?.addEventListener?.('change', follow);
    return () => { window.removeEventListener('tb:theme', on); m?.removeEventListener?.('change', follow); };
  }, []);
  return { pref, theme, set: (p: ThemePref, origin?: { x: number; y: number }) => { setP(p); setPref(p, origin); } };
}
