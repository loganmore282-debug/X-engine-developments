// Pieces shared by the security cards: the labelled field, the password box with Show/Hide, and the shape of /me/security.
import { useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { useT } from '../../core/i18n';
import { cx } from '../../core/util';

export interface SecEvent { at: string; ok: boolean; kind: string; ip: string; device: string }
export interface SecInfo { events: SecEvent[]; activeDevice: { since: string; lastSeenAt: string; device: string; ipMasked: string } | null; twoFactor: { enabled: boolean }; passwordChangedAt: string | null }

export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return <div className={cx('field', error && 'has-err')}><label htmlFor={id}>{label}</label>{children}{error ? <p className="field-err" id={`${id}-err`} role="alert"><Icon name="warn" size={15} />{error}</p> : hint ? <p className="hint" id={`${id}-hint`}>{hint}</p> : null}</div>;
}
export function PwInput({ id, value, onChange, auto, invalid, describedBy }: { id: string; value: string; onChange: (v: string) => void; auto: string; invalid?: boolean; describedBy?: string }) {
  const t = useT(); const [show, setShow] = useState(false);
  return (
    <span className="pw">
      <input id={id} type={show ? 'text' : 'password'} autoComplete={auto} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} aria-describedby={describedBy} />
      <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? t('Hide password') : t('Show password')}><Icon name={show ? 'eyeOff' : 'eye'} size={20} /></button>
    </span>
  );
}
export const bytes = (s: string) => new TextEncoder().encode(s).length;
export const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
