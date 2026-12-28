// A button that keeps exactly its size while it works: the label stays in place (hidden) and the spinner sits on top of it.
import type { ButtonHTMLAttributes } from 'react';
import { useT } from '../core/i18n';
import { cx } from '../core/util';

export function Btn({ busy, disabled, className, base = 'btn', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; base?: 'btn' | 'x-textbtn' }) {
  const t = useT();
  return (
    <button {...rest} className={cx(base, className, busy && 'is-busy')} disabled={busy || disabled} aria-busy={busy || undefined}>
      <span className="btn-l">{children}</span>
      {busy && <span className="btn-w"><span className="spin" aria-hidden="true" /><span className="sr-only">{t('Please wait')}</span></span>}
    </button>
  );
}
