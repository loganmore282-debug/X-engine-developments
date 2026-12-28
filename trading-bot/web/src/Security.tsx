// Profile > Security: change password, two-factor sign-in with an authenticator app, recent sign-ins, sign out everywhere.
import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { api, setToken } from './api';
import { Icon } from './components/Icon';
import { useT } from './i18n';
import { agoT } from './Notifications';
import { ErrorBlock, Group, LRow, PageTitle, Skeleton } from './ui';
import { cx, useCopy, useLock } from './util';

interface SecEvent { at: string; ok: boolean; kind: string; ip: string; device: string }
interface SecInfo { events: SecEvent[]; activeDevice: { since: string; lastSeenAt: string; device: string; ipMasked: string } | null; twoFactor: { enabled: boolean }; passwordChangedAt: string | null }

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return <div className={cx('field', error && 'has-err')}><label htmlFor={id}>{label}</label>{children}{error ? <p className="field-err" id={`${id}-err`} role="alert"><Icon name="warn" size={15} />{error}</p> : hint ? <p className="hint" id={`${id}-hint`}>{hint}</p> : null}</div>;
}
function PwInput({ id, value, onChange, auto, invalid, describedBy }: { id: string; value: string; onChange: (v: string) => void; auto: string; invalid?: boolean; describedBy?: string }) {
  const t = useT(); const [show, setShow] = useState(false);
  return (
    <span className="pw">
      <input id={id} type={show ? 'text' : 'password'} autoComplete={auto} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} aria-describedby={describedBy} />
      <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? t('Hide password') : t('Show password')}>{show ? t('Hide') : t('Show')}</button>
    </span>
  );
}
const bytes = (s: string) => new TextEncoder().encode(s).length;
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

function PasswordCard() {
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
    <Group title={t('Password')} id="sec-pw">
      <form className="x-pwform" onSubmit={submit} noValidate>
        <Field id={`${uid}-c`} label={t('Current password')} error={show('cur')}><PwInput id={`${uid}-c`} value={cur} onChange={setCur} auto="current-password" invalid={!!show('cur')} describedBy={show('cur') ? `${uid}-c-err` : undefined} /></Field>
        <Field id={`${uid}-n`} label={t('New password')} error={show('next')} hint={t('At least 6 characters. Longer is stronger.')}><PwInput id={`${uid}-n`} value={next} onChange={setNext} auto="new-password" invalid={!!show('next')} describedBy={show('next') ? `${uid}-n-err` : `${uid}-n-hint`} /></Field>
        <Field id={`${uid}-a`} label={t('Repeat the new password')} error={show('again')}><PwInput id={`${uid}-a`} value={again} onChange={setAgain} auto="new-password" invalid={!!show('again')} describedBy={show('again') ? `${uid}-a-err` : undefined} /></Field>
        {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
        {ok && <div className="note info" role="status"><Icon name="check" size={18} />{t('Password changed. Other devices were signed out, and you stay signed in here.')}</div>}
        <button className="btn primary" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Change password')}</button>
      </form>
    </Group>
  );
}

interface Setup { secret: string; otpauthUrl: string }
function TwoFactorCard({ info, reload }: { info: SecInfo; reload: () => void }) {
  const t = useT(); const uid = useId(); const lock = useLock(); const { copied, copy } = useCopy();
  const on = info.twoFactor.enabled;
  const [setup, setSetup] = useState<Setup | null>(null); const [qr, setQr] = useState(''); const [code, setCode] = useState(''); const [pw, setPw] = useState('');
  const [off, setOff] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState('');
  useEffect(() => { // the QR picture is drawn here in the browser; the secret never goes to another service
    if (!setup) { setQr(''); return; } let alive = true;
    import('qrcode').then((m) => m.toDataURL(setup.otpauthUrl, { width: 208, margin: 1, errorCorrectionLevel: 'M' })).then((u) => { if (alive) setQr(u); }).catch(() => { if (alive) setQr(''); });
    return () => { alive = false; };
  }, [setup]);
  const reset = () => { setSetup(null); setCode(''); setPw(''); setOff(false); setErr(''); };
  const begin = () => lock(async () => { setBusy(true); setErr(''); setDone(''); try { setSetup(await api<Setup>('/me/2fa/setup', {})); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } });
  const enable = (ev: FormEvent) => { ev.preventDefault(); if (code.length !== 6) { setErr(t('Enter the 6 digits from your authenticator app.')); return; } lock(async () => { setBusy(true); setErr(''); try { await api('/me/2fa/enable', { code }, true, true); reset(); setDone(t('Two-factor sign-in is on.')); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }); };
  const disable = (ev: FormEvent) => { ev.preventDefault(); if (!pw) { setErr(t('Enter your password.')); return; } if (code.length !== 6) { setErr(t('Enter the 6 digits from your authenticator app.')); return; } lock(async () => { setBusy(true); setErr(''); try { await api('/me/2fa/disable', { password: pw, code }, true, true); reset(); setDone(t('Two-factor sign-in is off.')); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }); };
  const grouped = setup ? setup.secret.replace(/(.{4})/g, '$1 ').trim() : '';
  return (
    <Group title={t('Two-factor sign-in')} id="sec-2fa">
      <div className="x-twof-top">
        <span className={cx('x-ic', on ? 'ok' : 'muted')} aria-hidden="true"><Icon name="key" size={20} /></span>
        <span className="x-lt"><b>{t('Authenticator app')}</b><small>{on ? t('On. A code is needed to sign in.') : t('Off. Add a code from an app for extra safety.')}</small></span>
        <span className={cx('state', on ? 'ok' : 'idle')}><i className="dot" aria-hidden="true" />{on ? t('On') : t('Off')}</span>
      </div>
      {done && <div className="note info" role="status"><Icon name="check" size={18} />{done}</div>}
      {!on && !setup && <button type="button" className="btn primary" onClick={begin} disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Set up two-factor')}</button>}
      {!on && setup && (
        <form className="x-setup" onSubmit={enable} noValidate>
          <ol className="x-steps">
            <li><b>{t('Scan this code')}</b><span>{t('Open an authenticator app (Google Authenticator, Authy, Microsoft Authenticator) and scan it.')}</span>
              <div className="x-qr">{qr ? <img src={qr} width={208} height={208} alt={t('QR code for your authenticator app')} /> : <span className="shimmer sq" aria-hidden="true" />}</div></li>
            <li><b>{t('Or type the key')}</b><span>{t('Use this if you cannot scan.')}</span>
              <div className="x-secret"><code aria-label={t('Setup key')}>{grouped}</code><button type="button" className="btn sm" onClick={() => copy(setup.secret, 'key')}><Icon name={copied === 'key' ? 'check' : 'copy'} size={16} />{copied === 'key' ? t('Copied') : t('Copy')}</button></div></li>
            <li><b>{t('Enter the code')}</b>
              <Field id={`${uid}-code`} label={t('6-digit code')} error={undefined}><input id={`${uid}-code`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" value={code} onChange={(x) => setCode(digits(x.target.value))} placeholder="123456" /></Field></li>
          </ol>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
          <div className="x-btns"><button className="btn primary" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Turn on')}</button><button type="button" className="btn ghost" onClick={reset} disabled={busy}>{t('Cancel')}</button></div>
        </form>
      )}
      {on && !off && <button type="button" className="btn" onClick={() => { setOff(true); setDone(''); setErr(''); }}>{t('Turn off two-factor')}</button>}
      {on && off && (
        <form className="x-setup" onSubmit={disable} noValidate>
          <Field id={`${uid}-pw`} label={t('Your password')}><PwInput id={`${uid}-pw`} value={pw} onChange={setPw} auto="current-password" /></Field>
          <Field id={`${uid}-oc`} label={t('6-digit code')} hint={t('A code you already used cannot be used again. Wait for the next one.')}><input id={`${uid}-oc`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" value={code} onChange={(x) => setCode(digits(x.target.value))} placeholder="123456" /></Field>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
          <div className="x-btns"><button className="btn danger" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Turn off')}</button><button type="button" className="btn ghost" onClick={reset} disabled={busy}>{t('Cancel')}</button></div>
        </form>
      )}
      {((on && !off) || (!on && !setup)) && err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
    </Group>
  );
}

const KIND: Record<string, [string, string]> = { login: ['Signed in', 'Wrong password'], register: ['Account created', 'Account created'], login_2fa: ['Signed in with a code', 'Wrong two-factor code'], password: ['Password changed', 'Wrong current password'] };
function Activity({ info }: { info: SecInfo }) {
  const t = useT(); const [all, setAll] = useState(false); const ev = all ? info.events : info.events.slice(0, 6); const a = info.activeDevice;
  return (
    <Group title={t('Devices and activity')} id="sec-act">
      {a && <LRow icon="phoneDevice" tone="ok" title={a.device || t('Unknown device')} sub={`${t('Active since {when}', { when: agoT(t, a.since) })}${a.ipMasked ? ' · ' + a.ipMasked : ''}`} end={<span className="state ok"><i className="dot" aria-hidden="true" />{t('Now')}</span>} />}
      {!info.events.length ? <p className="x-note-s">{t('No sign-ins recorded yet.')}</p> : (
        <ul className="x-events" aria-label={t('Recent sign-ins')}>
          {ev.map((x, i) => { const k = KIND[x.kind] || [x.kind, x.kind]; return (
            <li key={x.at + i}><span className={cx('x-ic', x.ok ? 'muted' : 'bad')} aria-hidden="true"><Icon name={x.ok ? 'check' : 'warn'} size={18} /></span><span className="x-lt"><b>{t(x.ok ? k[0] : k[1])}</b><small>{[x.device || t('Unknown device'), x.ip].filter(Boolean).join(' · ')}</small></span><time className="x-when" dateTime={x.at}>{agoT(t, x.at)}</time></li>
          ); })}
        </ul>
      )}
      {info.events.length > 6 && <button type="button" className="x-textbtn" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all')}</button>}
    </Group>
  );
}

function SignOutAll({ onLogout }: { onLogout: () => void }) {
  const t = useT(); const lock = useLock(); const [ask, setAsk] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const go = () => lock(async () => { setBusy(true); setErr(''); try { await api('/auth/logout-all', {}); onLogout(); } catch (x) { setErr((x as Error).message); setBusy(false); } });
  return (
    <Group title={t('Sign out')} id="sec-out">
      {!ask ? <LRow icon="logout" tone="bad" title={t('Sign out of all devices')} sub={t('Use this if you lost a phone or someone else knows your password.')} onClick={() => setAsk(true)} /> : (
        <div className="x-confirm" role="alertdialog" aria-label={t('Sign out of all devices')}>
          <p><b>{t('Sign out everywhere?')}</b> {t('Every device, including this one, will need your password again.')}</p>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          <div className="x-btns"><button type="button" className="btn danger" onClick={go} disabled={busy}>{busy ? t('Please wait') : t('Sign out everywhere')}</button><button type="button" className="btn ghost" onClick={() => setAsk(false)} disabled={busy}>{t('Cancel')}</button></div>
        </div>
      )}
    </Group>
  );
}

export function SecurityPage({ onLogout }: { onLogout: () => void }) {
  const t = useT(); const [info, setInfo] = useState<SecInfo | null>(null); const [failed, setFailed] = useState(false);
  const load = useCallback(() => { api<SecInfo>('/me/security').then((r) => { setInfo(r); setFailed(false); }).catch(() => setFailed(true)); }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="x-page x-sec">
      <PageTitle title={t('Security')} back="#/me" />
      <div className="x-sec-grid">
        <div className="x-sec-col">
          <PasswordCard />
          {info ? <TwoFactorCard info={info} reload={load} /> : <Group title={t('Two-factor sign-in')}>{failed ? <ErrorBlock text={t('We could not load your security details.')} onRetry={load} /> : <Skeleton rows={1} />}</Group>}
        </div>
        <div className="x-sec-col">
          {info ? <Activity info={info} /> : !failed && <Group title={t('Devices and activity')}><Skeleton rows={3} /></Group>}
          <SignOutAll onLogout={onLogout} />
        </div>
      </div>
    </div>
  );
}
