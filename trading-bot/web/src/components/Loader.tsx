// The Pip Pilot loader: the compass from the logo. The ring turns and the needle swings and settles on its heading, over and over.
// The same drawing sits in index.html, so it is on the screen before any code has arrived.
import { useEffect, useState, type ReactNode } from 'react';

export function Compass({ size = 72 }: { size?: number }) {
  return (
    <svg className="compass" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle className="c-track" cx="32" cy="32" r="28" /><circle className="c-arc" cx="32" cy="32" r="28" /><circle className="c-dots" cx="32" cy="32" r="22" />
      <g className="c-needle"><path className="c-n1" d="M32 13L23.5 44 32 38.8Z" /><path className="c-n2" d="M32 13L40.5 44 32 38.8Z" /></g>
    </svg>
  );
}
// Fills the page while its code or data is on the way.
export function PageLoader({ label = 'Loading' }: { label?: string }) { return <div className="pg-load" role="status" aria-label={label}><Compass /></div>; }
// The whole screen, at the start.
export function Splash({ children }: { children?: ReactNode }) { return <div className="splash" role="status" aria-label="Loading"><Compass size={84} />{children}</div>; }
// The first time a tab is opened in a visit the compass shows over it for a moment while the page settles behind; it never blocks a tap.
const seen = new Set<string>();
export function markSeen(k: string) { seen.add(k); }
export function FirstOpen({ id }: { id: string }) {
  const [on, setOn] = useState(() => !seen.has(id));
  useEffect(() => { seen.add(id); if (!on) return; const t = window.setTimeout(() => setOn(false), 620); return () => window.clearTimeout(t); }, [id, on]);
  return on ? <div className="veil" aria-hidden="true"><Compass /></div> : null;
}
