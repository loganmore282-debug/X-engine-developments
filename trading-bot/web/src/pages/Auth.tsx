import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, setToken } from '../core/api';
import { useT } from '../core/i18n';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { cx, periodWords, supportOf, useLock, usd as money } from '../core/util';
import type { AuthMode, Config, Plan, User } from '../core/types';

const phoneOk = (v: string) => { const d = v.replace(/[^\d]/g, ''); return d.length >= 9 && d.length <= 15 && /^[+\d\s()-]+$/.test(v.trim()); };
function strength(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: '' };
  if (pw.length < 6) return { score: 1, label: 'Too short' };
  let s = 1;
  if (pw.length >= 8) s++;
  if (/[a-z]/i.test(pw) && /\d/.test(pw)) s++;
  if (pw.length >= 10 && (/[^a-z\d]/i.test(pw) || (/[a-z]/.test(pw) && /[A-Z]/.test(pw)))) s++;
  return { score: Math.min(4, s), label: ['', 'Weak', 'Fair', 'Good', 'Strong'][Math.min(4, s)] };
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className={cx('field', error && 'has-err')}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? <p className="field-err" id={`${id}-err`} role="alert"><Icon name="warn" size={15} />{error}</p> : hint ? <p className="hint" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  );
}

// Second step for accounts with two-factor sign-in: the password was right, now the 6-digit code from the authenticator app.
function TwoStep({ challenge, onBack, onDone, onExpired }: { challenge: string; onBack: () => void; onDone: (u: User) => void; onExpired: (msg: string) => void }) {
  const t = useT(); const uid = useId(); const lock = useLock(); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); if (code.length !== 6) { setErr(t('Enter the 6 digits from your authenticator app.')); return; }
    await lock(async () => {
      setBusy(true);
      try { const r = await api<{ token: string; user: User }>('/auth/login/2fa', { challenge, code }, false); setToken(r.token); onDone(r.user); }
      catch (x) {
        const d = x instanceof ApiError ? x.data : null;
        if (x instanceof ApiError && x.status === 401 && d && typeof d.triesLeft !== 'number' && !/code/i.test(x.message)) onExpired(x.message);   // the step timed out or was used up: back to the password
        else setErr(x instanceof ApiError && d && typeof d.triesLeft === 'number' ? `${x.message} ${t('{n} tries left.', { n: d.triesLeft })}` : (x as Error).message);
        setCode('');
      } finally { setBusy(false); }
    });
  };
  return (
    <div className="auth-body fade-swap">
      <h1 className="auth-title">{t('Enter your code')}</h1>
      <p className="sub">{t('Open your authenticator app and type the 6-digit code for this account.')}</p>
      <form onSubmit={submit} noValidate>
        <Field id={`${uid}-code`} label={t('6-digit code')}>
          <input id={`${uid}-code`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" aria-describedby={err ? `${uid}-e` : undefined} />
        </Field>
        {err && <div className="note bad" role="alert" id={`${uid}-e`}><Icon name="warn" size={18} />{err}</div>}
        <button className="btn primary wide lg" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Sign in')}</button>
      </form>
      <p className="switch-line"><button type="button" className="link" onClick={onBack}>{t('Use a different account')}</button></p>
    </div>
  );
}

export function AuthCard({ mode, setMode, cfg, plans = [], flash, onDone }: { mode: AuthMode; setMode: (m: AuthMode) => void; cfg: Config; plans?: Plan[]; flash: string; onDone: (u: User) => void }) {
  const uid = useId();
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [password, setPassword] = useState('');
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null); const [accept, setAccept] = useState(false); const [tried, setTried] = useState(false); const [touched, setTouched] = useState<Record<string, boolean>>({});
  const up = mode === 'up'; const lock = useLock();

  const errors: Record<string, string> = {};
  if (up && name.trim().length < 2) errors.name = 'Please enter your name.';
  if (!phone.trim()) errors.phone = 'Enter your phone number.'; else if (!phoneOk(phone)) errors.phone = 'That does not look like a phone number. Use digits, like 0772 123 456 or +256 772 123 456.';
  if (!password) errors.password = up ? 'Choose a password.' : 'Enter your password.'; else if (up && password.length < 6) errors.password = 'Use at least 6 characters.';
  if (up && !accept) errors.risk = 'Please read and accept the Trading Risk Warning to continue.';
  const showErr = (k: string) => (tried || touched[k] ? errors[k] : undefined);
  const touch = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }));
  const st = strength(password);

  function switchMode(m: AuthMode) { if (m === mode) return; setMode(m); setErr(''); setTried(false); setTouched({}); }
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setTried(true);
    if (Object.keys(errors).length) { const first = document.querySelector<HTMLElement>('.field.has-err input, .risk-accept.has-err input'); first?.focus(); return; }
    await lock(async () => {
      setBusy(true);
      try {
        const r = await api<{ status?: string; token?: string; user?: User; challenge?: string }>(up ? '/auth/register' : '/auth/login', up ? { name: name.trim(), phone, password, acceptRisk: true } : { phone, password }, false);
        if (r.status === '2fa_required' && r.challenge) { setChallenge(r.challenge); return; }
        setToken(r.token as string); onDone(r.user as User);
      } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
    });
  }
  const t = useT(); const help = supportOf(cfg.support);
  const closed = up && !cfg.signupsOpen;
  const plan = plans.find((p) => p.usd > 0); const coins = Array.from(new Set(cfg.cryptoAssets.map((a) => a.coin)));
  const NOTES = ['Your name, phone number and a password', 'Pay the activation fee in crypto', 'We confirm it on the blockchain', 'Link your MT5 account', 'Set your risk and start'];
  return (
    <div className="auth-wrap">
      <aside className="auth-side rise" aria-label={`About ${cfg.brandName}`}>
        <span className="kicker">{up ? 'Step 1 of 5' : 'Welcome back'}</span>
        <p className="auth-side-h">{up ? 'Your account is the first of five steps.' : 'Sign in to pick up where you left off.'}</p>
        <ol className="mini-steps">
          {['Create account', 'Activate', 'Confirmed', 'Connect MT5', 'Run the bot'].map((t, i) => <li key={t} className={i === 0 && up ? 'now' : ''}><span>{i + 1}</span><div><b>{t}</b><small>{NOTES[i]}</small></div></li>)}
        </ol>
        {plan && <dl className="side-facts">
          <div><dt>Activation fee</dt><dd>{money(plan.usd)} {periodWords(plan.days)}{coins.length ? `, paid in ${coins.join(', ')}` : ''}</dd></div>
          <div><dt>Your money</dt><dd>Stays with your broker. We never hold it.</dd></div>
        </dl>}
        <p className="muted small">Trading carries a high risk of loss and no profit is promised.</p>
      </aside>
      <div className="auth rise" style={{ animationDelay: '60ms' }}>
        <div className="auth-brand"><Logo name="" size={60} /><b>{cfg.brandName}</b></div>
        {challenge ? <TwoStep challenge={challenge} onBack={() => { setChallenge(null); setPassword(''); setErr(''); }} onDone={onDone} onExpired={(m) => { setChallenge(null); setPassword(''); setErr(m); }} /> : <>
        <div className="seg" role="group" aria-label="Create account or sign in">
          <button type="button" aria-pressed={up} className={up ? 'on' : ''} onClick={() => switchMode('up')}>Create account</button>
          <button type="button" aria-pressed={!up} className={!up ? 'on' : ''} onClick={() => switchMode('in')}>Sign in</button>
        </div>
        <div key={mode} className="auth-body fade-swap">
          <h1 className="auth-title">{up ? `Welcome to ${cfg.brandName}` : 'Sign in to your account'}</h1>
          <p className="sub">{up ? `Takes about a minute.${plan ? ` Activation is ${money(plan.usd)} ${periodWords(plan.days)}.` : ''}` : ''}</p>
          {flash && !err && <div className="note warn" role="status"><Icon name="info" size={18} />{flash}</div>}
          {closed ? <div className="note bad" role="alert"><Icon name="warn" size={18} />New sign-ups are closed for now. Please try again later.</div> : (
            <form onSubmit={submit} noValidate>
              {up && (
                <Field id={`${uid}-name`} label="Your name" error={showErr('name')}>
                  <input id={`${uid}-name`} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} onBlur={touch('name')} placeholder="Amina Nakato" aria-invalid={!!showErr('name')} aria-describedby={showErr('name') ? `${uid}-name-err` : undefined} />
                </Field>
              )}
              <Field id={`${uid}-phone`} label="Phone number" error={showErr('phone')} hint="With or without the country code.">
                <input id={`${uid}-phone`} inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={touch('phone')} placeholder="+256 772 123 456" aria-invalid={!!showErr('phone')} aria-describedby={showErr('phone') ? `${uid}-phone-err` : `${uid}-phone-hint`} />
              </Field>
              <Field id={`${uid}-pw`} label="Password" error={showErr('password')}>
                <span className="pw">
                  <input id={`${uid}-pw`} type={show ? 'text' : 'password'} autoComplete={up ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} onBlur={touch('password')} aria-invalid={!!showErr('password')} aria-describedby={showErr('password') ? `${uid}-pw-err` : up ? `${uid}-meter` : undefined} />
                  <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
                </span>
                {up && (
                  <div className="meter" id={`${uid}-meter`}>
                    <span className={`bars s${st.score}`} aria-hidden="true"><i /><i /><i /><i /></span>
                    <small>{st.label ? `Strength: ${st.label}` : 'At least 6 characters. Longer is stronger.'}</small>
                  </div>
                )}
              </Field>
              {up && (
                <div className={cx('risk-accept', showErr('risk') && 'has-err')}>
                  <details>
                    <summary>Read the Trading Risk Warning</summary>
                    <p>{cfg.riskWarning?.text || 'Trading carries a high risk of loss. You can lose all the money in your trading account. Past results do not guarantee future results. This is not financial advice and no profit is promised.'}</p>
                  </details>
                  <label className="check">
                    <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} aria-invalid={!!showErr('risk')} aria-describedby={showErr('risk') ? `${uid}-risk-err` : undefined} />
                    <span>I have read and accept the Trading Risk Warning. I understand I can lose money.</span>
                  </label>
                  {showErr('risk') && <p className="field-err" id={`${uid}-risk-err`} role="alert"><Icon name="warn" size={15} />{showErr('risk')}</p>}
                </div>
              )}
              {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
              <button className="btn primary wide lg" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />Please wait</> : up ? 'Create account' : 'Sign in'}</button>
            </form>
          )}
          <p className="switch-line">{up ? 'Already have an account?' : 'New here?'} <button type="button" className="link" onClick={() => switchMode(up ? 'in' : 'up')}>{up ? 'Sign in' : 'Create an account'}</button></p>
        </div>
        </>}
        {help.first && <p className="auth-help">{t('Need help?')} <a href={help.first.href} target="_blank" rel="noreferrer">{help.first.label}</a></p>}
      </div>
    </div>
  );
}
