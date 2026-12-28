// Moving around the five tabs: put the scroll back after Back, swipe sideways between tabs on a phone, and download a tab's code before it is tapped.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { takeScroll } from './route';

// After a screen appears: if we came here with Back, scroll to where the person was (waiting for the page's content to be tall enough).
export function useScrollRestore(key: string) {
  useLayoutEffect(() => {
    const target = takeScroll(); if (target === null) return;
    let frames = 0, stop = false;
    const user = () => { stop = true; };
    window.addEventListener('wheel', user, { passive: true, once: true }); window.addEventListener('touchstart', user, { passive: true, once: true });
    const step = () => {
      if (stop) return;
      window.scrollTo({ top: target, left: 0, behavior: 'instant' as ScrollBehavior });
      if (Math.abs(window.scrollY - target) > 2 && frames++ < 90) requestAnimationFrame(step);   // content (skeleton, then the real page) may still be growing
    };
    step();
    return () => { stop = true; window.removeEventListener('wheel', user); window.removeEventListener('touchstart', user); };
  }, [key]);
}

// Swipe left or right to go to the next or the previous tab. Only on a deliberate horizontal move, never while typing,
// on a chart, or inside something that scrolls sideways itself.
const BLOCK = 'input, textarea, select, [contenteditable], [data-noswipe], canvas, svg.chart, .x-seg, .tbl, pre, code';
function scrollsSideways(el: Element | null): boolean {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 2) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') return true; }
  }
  return false;
}
export function useSwipe(opts: { enabled: boolean; onLeft: () => void; onRight: () => void }) {
  const ref = useRef(opts); ref.current = opts;
  useEffect(() => {
    if (!opts.enabled) return;
    let x0 = 0, y0 = 0, t0 = 0, tracking = false, locked: 'h' | 'v' | null = null;
    const start = (e: TouchEvent) => {
      tracking = false; locked = null; if (e.touches.length !== 1) return;
      const el = e.target instanceof Element ? e.target : null;
      if (!el || el.closest(BLOCK) || scrollsSideways(el)) return;
      const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); tracking = true;
    };
    const move = (e: TouchEvent) => {
      if (!tracking || locked === 'v') return; const t = e.touches[0]; const dx = t.clientX - x0, dy = t.clientY - y0;
      if (!locked && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) locked = Math.abs(dx) > Math.abs(dy) * 1.6 ? 'h' : 'v';
    };
    const end = (e: TouchEvent) => {
      if (!tracking || locked !== 'h') { tracking = false; return; } tracking = false;
      const t = e.changedTouches[0]; const dx = t.clientX - x0; const dy = t.clientY - y0;
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - t0 > 800) return;
      if (window.getSelection()?.toString()) return;   // a text selection drag is not a swipe
      dx < 0 ? ref.current.onLeft() : ref.current.onRight();
    };
    document.addEventListener('touchstart', start, { passive: true }); document.addEventListener('touchmove', move, { passive: true });
    document.addEventListener('touchend', end, { passive: true }); document.addEventListener('touchcancel', () => { tracking = false; }, { passive: true });
    return () => { document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end); };
  }, [opts.enabled]);
}
