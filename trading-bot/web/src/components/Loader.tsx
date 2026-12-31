// The Pip Pilot loader: the plane from the logo flies a circuit around three price candles that rise and fall.
// The same drawing sits in index.html, so it is on the screen before any code has arrived.
import { useEffect, useState, type ReactNode } from 'react';

export function Flight({ size = 72 }: { size?: number }) {
  return (
    <svg className="flight" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle className="f-track" cx="32" cy="32" r="26"/><g className="f-c f-c1"><path d="M22.5 27.5v15"/><rect x="19.75" y="31" width="5.5" height="8" rx="1.6"/></g><g className="f-c f-c2"><path d="M32 23.5v17"/><rect x="29.25" y="27" width="5.5" height="10" rx="1.6"/></g><g className="f-c f-c3"><path d="M41.5 20.5v16"/><rect x="38.75" y="24" width="5.5" height="9" rx="1.6"/></g><g className="f-fly"><circle className="f-tail" cx="32" cy="32" r="26"/><circle className="f-trail" cx="32" cy="32" r="26"/><path className="f-plane" transform="translate(32 6) rotate(92) scale(.6)" d="M0-20c2.7 0 4 4.2 4 8.2v5.600L20 4.500v5L4 5.500v8.300l5 3.700v3.600L0 18.600l-9 2.500v-3.600l5-3.700V5.500L-20 9.500v-5L-4-6.200v-5.600c0-4 1.300-8.2 4-8.2z"/></g>
    </svg>
  );
}
// Fills the page while its code or data is on the way.
export function PageLoader({ label = 'Loading' }: { label?: string }) { return <div className="pg-load" role="status" aria-label={label}><Flight /></div>; }
// The whole screen, at the start.
export function Splash({ children }: { children?: ReactNode }) { return <div className="splash" role="status" aria-label="Loading"><Flight size={84} />{children}</div>; }
// The first time a tab is opened in a visit the plane shows over it for a moment while the page settles behind; it never blocks a tap.
const seen = new Set<string>();
export function markSeen(k: string) { seen.add(k); }
export function FirstOpen({ id }: { id: string }) {
  const [on, setOn] = useState(() => !seen.has(id));
  useEffect(() => { seen.add(id); if (!on) return; const t = window.setTimeout(() => setOn(false), 620); return () => window.clearTimeout(t); }, [id, on]);
  return on ? <div className="veil" aria-hidden="true"><Flight /></div> : null;
}
