// A panel that slides up on a phone and sits in the middle on a computer. The native dialog keeps the focus inside and closes on Escape.
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../core/i18n';
import { cx } from '../core/util';
import { Icon } from './Icon';

let open = 0;   // how many sheets are open: the page behind must not scroll
export function Sheet({ title, onClose, children, className }: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  const t = useT(); const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (d && !d.open) d.showModal();
    if (++open === 1) document.documentElement.style.overflow = 'hidden';
    return () => { if (--open === 0) document.documentElement.style.overflow = ''; };
  }, []);
  return createPortal(
    <dialog ref={ref} className={cx('h-sheet', className)} aria-labelledby="sheet-h" data-noswipe onClose={(e) => { if (e.target === ref.current) onClose(); }} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="h-sheet-in">
        <header><div id="sheet-h" role="heading" aria-level={2} className="sheet-t">{title}</div><button type="button" className="sheet-x" onClick={() => ref.current?.close()} aria-label={t('Close')}><Icon name="cross" size={20} /></button></header>
        {children}
      </div>
    </dialog>, document.body);
}
