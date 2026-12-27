import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { api, ApiError, hasToken, setToken } from './api';

// ── types ───────────────────────────────────────────────────────────────────
interface User { id: string; name: string; phone: string | null; subscribed: boolean; subscriptionUntil: string | null }
interface Plan { id: string; name: string; price: number; usd: number; days: number }
interface CryptoAsset { key: string; coin: string; network: string; networkLabel: string }
interface Config { brandName: string; paymentsEnabled: boolean; signupsOpen: boolean; cryptoAssets: CryptoAsset[]; support: { phone: string; whatsapp: string; email: string; hours: string } }
interface Payment {
  id: string; status: 'pending' | 'confirming' | 'paid' | 'failed' | 'expired'; method: string; currency: string; planName: string; amount: number; days: number; createdAt: string;
  subscriptionUntil: string | null; message: string; asset?: string; coin?: string; network?: string; networkLabel?: string; address?: string; cryptoAmount?: string; expiresAt?: string; txid?: string | null; confirmations?: number; gift?: boolean;
}
interface Symbol { name: string; label: string; kind: string }

// ── small helpers ───────────────────────────────────────────────────────────
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const daysLeft = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000)) : 0);
function useCopy() {
  const [done, setDone] = useState('');
  const timer = useRef<number>();
  const copy = useCallback(async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* nothing more to try */ } t.remove();
    }
    setDone(label); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setDone(''), 1600);
  }, []);
  return { copied: done, copy };
}
function useNow(everyMs = 1000) { const [n, setN] = useState(Date.now()); useEffect(() => { const t = window.setInterval(() => setN(Date.now()), everyMs); return () => window.clearInterval(t); }, [everyMs]); return n; }
const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function Logo({ name, size = 30 }: { name: string; size?: number }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#12141A" stroke="#252a35" /><g stroke="#F2B84B" strokeWidth="4" strokeLinecap="round"><path d="M20 12v8M20 44v8M32 8v6M32 38v18M44 16v6M44 40v10" /></g><rect x="15" y="20" width="10" height="24" rx="3" fill="#F2B84B" /><rect x="27" y="14" width="10" height="24" rx="3" fill="#3DDC97" /><rect x="39" y="22" width="10" height="18" rx="3" fill="#F2B84B" /></svg>
      <b>{name}</b>
    </span>
  );
}

// ── landing ─────────────────────────────────────────────────────────────────
function Candles() {
  // A quiet animated chart behind the headline: purely decorative.
  const bars = useMemo(() => Array.from({ length: 28 }, (_, i) => ({ h: 30 + ((i * 37) % 70), y: 20 + ((i * 53) % 60), up: (i * 7) % 3 !== 0, d: (i % 9) * 0.35 })), []);
  return (
    <svg className="candles" viewBox="0 0 560 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {bars.map((b, i) => (
        <g key={i} className="candle" style={{ animationDelay: `${b.d}s` }}>
          <line x1={14 + i * 19.5} x2={14 + i * 19.5} y1={b.y - 12} y2={b.y + b.h + 12} stroke={b.up ? '#3DDC97' : '#FF6B6B'} strokeWidth="2" opacity=".55" />
          <rect x={9 + i * 19.5} y={b.y} width="10" height={b.h} rx="2.5" fill={b.up ? '#3DDC97' : '#FF6B6B'} opacity=".8" />
        </g>
      ))}
    </svg>
  );
}

function Landing({ cfg, symbols, onStart }: { cfg: Config; symbols: Symbol[]; onStart: (mode: 'up' | 'in') => void }) {
  const steps = [
    ['Create your account', 'Name, phone number and a password. It takes a minute.'],
    ['Activate', 'Pay the activation fee in USDT, USDC or Bitcoin. We confirm it on the blockchain.'],
    ['Connect your MT5 account', 'Add your broker login. We use a demo account first, so you can watch before risking money.'],
    ['The bot runs for you', 'It trades the pairs you allow, with a stop-loss on every trade and daily limits you control.'],
  ];
  const safety = [
    ['Stop-loss on every trade', 'No trade is ever opened without one.'],
    ['Daily loss limit', 'When the day’s limit is reached, the bot stops by itself until tomorrow.'],
    ['Your kill switch', 'Stop it any time from your phone. Open trades stay protected by their stop-loss.'],
    ['Your money stays at your broker', 'We never hold your funds, and you can disconnect whenever you like.'],
  ];
  return (
    <>
      <section className="hero">
        <Candles />
        <div className="hero-in rise">
          <span className="pill">Forex · Gold · Indices · Crypto CFDs</span>
          <h1>An automated trading bot for your MT5 account.</h1>
          <p>Connect your broker account once. The bot follows fixed rules, manages risk on every trade, and you can watch or stop it from your phone.</p>
          <div className="hero-cta">
            <button className="btn gold" onClick={() => onStart('up')}>Create your account</button>
            <button className="btn ghost" onClick={() => onStart('in')}>Sign in</button>
          </div>
          <small className="risk-line">Trading carries a high risk of loss. Results are never guaranteed.</small>
        </div>
      </section>

      <section className="block">
        <h2>How it works</h2>
        <ol className="steps4">
          {steps.map(([t, d], i) => <li key={t} className="rise" style={{ animationDelay: `${i * 70}ms` }}><span className="num">{i + 1}</span><b>{t}</b><p>{d}</p></li>)}
        </ol>
      </section>

      {symbols.length > 0 && (
        <section className="block">
          <h2>What it trades</h2>
          <div className="chips">{symbols.map((s) => <span key={s.name} className="chip" title={s.label}><b>{s.name}</b><small>{s.label}</small></span>)}</div>
        </section>
      )}

      <section className="block">
        <h2>Built around protecting your account</h2>
        <div className="grid2">{safety.map(([t, d]) => <div key={t} className="card"><b>{t}</b><p>{d}</p></div>)}</div>
      </section>

      <section className="block warn">
        <h3>Please read before you start</h3>
        <p>Trading foreign exchange, gold, indices and crypto CFDs carries a high level of risk and you can lose some or all of your money. Past results do not predict future results. This is software that places trades by fixed rules; it is not financial advice and we do not promise any profit. Only trade with money you can afford to lose, and try a demo account first.</p>
      </section>
    </>
  );
}

// ── sign in / create account ────────────────────────────────────────────────
function AuthCard({ mode, setMode, cfg, onDone }: { mode: 'up' | 'in'; setMode: (m: 'up' | 'in') => void; cfg: Config; onDone: (u: User) => void }) {
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [password, setPassword] = useState('');
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = await api<{ token: string; user: User }>(mode === 'up' ? '/auth/register' : '/auth/login', mode === 'up' ? { name, phone, password } : { phone, password }, false);
      setToken(r.token); onDone(r.user);
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="auth rise">
      <div className="seg" role="tablist">
        <button role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => { setMode('up'); setErr(''); }}>Create account</button>
        <button role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => { setMode('in'); setErr(''); }}>Sign in</button>
        <i style={{ transform: `translateX(${mode === 'up' ? 0 : 100}%)` }} />
      </div>
      <h2>{mode === 'up' ? `Welcome to ${cfg.brandName}` : 'Welcome back'}</h2>
      <p className="sub">{mode === 'up' ? 'You will activate and connect your MT5 account right after this.' : 'Sign in to see your bot.'}</p>
      {mode === 'up' && !cfg.signupsOpen ? <div className="note bad">New sign-ups are closed for now. Please try again later.</div> : (
        <form onSubmit={submit} noValidate>
          {mode === 'up' && <label>Your name<input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Amina Nakato" /></label>}
          <label>Phone number<input inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+256 772 123 456" /></label>
          <label>Password
            <span className="pw"><input type={show ? 'text' : 'password'} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></span>
          </label>
          {mode === 'up' && <small className="hint">At least 6 characters.</small>}
          {err && <div className="note bad" role="alert">{err}</div>}
          <button className="btn gold wide" disabled={busy}>{busy ? 'Please wait…' : mode === 'up' ? 'Create account' : 'Sign in'}</button>
        </form>
      )}
    </div>
  );
}

// ── the five steps ──────────────────────────────────────────────────────────
type StepKey = 'account' | 'activate' | 'confirmed' | 'connect' | 'run';
const STEPS: { key: StepKey; label: string }[] = [
  { key: 'account', label: 'Create account' }, { key: 'activate', label: 'Activate' }, { key: 'confirmed', label: 'Confirmed' }, { key: 'connect', label: 'Connect MT5' }, { key: 'run', label: 'Run the bot' },
];
function Stepper({ current }: { current: number }) {
  return (
    <ol className="stepper" aria-label="Progress">
      {STEPS.map((s, i) => (
        <li key={s.key} className={i < current ? 'done' : i === current ? 'now' : ''} aria-current={i === current ? 'step' : undefined}>
          <span className="dot">{i < current ? '✓' : i + 1}</span><em>{s.label}</em>
        </li>
      ))}
    </ol>
  );
}

function Activate({ cfg, plans, user, existing, onPaid }: { cfg: Config; plans: Plan[]; user: User; existing: Payment | null; onPaid: (u: User) => void }) {
  const usable = plans.filter((p) => p.usd > 0);
  const [planId, setPlanId] = useState(usable[0]?.id || '');
  const [coin, setCoin] = useState('USDT'); const [network, setNetwork] = useState('TRC20');
  const [pay, setPay] = useState<Payment | null>(existing); const [txid, setTxid] = useState(existing?.txid || ''); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(''); const [note, setNote] = useState(existing?.message || ''); const [qr, setQr] = useState('');
  const { copied, copy } = useCopy(); const now = useNow();
  const coins = useMemo(() => Array.from(new Set(cfg.cryptoAssets.map((a) => a.coin))), [cfg]);
  const networks = useMemo(() => cfg.cryptoAssets.filter((a) => a.coin === coin), [cfg, coin]);
  useEffect(() => { if (!networks.some((n) => n.network === network) && networks[0]) setNetwork(networks[0].network); }, [networks, network]);

  // The QR code of what the wallet needs.
  useEffect(() => {
    if (!pay || !pay.address) { setQr(''); return; }
    const text = pay.coin === 'BTC' ? `bitcoin:${pay.address}?amount=${pay.cryptoAmount}` : pay.address;
    QRCode.toDataURL(text, { margin: 1, width: 232, color: { dark: '#0A0B0F', light: '#FFFFFF' } }).then(setQr).catch(() => setQr(''));
  }, [pay?.address, pay?.cryptoAmount, pay?.coin]); // eslint-disable-line react-hooks/exhaustive-deps

  // While a transaction ID is in, check on it every 12 seconds (the server also checks by itself every minute).
  useEffect(() => {
    if (!pay || !pay.txid || pay.status === 'paid') return;
    const t = window.setInterval(async () => {
      try {
        const r = await api<{ payment: Payment; user: User }>(`/payments/${pay.id}/status`);
        setPay(r.payment); setNote(r.payment.message);
        if (r.payment.status === 'paid' && r.user) onPaid(r.user);
      } catch { /* try again on the next tick */ }
    }, 12000);
    return () => window.clearInterval(t);
  }, [pay?.id, pay?.txid, pay?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    setErr(''); setBusy(true);
    try { const r = await api<{ payment: Payment }>('/crypto/start', { planId, coin, network }); setPay(r.payment); setTxid(''); setNote(''); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function verify(e: FormEvent) {
    e.preventDefault(); if (!pay) return; setErr(''); setBusy(true);
    try {
      const r = await api<{ payment: Payment; note: string; user: User }>(`/crypto/${pay.id}/txid`, { txid });
      setPay(r.payment); setNote(r.note || r.payment.message);
      if (r.payment.status === 'paid' && r.user) onPaid(r.user);
    } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
  }

  if (!cfg.cryptoAssets.length || !usable.length) {
    return <div className="panel"><h3>Activation opens soon</h3><p className="muted">Payments are not open yet. Come back shortly, or contact support below.</p></div>;
  }
  const plan = usable.find((p) => p.id === planId) || usable[0];
  const left = pay?.expiresAt ? new Date(pay.expiresAt).getTime() - now : 0;
  const open = pay && (pay.status === 'pending' || pay.status === 'confirming') && (pay.txid || left > 0);

  return (
    <div className="panel">
      <h3>Activate your account</h3>
      <p className="muted">Pay the one-time activation fee on the blockchain. We read the payment from the network, so there is nothing to wait for from us.</p>
      {usable.length > 1 && (
        <div className="plans">{usable.map((p) => <button key={p.id} className={`plan ${p.id === plan.id ? 'on' : ''}`} onClick={() => !open && setPlanId(p.id)} disabled={!!open}><b>${p.usd.toFixed(2)}</b><span>{p.name}</span><small>{p.days} days</small></button>)}</div>
      )}
      {!open && (
        <>
          <div className="price">Activation fee <b>${plan.usd.toFixed(2)}</b></div>
          <div className="tabs">{coins.map((c) => <button key={c} className={c === coin ? 'on' : ''} onClick={() => setCoin(c)}><i className={`coin ${c}`} />{c}</button>)}</div>
          {networks.length > 1 && <div className="seg small">{networks.map((n) => <button key={n.network} className={n.network === network ? 'on' : ''} onClick={() => setNetwork(n.network)}>{n.networkLabel}</button>)}</div>}
          {coin === 'BTC' && <p className="hint">The Bitcoin amount is worked out from the live price and locked for 60 minutes.</p>}
          {err && <div className="note bad" role="alert">{err}</div>}
          <button className="btn gold wide" disabled={busy} onClick={create}>{busy ? 'Please wait…' : `Pay with ${coin}${coin !== 'BTC' ? ' · ' + network.replace(/^(TRC|BEP)/, '$1-') : ''}`}</button>
        </>
      )}
      {open && pay && (
        <div className="pay">
          <div className="pay-top">
            <div className="qr">{qr ? <img src={qr} alt="QR code of the payment address" width={150} height={150} /> : <span className="shimmer" />}</div>
            <div className="pay-amount">
              <small>Send exactly</small>
              <div className="amt"><b>{pay.cryptoAmount}</b><span>{pay.coin}</span></div>
              <button className="btn mini" onClick={() => copy(pay.cryptoAmount || '', 'amount')}>{copied === 'amount' ? 'Copied ✓' : 'Copy amount'}</button>
            </div>
          </div>
          <div className="kv"><small>Network</small><b>{pay.networkLabel}</b></div>
          <div className="note warn">Send on this network only. Coins sent on another network cannot be recovered.</div>
          <div className="kv"><small>To this address</small><code className="addr">{pay.address}</code></div>
          <button className="btn gold" onClick={() => copy(pay.address || '', 'address')}>{copied === 'address' ? 'Copied ✓' : 'Copy address'}</button>
          {!pay.txid && <div className="timer">Time left to pay: <b>{mmss(left)}</b></div>}
          <h4>Then paste your transaction ID</h4>
          <p className="muted small">After sending, copy the transaction ID (also called TxID or hash) from your wallet or exchange history.</p>
          <form onSubmit={verify}>
            <input className="mono" value={txid} onChange={(e) => setTxid(e.target.value)} placeholder="Paste the transaction ID" aria-label="Transaction ID" />
            {err && <div className="note bad" role="alert">{err}</div>}
            <button className="btn gold wide" disabled={busy || !txid.trim()}>{busy ? 'Checking the network…' : pay.txid ? 'Check again' : 'Verify my payment'}</button>
          </form>
          {pay.status === 'confirming' && <div className="note info"><span className="spin" /> {note || 'Waiting for confirmations…'}</div>}
          {pay.status === 'pending' && note && <div className="note warn">{note}</div>}
          <p className="hint">The amount is unique to your payment, so it must match exactly. If something looks wrong, contact support with your transaction ID.</p>
        </div>
      )}
      {pay && (pay.status === 'expired' || (pay.status === 'pending' && !pay.txid && left <= 0)) && <div className="note warn">That payment request ran out of time. Choose a coin again to get a new amount.</div>}
    </div>
  );
}

function Confirmed({ user, onNext }: { user: User; onNext: () => void }) {
  return (
    <div className="panel center">
      <div className="tick"><svg viewBox="0 0 52 52" width="64" height="64"><circle cx="26" cy="26" r="24" fill="none" stroke="#3DDC97" strokeWidth="3" className="ring" /><path d="M15 27l8 8 14-16" fill="none" stroke="#3DDC97" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className="check" /></svg></div>
      <h3>Payment confirmed</h3>
      <p className="muted">Your account is active until <b>{fmtDate(user.subscriptionUntil)}</b> ({daysLeft(user.subscriptionUntil)} days).</p>
      <button className="btn gold" onClick={onNext}>Continue to connect MT5</button>
    </div>
  );
}

function Connect() {
  return (
    <div className="panel">
      <h3>Connect your MT5 account</h3>
      <p className="muted">This step opens once our demo testing is finished. We will tell you the moment it opens.</p>
      <ul className="checklist">
        <li>You will need your MT5 <b>login number</b>, the <b>broker server</b> name and your <b>trading password</b>.</li>
        <li>We will start you on a <b>demo account</b> so you can watch the bot with no risk.</li>
        <li>We never hold your money. It stays with your broker.</li>
      </ul>
      <div className="note info">We will tell you as soon as connecting is open.</div>
    </div>
  );
}
function Run() { return <div className="panel"><h3>Run the bot</h3><p className="muted">After you connect an account, you will start and stop the bot here, set your risk, and see every trade it makes.</p><div className="locked">Locked until step 4 is done</div></div>; }

// ── signed-in home ──────────────────────────────────────────────────────────
function Dashboard({ cfg, user, setUser, plans, symbols }: { cfg: Config; user: User; setUser: (u: User) => void; plans: Plan[]; symbols: Symbol[] }) {
  const [history, setHistory] = useState<Payment[] | null>(null);
  const [view, setView] = useState<StepKey | null>(null);
  const load = useCallback(() => api<{ payments: Payment[] }>('/payments/mine').then((r) => setHistory(r.payments)).catch(() => setHistory([])), []);
  useEffect(() => { load(); }, [load]);
  const open = history?.find((p) => p.method === 'crypto' && (p.status === 'pending' || p.status === 'confirming') && (p.txid || (p.expiresAt && new Date(p.expiresAt).getTime() > Date.now()))) || null;
  const stepIndex = user.subscribed ? 3 : 1;
  const shown: StepKey = view || STEPS[stepIndex].key;
  return (
    <div className="dash">
      <Stepper current={stepIndex} />
      {history === null ? <div className="panel"><span className="shimmer tall" /></div> : (
        <>
          {shown === 'activate' && !user.subscribed && <Activate key={open?.id || 'new'} cfg={cfg} plans={plans} user={user} existing={open} onPaid={(u) => { setUser(u); setView('confirmed'); load(); }} />}
          {(shown === 'confirmed') && <Confirmed user={user} onNext={() => setView('connect')} />}
          {shown === 'connect' && <Connect />}
          {shown === 'run' && <Run />}
          {user.subscribed && shown !== 'confirmed' && (
            <div className="row-links"><button className="link" onClick={() => setView(shown === 'connect' ? 'run' : 'connect')}>{shown === 'connect' ? 'Preview: Run the bot →' : '← Back to connect'}</button></div>
          )}
        </>
      )}

      <div className="two">
        <div className="panel slim">
          <h4>Your plan</h4>
          {user.subscribed ? <p><b className="ok">Active</b> until {fmtDate(user.subscriptionUntil)}<br /><small className="muted">{daysLeft(user.subscriptionUntil)} days left</small></p> : <p><b className="off">Not active</b><br /><small className="muted">Pay the activation fee to begin.</small></p>}
        </div>
        <div className="panel slim">
          <h4>Pairs the bot may trade</h4>
          <div className="chips tight">{symbols.map((s) => <span key={s.name} className="chip sm"><b>{s.name}</b></span>)}</div>
        </div>
      </div>

      {history && history.length > 0 && (
        <div className="panel">
          <h4>Payments</h4>
          <ul className="hist">
            {history.map((p) => (
              <li key={p.id}><span><b>{p.planName}</b><small>{fmtDate(p.createdAt)} · {p.method === 'crypto' ? `${p.coin} ${p.network}` : p.gift ? 'Gift' : 'Mobile money'}</small></span>
                <span className={`st ${p.status}`}>{p.gift ? 'Gift' : p.status === 'confirming' ? 'Confirming' : p.status[0].toUpperCase() + p.status.slice(1)}</span></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Footer({ cfg }: { cfg: Config }) {
  const s = cfg.support;
  return (
    <footer className="foot">
      <div><Logo name={cfg.brandName} size={24} /></div>
      <div className="foot-links">
        {s.whatsapp && <a href={`https://wa.me/${s.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp support</a>}
        {s.email && <a href={`mailto:${s.email}`}>{s.email}</a>}
        {s.phone && <a href={`tel:${s.phone}`}>{s.phone}</a>}
        {s.hours && <span>{s.hours}</span>}
      </div>
      <p>Trading carries a high risk of loss. This is not financial advice and no profit is promised.</p>
    </footer>
  );
}

// ── app shell ───────────────────────────────────────────────────────────────
export default function App() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]); const [symbols, setSymbols] = useState<Symbol[]>([]);
  const [user, setUser] = useState<User | null>(null); const [ready, setReady] = useState(!hasToken());
  const [mode, setMode] = useState<'up' | 'in'>('up'); const [showAuth, setShowAuth] = useState(false); const [flash, setFlash] = useState('');

  useEffect(() => {
    api<{ config: Config }>('/config', undefined, false).then((r) => { setCfg(r.config); document.title = r.config.brandName; }).catch(() => setCfg({ brandName: 'Trading Bot', paymentsEnabled: false, signupsOpen: true, cryptoAssets: [], support: { phone: '', whatsapp: '', email: '', hours: '' } }));
    api<{ plans: Plan[] }>('/plans', undefined, false).then((r) => setPlans(r.plans)).catch(() => {});
    api<{ symbols: Symbol[] }>('/symbols', undefined, false).then((r) => setSymbols(r.symbols)).catch(() => {});
    if (hasToken()) api<{ user: User }>('/me').then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    const onExpired = (e: Event) => { setToken(null); setUser(null); setFlash((e as CustomEvent<string>).detail || 'Please sign in again.'); setMode('in'); setShowAuth(true); };
    window.addEventListener('tb:expired', onExpired);
    return () => window.removeEventListener('tb:expired', onExpired);
  }, []);
  function logout() { api('/auth/logout', {}).catch(() => {}); setToken(null); setUser(null); setShowAuth(false); }

  if (!cfg || !ready) return <div className="splash"><Logo name="" size={56} /></div>;
  return (
    <div className="app">
      <header className="top">
        <button className="brand-btn" onClick={() => setShowAuth(false)} aria-label="Home"><Logo name={cfg.brandName} /></button>
        <nav>
          {user ? <><span className="who">{user.name.split(' ')[0]}</span><button className="btn ghost small" onClick={logout}>Log out</button></>
            : <><button className="btn ghost small" onClick={() => { setMode('in'); setShowAuth(true); }}>Sign in</button><button className="btn gold small" onClick={() => { setMode('up'); setShowAuth(true); }}>Create account</button></>}
        </nav>
      </header>
      <main>
        {flash && !user && <div className="note warn flash">{flash}</div>}
        {user ? <Dashboard cfg={cfg} user={user} setUser={setUser} plans={plans} symbols={symbols} />
          : showAuth ? <AuthCard mode={mode} setMode={setMode} cfg={cfg} onDone={(u) => { setUser(u); setFlash(''); }} />
            : <Landing cfg={cfg} symbols={symbols} onStart={(m) => { setMode(m); setShowAuth(true); }} />}
      </main>
      <Footer cfg={cfg} />
    </div>
  );
}
