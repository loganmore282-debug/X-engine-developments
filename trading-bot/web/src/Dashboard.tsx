import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { onLive } from './live';
import { Activate } from './Activate';
import { Icon, kindIcon } from './components/Icon';
import { cx, daysLeft, fmtDate, isYearly, shortTx } from './util';
import type { Config, Payment, Plan, Symbol, User } from './types';

type StepKey = 'account' | 'activate' | 'confirmed' | 'connect' | 'run';
const STEPS: { key: StepKey; label: string }[] = [
  { key: 'account', label: 'Create account' }, { key: 'activate', label: 'Activate' }, { key: 'confirmed', label: 'Confirmed' }, { key: 'connect', label: 'Connect MT5' }, { key: 'run', label: 'Run the bot' },
];

function Stepper({ current }: { current: number }) {
  return (
    <ol className="stepper" aria-label="Your progress">
      {STEPS.map((s, i) => (
        <li key={s.key} className={cx(i < current && 'done', i === current && 'now')} aria-current={i === current ? 'step' : undefined}>
          <span className="dot">{i < current ? <Icon name="check" size={16} /> : i + 1}</span><em>{s.label}</em>
        </li>
      ))}
    </ol>
  );
}

function Confirmed({ user, last, onNext }: { user: User; last: Payment | null; onNext: () => void }) {
  return (
    <div className="panel confirmed">
      <div className="tick" aria-hidden="true">
        <i className="halo" />
        <svg viewBox="0 0 52 52" width="84" height="84"><circle cx="26" cy="26" r="24" fill="rgba(61,220,151,.1)" stroke="#3DDC97" strokeWidth="2.5" className="t-ring" /><path d="M15 27l8 8 14-16" fill="none" stroke="#3DDC97" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className="t-check" /></svg>
      </div>
      <h2 className="panel-h" role="status">Payment confirmed</h2>
      <p className="muted">Your account is active. Welcome aboard.</p>
      <dl className="receipt">
        <div><dt>Active until</dt><dd>{fmtDate(user.subscriptionUntil)}</dd></div>
        <div><dt>Time left</dt><dd>{daysLeft(user.subscriptionUntil)} days</dd></div>
        {last?.cryptoAmount && <div><dt>You paid</dt><dd>{last.cryptoAmount} {last.coin}</dd></div>}
        {last?.network && <div><dt>Network</dt><dd>{last.networkLabel || last.network}</dd></div>}
      </dl>
      <button className="btn gold lg" onClick={onNext}>Continue to connect MT5<Icon name="arrow" size={18} /></button>
    </div>
  );
}

function Connect({ support }: { support: Config['support'] }) {
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">Connect your MT5 account</h2><span className="badge-soon">Opens after demo testing</span></div>
      <p className="muted">This step is not open yet. We are testing the bot on demo accounts first, and we will tell you the moment connecting opens.</p>
      <ul className="ticks">
        <li><Icon name="check" size={18} />You will need your MT5 <b>login number</b>, the <b>broker server</b> name and your <b>trading password</b>.</li>
        <li><Icon name="check" size={18} />We will start you on a <b>demo account</b>, so you can watch the bot with no money at risk.</li>
        <li><Icon name="check" size={18} />We never hold your money. It stays with your broker.</li>
      </ul>
      {(support.whatsapp || support.email) && <p className="muted small">Questions meanwhile? <a href={support.whatsapp ? `https://wa.me/${support.whatsapp.replace(/\D/g, '')}` : `mailto:${support.email}`} target={support.whatsapp ? '_blank' : undefined} rel="noreferrer">Contact support</a>.</p>}
    </div>
  );
}
function Run() {
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">Run the bot</h2><span className="badge-soon"><Icon name="lock" size={13} />Locked</span></div>
      <p className="muted">After you connect an account, you will start, pause and stop the bot here, set your risk, and see every trade it makes.</p>
      <div className="locked"><Icon name="lock" size={20} />Unlocks after step 4 is done</div>
    </div>
  );
}

function Subscription({ user, history }: { user: User; history: Payment[] }) {
  const left = daysLeft(user.subscriptionUntil);
  const lastPaid = history.find((p) => p.status === 'paid' && !p.gift) || history.find((p) => p.status === 'paid');
  const total = Math.max(lastPaid?.days || 0, left, 1);
  const used = Math.max(0, Math.min(1, 1 - left / total));
  const yearly = isYearly(total);
  return (
    <section className="sub-card" aria-labelledby="sub-h">
      <div className="sub-top"><span className="sub-ico"><Icon name="shieldCheck" size={22} /></span><div><h3 id="sub-h">Subscription</h3><p>Active until <b>{fmtDate(user.subscriptionUntil)}</b></p></div><span className="status-pill ok"><i />Active</span></div>
      <div className="sub-days"><b>{left}</b><span>{left === 1 ? 'day' : 'days'} left</span></div>
      <div className="bar slim" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)} aria-label={yearly ? 'How much of the year has passed' : 'How much of the period has passed'}><i style={{ transform: `scaleX(${Math.max(0.02, used)})` }} /></div>
      <div className="bar-ends"><small>{lastPaid ? fmtDate(new Date(new Date(user.subscriptionUntil!).getTime() - total * 86400000).toISOString()) : ''}</small><small>{yearly ? 'Your year' : 'Your period'}</small><small>{fmtDate(user.subscriptionUntil)}</small></div>
    </section>
  );
}

function History({ history }: { history: Payment[] }) {
  const label = (p: Payment) => (p.gift ? 'Gift' : p.status === 'confirming' ? 'Confirming' : p.status === 'pending' ? 'Waiting' : p.status[0].toUpperCase() + p.status.slice(1));
  return (
    <section className="panel flat" aria-labelledby="hist-h">
      <h3 className="sec-h" id="hist-h"><Icon name="receipt" size={18} />Payment history</h3>
      <ul className="hist">
        {history.map((p) => (
          <li key={p.id}>
            <span className="h-ico"><Icon name={p.gift ? 'check' : 'wallet'} size={18} /></span>
            <span className="h-main"><b>{p.planName}</b><small>{fmtDate(p.createdAt)} · {p.method === 'crypto' ? `${p.coin} on ${p.networkLabel || p.network}` : p.gift ? 'Added by us' : 'Mobile money'}</small>{p.txid && <small className="mono tx">{shortTx(p.txid)}</small>}</span>
            <span className="h-end">{p.method === 'crypto' && p.cryptoAmount && <small>{p.cryptoAmount} {p.coin}</small>}<span className={`st ${p.status}`}>{label(p)}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Dashboard({ cfg, user, setUser, plans, symbols }: { cfg: Config; user: User; setUser: (u: User) => void; plans: Plan[]; symbols: Symbol[] }) {
  const [history, setHistory] = useState<Payment[] | null>(null);
  const [view, setView] = useState<StepKey | null>(null);
  const load = useCallback(() => api<{ payments: Payment[] }>('/payments/mine').then((r) => setHistory(r.payments)).catch(() => setHistory([])), []);
  useEffect(() => { load(); }, [load]);
  // Any change to a payment or the plan refreshes the list straight away.
  useEffect(() => {
    let t: number | undefined; const soon = () => { window.clearTimeout(t); t = window.setTimeout(load, 250); };
    const offs = [onLive('payment', soon), onLive('subscription', soon)];
    return () => { window.clearTimeout(t); offs.forEach((f) => f()); };
  }, [load]);
  const open = history?.find((p) => p.method === 'crypto' && (p.status === 'pending' || p.status === 'confirming') && (p.txid || (p.expiresAt && new Date(p.expiresAt).getTime() > Date.now()))) || null;
  const stepIndex = user.subscribed ? 3 : 1;
  const shown: StepKey = view || STEPS[stepIndex].key;
  const lastPaid = history?.find((p) => p.status === 'paid') || null;
  return (
    <div className="dash">
      <div className="hello rise"><div><small>Signed in as</small><h1>Hi, {user.name.split(' ')[0]}</h1></div></div>
      <Stepper current={shown === 'confirmed' ? 2 : stepIndex} />
      <div className="dash-grid">
        <div className="dash-main">
          {history === null ? <div className="panel"><span className="shimmer tall" /></div> : (
            <>
              {shown === 'activate' && !user.subscribed && <Activate key={open?.id || 'new'} cfg={cfg} plans={plans} user={user} existing={open} onPaid={(u) => { setUser(u); setView('confirmed'); load(); }} />}
              {shown === 'confirmed' && <Confirmed user={user} last={lastPaid} onNext={() => setView('connect')} />}
              {shown === 'connect' && <Connect support={cfg.support} />}
              {shown === 'run' && <Run />}
              {user.subscribed && shown !== 'confirmed' && (
                <div className="row-links"><button className="link" onClick={() => setView(shown === 'connect' ? 'run' : 'connect')}>{shown === 'connect' ? <>Preview: Run the bot<Icon name="arrow" size={16} /></> : <><Icon name="arrowLeft" size={16} />Back to connect</>}</button></div>
              )}
            </>
          )}
        </div>
        <div className="dash-side">
          {user.subscribed
            ? <Subscription user={user} history={history || []} />
            : <section className="sub-card off" aria-labelledby="sub-h"><div className="sub-top"><span className="sub-ico"><Icon name="lock" size={22} /></span><div><h3 id="sub-h">Subscription</h3><p>Not active yet</p></div><span className="status-pill"><i />Inactive</span></div><p className="muted small">Pay the activation fee to switch your account on.</p></section>}
          {symbols.length > 0 && (
            <section className="panel flat" aria-labelledby="sym-h2">
              <h3 className="sec-h" id="sym-h2"><Icon name="chart" size={18} />Pairs the bot may trade</h3>
              <ul className="chips">{symbols.map((s) => <li key={s.name} className="chip" title={s.label}><Icon name={kindIcon(s.kind)} size={15} /><b>{s.name}</b></li>)}</ul>
            </section>
          )}
        </div>
      </div>
      {history && history.length > 0 && <History history={history} />}
    </div>
  );
}
