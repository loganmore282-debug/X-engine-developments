import { useCallback, useEffect, useRef, useState } from 'react';
import { useLang, useT } from '../core/i18n';
import { cx } from '../core/util';
import { Icon } from './Icon';

// The list of languages, as a menu under a header button or as plain radio rows (Profile).
function Options({ onPick, inline }: { onPick?: () => void; inline?: boolean }) {
  const { lang: cur, languages, set } = useLang(); const t = useT();
  return (
    <div className={cx('x-langlist', inline && 'inline')} role={inline ? 'radiogroup' : 'menu'} aria-label={t('Language')}>
      {languages.map((l) => (
        <button key={l.code} type="button" role={inline ? 'radio' : 'menuitemradio'} aria-checked={cur === l.code} lang={l.code} dir={l.rtl ? 'rtl' : 'ltr'} className={cx('x-langopt', cur === l.code && 'on')} onClick={() => { set(l.code); onPick?.(); }}>
          <span className="x-lang-n"><b>{l.native}</b>{l.native !== l.name && <small>{l.name}</small>}</span>
          {cur === l.code && <Icon name="check" size={18} />}
        </button>
      ))}
    </div>
  );
}
export function LanguageList({ onPick }: { onPick?: () => void }) { const { enabled } = useLang(); return enabled ? <Options inline onPick={onPick} /> : null; }

export function LanguagePicker() {
  const t = useT(); const { enabled, current, lang: cur } = useLang();
  const [open, setOpen] = useState(false); const wrap = useRef<HTMLDivElement>(null); const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback((back: boolean) => { setOpen(false); if (back) btn.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(true); };
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key);
    wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open, close]);
  if (!enabled) return null;
  return (
    <div className="x-pop-wrap" ref={wrap}>
      <button ref={btn} type="button" className="x-hbtn" aria-label={`${t('Language')}: ${current ? current.native : cur}`} aria-haspopup="menu" aria-expanded={open} title={t('Language')} onClick={() => setOpen(!open)}>
        <Icon name="globe" size={20} /><em aria-hidden="true">{cur.toUpperCase()}</em>
      </button>
      {open && <div className="x-pop" role="presentation"><Options onPick={() => close(true)} /></div>}
    </div>
  );
}
