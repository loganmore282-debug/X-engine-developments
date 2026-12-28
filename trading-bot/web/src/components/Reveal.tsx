import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx, reducedMotion } from '../core/util';

// Fades a block in once when it scrolls into view (opacity + transform only; shown at once for reduced motion).
export function Reveal({ children, delay = 0, className = '', as: Tag = 'div' }: { children: ReactNode; delay?: number; className?: string; as?: 'div' | 'li' | 'section' }) {
  const ref = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(() => reducedMotion() || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (shown || !ref.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setShown(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [shown]);
  const T = Tag as any;
  return <T ref={ref} className={cx('reveal', shown && 'in', className)} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>{children}</T>;
}
