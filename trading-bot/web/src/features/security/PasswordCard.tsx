// Change password. The answer carries a NEW token: this device keeps it, every other device is signed out.
import { useId, useState, type FormEvent } from 'react';
import { api, setToken } from '../../core/api';
import { Icon } from '../../components/Icon';
import { LRow } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import { fmtDate } from '../../core/util';
import { useT } from '../../core/i18n';
import { useLock } from '../../core/util';
import { Field, PwInput, bytes } from './shared';

export function PasswordRow({ changedAt }: { changedAt?: string | null }) {
  const t = useT(); const [open, setOpen] = useState(false);
  return <><LRow icon="lock" tone="accent" title={t('Password')} sub={changedAt ? t('Changed {date}', { date: fmtDate(changedAt) }) : t('Not changed since you joined')} onClick={() => setOpen(true)} />{open && <Sheet title={t('Change password')} onClose={() => setOpen(false)}><PasswordForm onClose={() => setOpen(false)} /></Sheet>}</>;
}
function PasswordForm({ onClose }: { onClose: () => void }) {
  const t = useT(); const uid = useId(); const lock = useLock();
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [again, setAgain] = useState('');
  const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState(false);
  const e: Record<string, string> = {};
  if (!cur) e.cur = t('Enter your current password.');
  if (next.length < 6) e.next = t('Use at least 6 characters.'); else if (bytes(next) > 72) e.next = t('That password is too long. Use at most 72 characters.'); else if (next === cur) e.next = t('Choose a password different from the current one.');
  if (again !== next) e.again = t('The two passwords do not match.');
  const show = (k: string) => (tried ? e[k] : undefined);
  const submit = async (ev: FormEvent) => {
    ev.preventDefault(); setErr(''); setOk(false); setTried(true);
    if (Object.keys(e).length) { document.querySelector<HTMLElement>('.x-pwform .has-err input')?.focus(); return; }
    await lock(async () => {
      setBusy(true);
      try {
        // The answer carries a NEW token: this device keeps it, every other device is signed out.
        const r = await api<{ token: string }>('/me/password', { current: cur, next }, true, true);
        setToken(r.token); setCur(''); setNext(''); setAgain(''); setTried(false); setOk(true);
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    });
  };
  return (
      <form className="x-pwform" onSubmit={submit} noValidate>
        <Field id={`${uid}-c`} label={t('Current password')} error={show('cur')}><PwInput id={`${uid}-c`} value={cur} onChange={setCur} auto="current-password" invalid={!!show('cur')} describedBy={show('cur') ? `${uid}-c-err` : undefined} /></Field>
        <Field id={`${uid}-n`} label={t('New password')} error={show('next')} hint={t('At least 6 characters. Longer is stronger.')}><PwInput id={`${uid}-n`} value={next} onChange={setNext} auto="new-password" invalid={!!show('next')} describedBy={show('next') ? `${uid}-n-err` : `${uid}-n-hint`} /></Field>
        <Field id={`${uid}-a`} label={t('Repeat the new password')} error={show('again')}><PwInput id={`${uid}-a`} value={again} onChange={setAgain} auto="new-password" invalid={!!show('again')} describedBy={show('again') ? `${uid}-a-err` : undefined} /></Field>
        {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
        {ok && <div className="note info" role="status"><Icon name="check" size={18} />{t('Password changed. Other devices were signed out, and you stay signed in here.')}</div>}
        {ok ? <button type="button" className="btn wide lg" onClick={onClose}>{t('Done')}</button> : <button className="btn primary wide lg" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Change password')}</button>}
      </form>
  );
}
