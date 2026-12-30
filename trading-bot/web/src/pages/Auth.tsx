// Sign in and create account: the first screen a visitor sees. Phone (any country) or email signs in; creating an account asks for both.
import { useId, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { api, ApiError, setToken } from '../core/api';
import { useLang, useT } from '../core/i18n';
import { Icon } from '../components/Icon';
import { LogoMark } from '../components/Logo';
import { PhoneInput } from '../components/PhoneField';
import { countryName, emailOk, guessCountry, phoneProblem, rememberCountry } from '../core/phone';
import { memorize, remember } from '../core/store';
import { LEGAL, LegalSheet, type LegalDoc } from './Legal';
import { cryptoPlans, cx, mobilePlans, periodWords, supportOf, ugx, useLock, usd as money } from '../core/util';
import type { AuthMode, Config, Plan, User } from '../core/types';
import { Btn } from '../components/Btn';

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
      <form className="fl" onSubmit={submit} noValidate>
        <Field id={`${uid}-code`} label={t('6-digit code')}>
          <input id={`${uid}-code`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" aria-describedby={err ? `${uid}-e` : undefined} />
        </Field>
        {err && <div className="note bad" role="alert" id={`${uid}-e`}><Icon name="warn" size={18} />{err}</div>}
        <Btn className="primary wide lg" busy={busy}>{t('Sign in')}</Btn>
      </form>
      <p className="switch-line"><button type="button" className="link" onClick={onBack}>{t('Use a different account')}</button></p>
    </div>
  );
}

type By = 'phone' | 'email';
const STEPS = ['Create account', 'Activate', 'Confirmed', 'Connect MT5', 'Run the bot'];
const NOTES = ['Your name, email, phone and a password', 'Pay the activation fee', 'We check that it arrived', 'Link your own MT5 account', 'Set your risk and start'];

export function AuthCard({ mode, setMode, cfg, plans = [], flash, onDone }: { mode: AuthMode; setMode: (m: AuthMode) => void; cfg: Config; plans?: Plan[]; flash: string; onDone: (u: User) => void }) {
  const uid = useId(); const t = useT(); const lock = useLock(); const { lang } = useLang();
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState(''); const [country, setCountry] = useState(guessCountry); const [password, setPassword] = useState('');
  const [by, setByState] = useState<By>(() => (remember<By>('auth.by', 'phone')));
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [doc, setDoc] = useState<LegalDoc | 'risk' | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null); const [accept, setAccept] = useState(false); const [tried, setTried] = useState(false); const [step, setStep] = useState(1);   // creating an account asks for a little at a time: who you are, then phone and password
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const up = mode === 'up'; const needPhone = up || by === 'phone'; const needEmail = up || by === 'email';

  const errors: Record<string, string> = {};
  if (up && name.trim().length < 2) errors.name = t('Please enter your name.');
  if (needEmail) { if (!email.trim()) errors.email = t('Enter your email address.'); else if (!emailOk(email)) errors.email = t('That does not look like an email address.'); }
  if (needPhone) { const p = phoneProblem(phone, country); if (p) errors.phone = p === 'empty' ? t('Enter your phone number.') : p === 'letters' ? t('Use digits only.') : t('That does not look like a number from {country}. Example: {example}', { country: countryName(country.iso, lang), example: country.example }); }
  if (!password) errors.password = up ? t('Choose a password.') : t('Enter your password.'); else if (up && password.length < 6) errors.password = t('Use at least 6 characters.');
  if (up && !accept) errors.risk = t('Please accept the Trading Risk Warning and the terms to continue.');
  const onStep = !up ? Object.keys(errors) : Object.keys(errors).filter((k) => (step === 1) === (k === 'name' || k === 'email'));
  const showErr = (k: string) => (tried || touched[k] ? errors[k] : undefined);
  const touch = (k: string, v: string) => () => { if (v) setTouched((x) => ({ ...x, [k]: true })); };   // leaving a box that was never filled is not a mistake yet
  const st = strength(password);

  function switchMode(m: AuthMode) { if (m === mode) return; setMode(m); setErr(''); setTried(false); setTouched({}); setStep(1); }
  function setBy(b: By) { setByState(b); memorize('auth.by', b); setErr(''); setTried(false); setTouched({}); }
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setTried(true);
    if (up && step === 1 && !onStep.length) { setStep(2); setTried(false); window.setTimeout(() => document.querySelector<HTMLElement>('.auth input[type=tel]')?.focus(), 0); return; }
    if (onStep.length) { window.setTimeout(() => document.querySelector<HTMLElement>('.field.has-err input, .risk-accept.has-err input')?.focus(), 0); return; }
    await lock(async () => {
      setBusy(true);
      try {
        const who = needPhone ? { phone, country: country.iso } : { email: email.trim() };
        const r = await api<{ status?: string; token?: string; user?: User; challenge?: string }>(up ? '/auth/register' : '/auth/login', up ? { name: name.trim(), email: email.trim(), ...who, password, acceptRisk: true, acceptTerms: true } : { ...who, password }, false);
        if (needPhone) rememberCountry(country.iso);
        if (r.status === '2fa_required' && r.challenge) { setChallenge(r.challenge); return; }
        setToken(r.token as string); onDone(r.user as User);
      } catch (e2) { setErr((e2 as Error).message); if (up && /email/i.test((e2 as Error).message)) setStep(1); } finally { setBusy(false); }
    });
  }
  const help = supportOf(cfg.support); const closed = up && !cfg.signupsOpen; const coin = cryptoPlans(cfg, plans)[0]; const momo = mobilePlans(cfg, plans)[0]; const plan = momo && (!coin || country.iso === 'UG') ? momo : coin;
  const look = (d: LegalDoc | 'risk') => (e: MouseEvent) => { e.preventDefault(); setDoc(d); };
  return (
    <div className="auth-wrap">
      <aside className="auth-side" aria-label={`About ${cfg.brandName}`}>
        <div className="as-top"><LogoMark size={44} /><b>{cfg.brandName}</b></div>
        <p className="auth-side-h">{t('Automated trading on your own MT5 account.')}</p>
        <ol className="mini-steps">{STEPS.map((x, i) => <li key={x} className={i === 0 && up ? 'now' : ''}><span>{i + 1}</span><div><b>{t(x)}</b><small>{t(NOTES[i])}</small></div></li>)}</ol>
        <p className="as-foot">{t('Your money stays with your broker. Trading carries a high risk of loss and no profit is promised.')}</p>
      </aside>
      <div className="auth">
        <div className="auth-brand"><LogoMark size={40} /><b>{cfg.brandName}</b></div>
        {challenge ? <TwoStep challenge={challenge} onBack={() => { setChallenge(null); setPassword(''); setErr(''); }} onDone={onDone} onExpired={(m) => { setChallenge(null); setPassword(''); setErr(m); }} /> : (
          <div key={mode} className="auth-body fade-swap">
            <h1 className="auth-title">{!up ? t('Welcome back') : step === 1 ? t('Create your account') : t('Secure your account')}</h1>
            <p className="sub">{up ? (plan ? t('Free to create. Activation is {price}.', { price: `${plan === momo ? ugx(plan.price) : money(plan.usd)} ${periodWords(plan.days)}` }) : t('It takes about a minute.')) : t('Sign in to follow your trades.')}</p>
            {up && !closed && <div className="steps2" role="img" aria-label={t('Step {n} of {total}', { n: step, total: 2 })}><i className="on" /><i className={cx(step === 2 && 'on')} /></div>}
            {flash && !err && <div className="note warn" role="status"><Icon name="info" size={18} />{flash}</div>}
            {closed ? <div className="note bad" role="alert"><Icon name="warn" size={18} />{t('New sign-ups are closed for now. Please try again later.')}</div> : (
              <form className="fl" onSubmit={submit} noValidate>
                {!up && (
                  <div className="x-seg" role="group" aria-label={t('Sign in with')}>
                    <button type="button" aria-pressed={by === 'phone'} className={cx(by === 'phone' && 'on')} onClick={() => setBy('phone')}>{t('Phone')}</button>
                    <button type="button" aria-pressed={by === 'email'} className={cx(by === 'email' && 'on')} onClick={() => setBy('email')}>{t('Email')}</button>
                  </div>
                )}
                {up && step === 1 && (
                  <Field id={`${uid}-name`} label={t('Full name')} error={showErr('name')}>
                    <input id={`${uid}-name`} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} onBlur={touch('name', name)} placeholder="Amina Nakato" aria-invalid={!!showErr('name')} aria-describedby={showErr('name') ? `${uid}-name-err` : undefined} />
                  </Field>
                )}
                {needEmail && (!up || step === 1) && (
                  <Field id={`${uid}-email`} label={t('Email')} error={showErr('email')}>
                    <input id={`${uid}-email`} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={touch('email', email)} placeholder="name@example.com" aria-invalid={!!showErr('email')} aria-describedby={showErr('email') ? `${uid}-email-err` : undefined} />
                  </Field>
                )}
                {needPhone && (!up || step === 2) && (
                  <Field id={`${uid}-phone`} label={t('Phone number')} error={showErr('phone')}>
                    <PhoneInput id={`${uid}-phone`} country={country} onCountry={setCountry} value={phone} onChange={setPhone} onBlur={touch('phone', phone)} invalid={!!showErr('phone')} describedBy={showErr('phone') ? `${uid}-phone-err` : undefined} />
                  </Field>
                )}
                {(!up || step === 2) && <Field id={`${uid}-pw`} label={t('Password')} error={showErr('password')}>
                  <span className="pw">
                    <input id={`${uid}-pw`} type={show ? 'text' : 'password'} autoComplete={up ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} onBlur={touch('password', password)} placeholder={up ? t('At least 6 characters') : undefined} aria-invalid={!!showErr('password')} aria-describedby={showErr('password') ? `${uid}-pw-err` : up ? `${uid}-meter` : undefined} />
                    <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? t('Hide password') : t('Show password')}><Icon name={show ? 'eyeOff' : 'eye'} size={20} /></button>
                  </span>
                  {up && password && <div className="meter" id={`${uid}-meter`}><span className={`bars s${st.score}`} aria-hidden="true"><i /><i /><i /><i /></span><small>{t(st.label)}</small></div>}
                </Field>}
                {up && step === 2 && (
                  <div className={cx('risk-accept', showErr('risk') && 'has-err')}>
                    <label className="check">
                      <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} aria-invalid={!!showErr('risk')} aria-describedby={showErr('risk') ? `${uid}-risk-err` : undefined} />
                      <span>{t('I can lose money trading. I accept the')} <a href="#/risk" data-doc="risk" onClick={look('risk')}>{t('Trading Risk Warning')}</a>, <a href="#/terms" data-doc="terms" onClick={look('terms')}>{t('Terms')}</a> {t('and')} <a href="#/privacy" data-doc="privacy" onClick={look('privacy')}>{t('Privacy Policy')}</a>.</span>
                    </label>
                    {showErr('risk') && <p className="field-err" id={`${uid}-risk-err`} role="alert"><Icon name="warn" size={15} />{showErr('risk')}</p>}
                  </div>
                )}
                {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
                <Btn className="primary wide lg" busy={busy}>{!up ? t('Sign in') : step === 1 ? t('Continue') : t('Create account')}</Btn>
                {up && step === 2 && <button type="button" className="btn ghost wide" onClick={() => { setStep(1); setTried(false); setErr(''); }}>{t('Back')}</button>}
              </form>
            )}
            <p className="switch-line"><span>{up ? t('Already have an account?') : t('New here?')}</span><button type="button" className="btn wide lg" onClick={() => switchMode(up ? 'in' : 'up')}>{up ? t('Sign in') : t('Create an account')}</button></p>
          </div>
        )}
        <nav className="auth-legal" aria-label={t('About and legal pages')}><a href="#/about">{t('About us')}</a>{LEGAL.map((x) => <a key={x.k} href={`#/${x.k}`}>{t(x.short)}</a>)}{help.first && <a href={help.first.href} target="_blank" rel="noreferrer">{t('Get help')}</a>}</nav>
      </div>
      {doc && <LegalSheet doc={doc} cfg={cfg} onClose={() => setDoc(null)} />}
    </div>
  );
}
