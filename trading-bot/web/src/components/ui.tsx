// Small building blocks shared by the newer screens (Profile, Security, Support, Notifications). Classes are prefixed x- and live in app2.css.
import { useSyncExternalStore, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { goBack } from '../core/route';
import { useT } from '../core/i18n';
import { cx } from '../core/util';

export function PageTitle({ title, back, aside }: { title: string; back?: string; aside?: ReactNode }) {
  const t = useT();
  return (
    <header className="x-ph">
      {back && <button type="button" className="x-back" onClick={() => goBack(back)} aria-label={t('Back')}><Icon name="arrowLeft" size={22} /></button>}
      <h1>{title}</h1>
      {aside && <div className="x-ph-aside">{aside}</div>}
    </header>
  );
}

// A grouped card: a small heading, then rows. Thin lines only between the rows inside it.
export function Group({ title, children, className, id }: { title?: string; children: ReactNode; className?: string; id?: string }) {
  return <section className={cx('x-grp', className)} aria-labelledby={title ? `${id || 'g'}-t` : undefined}>{title && <h2 className="x-grp-t" id={`${id || 'g'}-t`}>{title}</h2>}<div className="x-grp-b">{children}</div></section>;
}

export type Tone = 'accent' | 'ok' | 'warn' | 'bad' | 'muted';
// One row with a line icon, a title and a second line; a link, a button or plain. `count` shows how many are waiting. Icons are one colour everywhere (modern.css).
export function LRow({ icon, tone = 'accent', title, sub, end, href, onClick, dot, count = 0, external, current }: { icon: IconName; tone?: Tone; title: ReactNode; sub?: ReactNode; end?: ReactNode; href?: string; onClick?: () => void; dot?: boolean; count?: number; external?: boolean; current?: boolean }) {
  const body = (
    <>
      <span className={cx('x-ic', tone)} aria-hidden="true"><Icon name={icon} size={24} />{dot ? <i className="x-ic-dot" /> : null}</span>
      <span className="x-lt"><b>{title}</b>{sub ? <small>{sub}</small> : null}</span>
      <span className="x-lend">{end}{count > 0 && <em className="x-cnt">{count > 99 ? '99+' : count}</em>}{(href || onClick) && !end ? <Icon name="arrow" size={16} className="x-chev" /> : null}</span>
    </>
  );
  if (href) return <a className="x-lr" href={href} {...(external ? { target: '_blank', rel: 'noreferrer noopener' } : {})} aria-current={current ? 'page' : undefined}>{body}</a>;
  if (onClick) return <button type="button" className="x-lr" onClick={onClick}>{body}</button>;
  return <div className="x-lr static">{body}</div>;
}

export function Switch({ checked, onChange, label, desc, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="x-sw" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="x-lt"><b>{label}</b>{desc && <small>{desc}</small>}</span>
      <span className={cx('x-sw-t', checked && 'on')} aria-hidden="true"><i /></span>
    </button>
  );
}

export function EmptyBlock({ icon, title, text, action }: { icon: IconName; title: string; text?: string; action?: ReactNode }) {
  return <div className="x-empty"><span className="x-empty-ic"><Icon name={icon} size={22} /></span><b>{title}</b>{text && <p>{text}</p>}{action}</div>;
}
export function ErrorBlock({ text, onRetry }: { text: string; onRetry: () => void }) {
  const t = useT();
  return <div className="x-err" role="alert"><Icon name="warn" size={20} /><p>{text}</p><button type="button" className="btn" onClick={onRetry}><Icon name="refresh" size={16} />{t('Try again')}</button></div>;
}
// True while the screen matches a media query (for example the computer layout). Used where something must not exist at all on a phone.
export function useMedia(q: string): boolean {
  return useSyncExternalStore((f) => { const m = window.matchMedia(q); m.addEventListener?.('change', f); return () => m.removeEventListener?.('change', f); }, () => window.matchMedia(q).matches, () => false);
}
