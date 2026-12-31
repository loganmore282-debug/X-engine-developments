// A thin bar at the top edge that moves while the app waits for the server (driven by the in-flight counter in core/progress).
// It appears only after 150 ms, so quick answers do not flash it, and finishes with a short fade.
import { useEffect, useState } from 'react';
import { net } from '../core/progress';

export function TopProgress() {
  const { pending } = net.use(); const [phase, setPhase] = useState<'idle' | 'on' | 'done'>('idle');
  useEffect(() => {
    if (pending > 0) { const t = window.setTimeout(() => setPhase('on'), 150); return () => window.clearTimeout(t); }
    setPhase((p) => (p === 'on' ? 'done' : 'idle'));
    const t = window.setTimeout(() => setPhase('idle'), 450); return () => window.clearTimeout(t);
  }, [pending]);
  return <div className={`topbar ${phase}`} role="presentation" aria-hidden="true"><i /></div>;
}
