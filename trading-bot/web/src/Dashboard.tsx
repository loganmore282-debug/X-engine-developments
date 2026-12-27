import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from './api';
import { onLive } from './live';
import { Activate } from './Activate';
import { Connect, Run, useBroker } from './Broker';
import { Icon } from './components/Icon';
import { cx, daysLeft, fmtDate, isYearly, shortTx } from './util';
import type { Config, Payment, Plan, Symbol, User } from './types';

type StepKey = 'account' | 'activate' | 'confirmed' | 'connect' | 'run';
const STEPS: { key: StepKey; label: string }[] = [
  { key: 'account', label: 'Create account' }, { key: 'activate', label: 'Activate' }, { key: 'confirmed', label: 'Confirmed' }, { key: 'connect', label: 'Connect MT5' }, { key: 'run', label: 'Run the bot' },
];

function Stepper({ current }: { current: number }) {
  return (
    <div className="progress">
      <p className="step-count" aria-hidden="true">Step {current + 1} of {STEPS.length} <b>{STEPS[current].label}</b></p>
      <ol className="stepper" aria-label="Your progress">
        {STEPS.map((s, i) => (
          <li key={s.key} className={cx(i < current && 'done', i === current && 'now')} aria-current={i === current ? 'step' : undefined}>
            <span className="dot">{i < current ? <Icon name="check" size={12} /> : i + 1}</span><em>{s.label}</em>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Confirmed({ user, last, onNext }: { user: User; last: Payment | null; onNext: () => void }) {
  return (
    <div className="panel confirmed">
      <div className="confirmed-top">
        <div className="tick" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#0B7A4B" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" className="t-check" /></svg>
        </div>
        <div><h2 role="status">Payment confirmed</h2><p>Your account is active. Next, connect your MT5 account.</p></div>
      </div>
      <dl className="receipt dl-rows" aria-label="Receipt">
        {last?.planName && <div><dt>Plan</dt><dd>{last.planName}</dd></div>}
        <div><dt>Active until</dt><dd>{fmtDate(user.subscriptionUntil)}</dd></div>
        <div><dt>Time left</dt><dd>{daysLeft(user.subscriptionUntil)} days</dd></div>
        {last?.cryptoAmount && <div><dt>You paid</dt><dd className="mono">{last.cryptoAmount} {last.coin}</dd></div>}
        {last?.network && <div><dt>Network</dt><dd>{last.networkLabel || last.network}</dd></div>}
        {last?.txid && <div><dt>Transaction</dt><dd className="mono">{shortTx(last.txid)}</dd></div>}
      </dl>
      <button className="btn primary" onClick={onNext}>Continue to connect MT5<Icon name="arrow" size={16} /></button>
    </div>
  );
}

// A card that starts open on wide screens (where the side column has room) and closed on phones, so the current step stays the first thing you see.
function Disclosure({ id, title, meta, children, className = '', wideOpen = true }: { id: string; title: string; meta?: string; children: ReactNode; className?: string; wideOpen?: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (wideOpen && ref.current && window.matchMedia('(min-width: 1024px)').matches) ref.current.open = true; }, [wideOpen]);
  return (
    <details className={`fold ${className}`} ref={ref}>
      <summary><h3 id={id}>{title}</h3>{meta && <span className="fold-meta">{meta}</span>}<Icon name="chevron" size={16} /></summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

function Subscription({ user, history }: { user: User; history: Payment[] }) {
  const left = daysLeft(user.subscriptionUntil);
  const lastPaid = history.find((p) => p.status === 'paid' && !p.gift) || history.find((p) => p.status === 'paid');
  const total = Math.max(lastPaid?.days || 0, left, 1);
  const used = Math.max(0, Math.min(1, 1 - left / total));
  const yearly = isYearly(total);
  return (
    <section className="sum" aria-labelledby="sub-h">
      <div className="sum-top"><h3 id="sub-h">Subscription</h3><span className="state ok"><i className="dot" />Active</span></div>
      <div className="sum-days"><b>{left}</b><span>{left === 1 ? 'day' : 'days'} left</span></div>
      <div>
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)} aria-label={yearly ? 'How much of the year has passed' : 'How much of the period has passed'}><i style={{ transform: `scaleX(${Math.max(0.02, used)})` }} /></div>
        <div className="bar-ends"><span>{lastPaid ? fmtDate(new Date(new Date(user.subscriptionUntil!).getTime() - total * 86400000).toISOString()) : ''}</span><span>{fmtDate(user.subscriptionUntil)}</span></div>
      </div>
      <dl className="dl-rows">
        <div><dt>Plan</dt><dd>{lastPaid?.planName || (yearly ? 'Annual' : 'Active plan')}</dd></div>
        <div><dt>Active until</dt><dd>{fmtDate(user.subscriptionUntil)}</dd></div>
      </dl>
    </section>
  );
}

function History({ history }: { history: Payment[] }) {
  const label = (p: Payment) => (p.gift ? 'Gift' : p.status === 'confirming' ? 'Confirming' : p.status === 'pending' ? 'Waiting' : p.status[0].toUpperCase() + p.status.slice(1));
  const tone = (p: Payment) => (p.status === 'paid' ? 'ok' : p.status === 'failed' || p.status === 'expired' ? 'bad' : 'wait');
  return (
    <Disclosure id="hist-h" title="Payment history" meta={`${history.length} ${history.length === 1 ? 'entry' : 'entries'}`} className="hist" wideOpen={false}>
      <ul>
        {history.map((p) => (
          <li key={p.id}>
            <small className="num">{fmtDate(p.createdAt)}</small>
            <b>{p.planName}</b>
            <small>{p.method === 'crypto' ? `${p.coin} on ${p.networkLabel || p.network}` : p.gift ? 'Added by us' : 'Mobile money'}{p.txid ? <> · <span className="tx">{shortTx(p.txid)}</span></> : null}</small>
            <span className="h-end">{p.method === 'crypto' && p.cryptoAmount ? <small className="mono h-amt">{p.cryptoAmount} {p.coin}</small> : <small className="h-amt" />}<span className={`state ${tone(p)}`}><i className="dot" />{label(p)}</span></span>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

// Plain "what comes next" for the current step. Shown beside the step on wide screens; on phones the step itself is enough.
const NEXT: Record<StepKey, { title: string; items: string[] }> = {
  account: { title: 'What happens next', items: [] },
  activate: { title: 'What happens next', items: ['Choose a coin and network, then send the exact amount we show.', 'Paste your transaction ID. We check it on the blockchain.', 'Your account switches on and the next step opens.'] },
  confirmed: { title: 'What happens next', items: ['Link your MT5 account with its login, server and trading password.', 'Set how much risk you accept on each trade.', 'Start the bot. You can stop it at any time.'] },
  connect: { title: 'What happens next', items: ['We check the link and show your balance and equity.', 'You choose your risk, how picky the bot is, and which pairs it may trade.', 'You start the bot when you are ready.'] },
  run: { title: 'Good to know', items: ['Every trade has a stop-loss. A daily loss limit stops new trades for the day.', 'Stopping the bot only stops new trades. Open trades keep their stop-loss and take-profit.', 'Changes to your settings apply from the bot\u2019s next look at the market.'] },
};
function SideNext({ at }: { at: StepKey }) {
  const n = NEXT[at]; if (!n.items.length) return null;
  return (
    <section className="sum side-next" aria-labelledby="next-side-h">
      <h3 id="next-side-h">{n.title}</h3>
      <ol>{n.items.map((t) => <li key={t}>{t}</li>)}</ol>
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
  const broker = useBroker(user.subscribed);
  // A link that is reconnecting still counts as linked: the user is on step 5 and must be able to reach Stop.
  const linkedOk = !!broker.data && broker.data.account.hasAccount && (broker.data.account.status === 'connected' || broker.data.account.status === 'reconnecting');
  const stepIndex = user.subscribed ? (linkedOk ? 4 : 3) : 1;
  const shown: StepKey = view || STEPS[stepIndex].key;
  const lastPaid = history?.find((p) => p.status === 'paid') || null;
  const endedOn = !user.subscribed && user.subscriptionUntil ? user.subscriptionUntil : null;
  const manage = user.subscribed ? () => setView('connect') : undefined;
  return (
    <div className="dash">
      <div className="hello rise"><h1>Hi, {user.name.split(' ')[0]}</h1><p>Signed in as {user.name}{user.phone ? ` · ${user.phone}` : ''}</p></div>
      <Stepper current={shown === 'confirmed' ? 2 : stepIndex} />
      <div className="dash-grid">
        <div className="dash-main">
          {history === null ? <div className="panel" aria-busy="true"><span className="shimmer tall" /></div> : (
            <>
              {shown === 'activate' && !user.subscribed && <Activate key={open?.id || 'new'} cfg={cfg} plans={plans} user={user} existing={open} endedOn={endedOn} onPaid={(u) => { setUser(u); setView('confirmed'); load(); }} />}
              {shown === 'confirmed' && <Confirmed user={user} last={lastPaid} onNext={() => setView('connect')} />}
              {shown === 'connect' && <Connect cfg={cfg} b={broker} onConnected={() => setView('run')} />}
              {shown === 'run' && <Run b={broker} subscribed={user.subscribed} support={cfg.support} symbols={symbols} onManage={manage} />}
            </>
          )}
        </div>
        <div className="dash-side">
          <SideNext at={shown} />
          {user.subscribed
            ? <Subscription user={user} history={history || []} />
            : <section className="sum" aria-labelledby="sub-h"><div className="sum-top"><h3 id="sub-h">Subscription</h3><span className="state idle"><i className="dot" />{endedOn ? 'Ended' : 'Not active'}</span></div><p className="locked"><Icon name="lock" size={16} />{endedOn ? `Your plan ended on ${fmtDate(endedOn)}. Renew to switch your account back on.` : 'Pay the activation fee to switch your account on.'}</p></section>}
          {symbols.length > 0 && shown !== 'run' && (
            <Disclosure id="sym-h2" title="Pairs the bot may trade" meta={String(symbols.length)}>
              <ul className="pairs-grid">{symbols.map((s) => <li key={s.name} title={s.label}>{s.name}</li>)}</ul>
            </Disclosure>
          )}
          {history && history.length > 0 && <History history={history} />}
        </div>
      </div>
    </div>
  );
}
