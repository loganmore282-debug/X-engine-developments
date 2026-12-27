import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

export const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(' ');
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const daysLeft = (iso: string | null | undefined) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : 0);
export const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const usd = (n: number) => `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)}`;
export const shortTx = (t: string) => (t.length > 16 ? `${t.slice(0, 6)}…${t.slice(-6)}` : t);

// "$120 per year" is built from the plan the server sends; nothing about the price or length is written into the page.
export function periodWords(days: number): string {
  if (days >= 360 && days <= 370) return 'per year';
  if (days >= 28 && days <= 31) return 'per month';
  if (days === 7) return 'per week';
  if (days >= 88 && days <= 93) return 'per 3 months';
  if (days >= 178 && days <= 186) return 'per 6 months';
  return `for ${days} days`;
}
export const isYearly = (days: number) => days >= 360 && days <= 370;
export const lengthWords = (days: number) => (isYearly(days) ? 'one year' : days % 30 === 0 && days >= 60 ? `${days / 30} months` : days === 30 ? 'one month' : `${days} days`);

export function useCopy() {
  const [done, setDone] = useState('');
  const timer = useRef<number>();
  const copy = useCallback(async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch { /* nothing more to try */ } t.remove();
    }
    setDone(label); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setDone(''), 1800);
  }, []);
  return { copied: done, copy };
}
export function useNow(everyMs = 1000, on = true) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { if (!on) return; const t = window.setInterval(() => setN(Date.now()), everyMs); return () => window.clearInterval(t); }, [everyMs, on]);
  return n;
}
export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

// Support details exactly as the admin saved them. Anything empty, or still a placeholder (example.com addresses, numbers with too few digits), counts as "not set",
// so the site never shows a dead contact. `any` is false when there is nothing to show; opening hours alone never count as a way to reach us.
export interface SupportInfo { whatsapp: { href: string; text: string } | null; email: { href: string; text: string } | null; phone: { href: string; text: string } | null; hours: string; any: boolean; first: { href: string; label: string } | null }
export function supportOf(s: { phone?: string; whatsapp?: string; email?: string; hours?: string } | undefined | null): SupportInfo {
  const digits = (v: string) => v.replace(/\D/g, '');
  const wa = (s?.whatsapp || '').trim(); const em = (s?.email || '').trim(); const ph = (s?.phone || '').trim();
  const whatsapp = digits(wa).length >= 8 ? { href: `https://wa.me/${digits(wa)}`, text: wa } : null;
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) && !/@(example|test|localhost)(\.|$)/i.test(em) ? { href: `mailto:${em}`, text: em } : null;
  const phone = digits(ph).length >= 6 ? { href: `tel:${ph.replace(/[^\d+]/g, '')}`, text: ph } : null;
  const any = !!(whatsapp || email || phone);
  return { whatsapp, email, phone, hours: any ? (s?.hours || '').trim() : '', any, first: whatsapp ? { href: whatsapp.href, label: 'WhatsApp support' } : email ? { href: email.href, label: email.text } : phone ? { href: phone.href, label: phone.text } : null };
}

// A guard against double taps: while one call is still running, a second call is ignored. It works at once (a ref, not state), so even two clicks in the same instant send one request.
export function useLock() {
  const on = useRef(false);
  return useCallback(async (fn: () => Promise<void>) => { if (on.current) return; on.current = true; try { await fn(); } finally { on.current = false; } }, []);
}
