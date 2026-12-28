import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api';
import { onLive } from './live';
import { Activate } from './Activate';
import { Connect, Run, Stats, useBroker } from './Broker';
import { BotCard, HomeDash, HomeSide, Performance, PositionList, TradeList, useTrading } from './Trading';
import { Icon } from './components/Icon';
import { Logo } from './components/Logo';
import { Ring, Sparkline } from './components/Charts';
import { useTheme, type ThemePref } from './theme';
import { cx, daysLeft, fmtDate, isYearly, shortTx, supportOf } from './util';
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
  const yearly = isYearly(total);
  return (
    <section className="sum" aria-labelledby="sub-h">
      <div className="sum-top"><h3 id="sub-h">Subscription</h3><span className="state ok"><i className="dot" />Active</span></div>
      <div className="plan-card">
        <Ring value={left / total} size={104} stroke={9} label={`${left} of ${total} days left`}><b>{left}</b><span>{left === 1 ? 'day left' : 'days left'}</span></Ring>
        <div className="mini-tiles">
          <div className="mini-tile"><span>Plan</span><b>{lastPaid?.planName || (yearly ? 'Annual' : 'Active plan')}</b></div>
          <div className="mini-tile"><span>Active until</span><b>{fmtDate(user.subscriptionUntil)}</b></div>
        </div>
      </div>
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

// The five places a signed-in user can go. The bar sits at the bottom of the phone (and under the header on a computer); the address hash keeps the place on reload and makes the phone's Back button work.
type Tab = 'home' | 'bot' | 'mt5' | 'plan' | 'me';
const TABS: { key: Tab; label: string; icon: 'candles' | 'trade' | 'quotes' | 'history' | 'user' }[] = [
  { key: 'home', label: 'Home', icon: 'candles' }, { key: 'bot', label: 'Bot', icon: 'trade' }, { key: 'mt5', label: 'MT5', icon: 'quotes' }, { key: 'plan', label: 'Plan', icon: 'history' }, { key: 'me', label: 'Profile', icon: 'user' },
];
const tabOf = (): Tab => { const m = location.hash.match(/^#\/(home|bot|mt5|plan|me)$/); return (m ? m[1] : 'home') as Tab; };

function TabBar({ tab, go, flags, brand, user }: { tab: Tab; go: (t: Tab) => void; flags: Partial<Record<Tab, 'on' | 'warn'>>; brand: string; user: User }) {
  const idx = Math.max(0, TABS.findIndex((t) => t.key === tab));
  return createPortal(
    <nav className="tabs" aria-label="Main">
      <div className="tabs-brand" aria-hidden="true"><Logo name={brand} /></div>
      <ul style={{ ['--i' as string]: idx }}>
        <li className="tabs-pill" aria-hidden="true" />
        {TABS.map((t) => (
          <li key={t.key}>
            <button type="button" className={cx('tab', tab === t.key && 'now')} aria-current={tab === t.key ? 'page' : undefined} onClick={() => go(t.key)}>
              <span className="tab-ic"><Icon name={t.icon} size={22} />{flags[t.key] && <i className={`tab-flag ${flags[t.key]}`} aria-hidden="true" />}</span>
              <span className="tab-l">{t.label}</span>
              {flags[t.key] === 'warn' && <span className="sr-only"> needs attention</span>}
              {flags[t.key] === 'on' && <span className="sr-only"> running</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="tabs-foot" aria-hidden="true"><span className="avatar sm">{user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'}</span><span><b>{user.name}</b><small>{user.subscribed ? `Active until ${fmtDate(user.subscriptionUntil)}` : 'Not active'}</small></span></div>
    </nav>, document.body);
}

function PageHead({ title }: { title: string; sub?: string }) { return <div className="hello rise"><h1>{title}</h1></div>; }

function Locked({ title, text, onGo }: { title: string; text: string; onGo: () => void }) {
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">{title}</h2><span className="state idle"><Icon name="lock" size={14} />Locked</span></div>
      <p className="muted">{text}</p>
      <div className="row-actions"><button className="btn primary" onClick={onGo}>Activate your account<Icon name="arrow" size={16} /></button></div>
    </div>
  );
}

const num = (n: number | null | undefined, d = 2) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));

// Home once everything is set up: the account at a glance. The bot's own controls live on the Bot tab.
function Overview({ b, user, go }: { b: ReturnType<typeof useBroker>; user: User; go: (t: Tab) => void }) {
  const a = b.data?.account; if (!a) return null;
  const x = a.account; const cur = x?.currency || '';
  const floating = x && Number.isFinite(x.equity) && Number.isFinite(x.balance) ? x.equity - x.balance : null;
  const bad = a.status === 'error' || a.status === 'reconnecting';
  const type = a.accountType === 'demo' ? 'Demo' : a.accountType === 'real' ? 'Real' : '';
  return (
    <section className="hero-card" aria-label="Your account">
      <div className="hc-top">
        <span className="hc-acct"><i className={bad ? 'off' : ''} aria-hidden="true" />MT5{type ? ` · ${type}` : ''} <small>#{a.login}</small></span>
        <span className={cx('hc-pill', a.botRunning && 'on')}>{a.botRunning ? 'Bot running' : 'Bot stopped'}</span>
      </div>
      <p className="hc-label">Equity</p>
      <p className="hc-big"><b>{num(x?.equity)}</b><span>{cur}</span></p>
      {floating != null && <span className={cx('hc-delta', floating >= 0 ? 'up' : 'down')}><Icon name="arrow" size={14} className={floating >= 0 ? 'rot-up' : 'rot-down'} />{floating >= 0 ? '+' : '−'}{num(Math.abs(floating))} {cur} floating</span>}
      <div className="hc-spark"><Sparkline points={[]} /></div>
      <div className="hc-tiles">
        <div className="hc-tile"><span>Balance</span><b>{num(x?.balance)}</b></div>
        <div className="hc-tile"><span>Free margin</span><b>{num(x?.freeMargin)}</b></div>
        <div className="hc-tile"><span>Leverage</span><b>{x?.leverage ? `1:${x.leverage}` : '—'}</b></div>
      </div>
      {bad && <p className="hc-note"><Icon name="warn" size={16} />{a.status === 'reconnecting' ? 'The MT5 link dropped and is reconnecting by itself.' : 'Your MT5 link needs attention.'}</p>}
      <div className="hc-actions"><button className="btn primary" onClick={() => go('bot')}>Open the bot<Icon name="arrow" size={16} /></button><button className="btn ghost" onClick={() => go('mt5')}>MT5 account</button></div>
      <span className="sr-only">Plan: {daysLeft(user.subscriptionUntil)} days left.</span>
    </section>
  );
}

function Appearance() {
  const th = useTheme();
  const opts: { v: ThemePref; label: string; icon: 'sun' | 'moon' | 'monitor' }[] = [{ v: 'light', label: 'Light', icon: 'sun' }, { v: 'dark', label: 'Dark', icon: 'moon' }, { v: 'system', label: 'Auto', icon: 'monitor' }];
  return (
    <section className="sum" aria-labelledby="look-h">
      <h3 id="look-h">Appearance</h3>
      <div className="appearance" role="radiogroup" aria-labelledby="look-h">
        {opts.map((o) => <button key={o.v} type="button" role="radio" aria-checked={th.pref === o.v} className={cx(th.pref === o.v && 'on')} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); th.set(o.v, { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}><Icon name={o.icon} size={20} />{o.label}</button>)}
      </div>
    </section>
  );
}

function Profile({ cfg, user, onLogout }: { cfg: Config; user: User; onLogout: () => void }) {
  const s = supportOf(cfg.support);
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const riskText = cfg.riskWarning?.text || 'Trading carries a high risk of loss and you can lose some or all of your money. This is not financial advice or a promise of profit.';
  const row = (icon: 'headset' | 'receipt' | 'info', label: string, value: string, href: string, ext?: boolean) => (
    <li key={label}><a className="lrow" href={href} {...(ext ? { target: '_blank', rel: 'noreferrer' } : {})}><span className="mi"><Icon name={icon} size={18} /></span><span className="lt"><b>{label}</b><small>{value}</small></span><span className="go"><Icon name="arrow" size={16} /></span></a></li>
  );
  return (
    <div className="dash-grid">
      <div className="dash-main">
        <section className="panel" aria-labelledby="me-h">
          <div className="me-card">
            <span className="avatar" aria-hidden="true">{initials}</span>
            <div><h2 id="me-h">{user.name}</h2>{user.phone && <p>{user.phone}</p>}</div>
            <span className={cx('state', user.subscribed ? 'ok' : 'idle')}><i className="dot" aria-hidden="true" />{user.subscribed ? 'Active' : 'Not active'}</span>
          </div>
          {user.subscribed && <div className="mini-tiles"><div className="mini-tile"><span>Active until</span><b>{fmtDate(user.subscriptionUntil)}</b></div></div>}
        </section>
        <Appearance />
        {s.any && (
          <section className="panel list" aria-labelledby="sup-h">
            <h3 id="sup-h" className="list-t">Support</h3>
            <ul className="lrows">
              {s.whatsapp && row('headset', 'WhatsApp', s.whatsapp.text, s.whatsapp.href, true)}
              {s.email && row('receipt', 'Email', s.email.text, s.email.href)}
              {s.phone && row('info', 'Phone', s.phone.text, s.phone.href)}
            </ul>
            {s.hours && <p className="muted small lhint">{s.hours}</p>}
          </section>
        )}
        <section className="panel list">
          <details className="lrow-d">
            <summary><span className="mi warn"><Icon name="warn" size={18} /></span><span className="lt"><b>Trading Risk Warning</b><small>Read before you trade</small></span><span className="go"><Icon name="chevron" size={16} /></span></summary>
            <p className="muted small">{riskText}</p>
          </details>
          <button type="button" className="lrow" onClick={onLogout}><span className="mi red"><Icon name="logout" size={18} /></span><span className="lt"><b>Log out</b></span><span className="go"><Icon name="arrow" size={16} /></span></button>
        </section>
      </div>
    </div>
  );
}

type BotView = 'control' | 'open' | 'history' | 'results';
const BOT_VIEWS: { k: BotView; l: string }[] = [{ k: 'control', l: 'Control' }, { k: 'open', l: 'Open' }, { k: 'history', l: 'History' }, { k: 'results', l: 'Results' }];
function BotPage({ b, tr, support, symbols, subscribed, go }: { b: ReturnType<typeof useBroker>; tr: ReturnType<typeof useTrading>; support: Config['support']; symbols: Symbol[]; subscribed: boolean; go: (t: Tab) => void }) {
  const [v, setV] = useState<BotView>('control');
  const linked = !!b.data?.account.hasAccount && (b.data.account.status === 'connected' || b.data.account.status === 'reconnecting');
  if (!linked) return <Run b={b} subscribed={subscribed} support={support} symbols={symbols} onManage={() => go('mt5')} />;
  return (
    <div className="x-botpage">
      <div className="x-seg x-seg-top" role="tablist" aria-label="Bot sections">
        {BOT_VIEWS.map((o) => <button key={o.k} role="tab" aria-selected={v === o.k} className={cx(v === o.k && 'on')} onClick={() => setV(o.k)}>{o.l}{o.k === 'open' && tr.pos && tr.pos.length > 0 ? <em>{tr.pos.length}</em> : null}</button>)}
      </div>
      {v === 'control' && <Run b={b} subscribed={subscribed} support={support} symbols={symbols} onManage={() => go('mt5')} />}
      {v === 'open' && <section className="x-card"><header className="x-card-h"><h2>Open trades</h2></header><PositionList pos={tr.pos} /></section>}
      {v === 'history' && <section className="x-card"><header className="x-card-h"><h2>Trade history</h2></header><TradeList limit={20} filterBar /></section>}
      {v === 'results' && <Performance currency={tr.ov?.account?.currency || ''} />}
    </div>
  );
}

export function Dashboard({ cfg, user, setUser, plans, symbols, onLogout }: { cfg: Config; user: User; setUser: (u: User) => void; plans: Plan[]; symbols: Symbol[]; onLogout: () => void }) {
  const [history, setHistory] = useState<Payment[] | null>(null);
  const [view, setView] = useState<StepKey | null>(null);
  const [tab, setTab] = useState<Tab>(tabOf);
  useEffect(() => {
    const on = () => setTab(tabOf());
    window.addEventListener('hashchange', on); window.addEventListener('popstate', on);
    return () => { window.removeEventListener('hashchange', on); window.removeEventListener('popstate', on); };
  }, []);
  const goTab = useCallback((t: Tab) => { if (t !== tabOf()) { location.hash = `#/${t}`; } setTab(t); window.scrollTo({ top: 0 }); }, []);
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
  const tr = useTrading(user.subscribed && linkedOk);
  const stepIndex = user.subscribed ? (linkedOk ? 4 : 3) : 1;
  const shown: StepKey = view || STEPS[stepIndex].key;
  const lastPaid = history?.find((p) => p.status === 'paid') || null;
  const endedOn = !user.subscribed && user.subscriptionUntil ? user.subscriptionUntil : null;
  const acct = broker.data?.account;
  const flags: Partial<Record<Tab, 'on' | 'warn'>> = {
    ...(acct?.botRunning ? { bot: 'on' as const } : {}),
    ...(user.subscribed && acct && acct.hasAccount && (acct.status === 'error' || acct.status === 'reconnecting') ? { mt5: 'warn' as const } : {}),
    ...(!user.subscribed ? { plan: 'warn' as const } : {}),
  };
  const activate = (
    <Activate key={open?.id || 'new'} cfg={cfg} plans={plans} user={user} existing={open} endedOn={endedOn} onPaid={(u) => { setUser(u); setView('confirmed'); goTab('home'); load(); }} />
  );
  const firstName = user.name.split(' ')[0];
  const lockedText = 'Activate your account to unlock this.';

  let body: ReactNode;
  if (tab === 'home') {
    const dashboard = shown === 'run' && linkedOk;
    body = (
      <>
        <div className="hello rise"><h1>Hi, {firstName}</h1></div>
        {!dashboard && <Stepper current={shown === 'confirmed' ? 2 : stepIndex} />}
        <div className="dash-grid">
          <div className="dash-main">
            {history === null ? <div className="panel" aria-busy="true"><span className="shimmer tall" /></div> : (
              <>
                {shown === 'activate' && !user.subscribed && activate}
                {shown === 'confirmed' && <Confirmed user={user} last={lastPaid} onNext={() => setView('connect')} />}
                {shown === 'connect' && <Connect cfg={cfg} b={broker} onConnected={() => { setView(null); goTab('bot'); }} />}
                {shown === 'run' && <HomeDash b={broker} tr={tr} user={user} go={goTab} />}
              </>
            )}
          </div>
          <div className="dash-side">{dashboard ? <HomeSide b={broker} tr={tr} user={user} go={goTab} planDays={Math.max(lastPaid?.days || 0, 1)} /> : <SideNext at={shown} />}</div>
        </div>
      </>
    );
  } else if (tab === 'bot') {
    body = (
      <>
        <PageHead title="Bot" />
        {user.subscribed
          ? <BotPage b={broker} tr={tr} support={cfg.support} symbols={symbols} subscribed={user.subscribed} go={goTab} />
          : <Locked title="Run the bot" text={lockedText} onGo={() => goTab('plan')} />}
      </>
    );
  } else if (tab === 'mt5') {
    body = (
      <>
        <PageHead title="MT5 account" sub="Link your broker account. The bot trades on it for you." />
        {user.subscribed
          ? <Connect cfg={cfg} b={broker} onConnected={() => goTab('bot')} />
          : <Locked title="Connect MT5" text={lockedText} onGo={() => goTab('plan')} />}
      </>
    );
  } else if (tab === 'plan') {
    body = (
      <>
        <PageHead title="Plan" sub={user.subscribed ? 'Your activation and payment history.' : 'Pay the activation fee on the blockchain.'} />
        <div className="dash-grid">
          <div className="dash-main">
            {history === null ? <div className="panel" aria-busy="true"><span className="shimmer tall" /></div> : (user.subscribed ? <Subscription user={user} history={history} /> : activate)}
            {user.subscribed && history && history.length > 0 && <History history={history} />}
          </div>
          <div className="dash-side">
            {!user.subscribed && <section className="sum" aria-labelledby="sub-h"><div className="sum-top"><h3 id="sub-h">Subscription</h3><span className="state idle"><i className="dot" />{endedOn ? 'Ended' : 'Not active'}</span></div><p className="muted small">{endedOn ? `Your plan ended on ${fmtDate(endedOn)}. Renew to switch your account back on.` : 'Pay the activation fee to switch your account on.'}</p></section>}
            {symbols.length > 0 && (
              <Disclosure id="sym-h2" title="Pairs the bot may trade" meta={String(symbols.length)}>
                <ul className="pairs-grid">{symbols.map((s) => <li key={s.name} title={s.label}>{s.name}</li>)}</ul>
              </Disclosure>
            )}
            {!user.subscribed && history && history.length > 0 && <History history={history} />}
          </div>
        </div>
      </>
    );
  } else {
    body = (<><PageHead title="Profile" sub="Your details, support and the risk warning." /><Profile cfg={cfg} user={user} onLogout={onLogout} /></>);
  }
  return (
    <div className="dash">
      {body}
      <TabBar tab={tab} go={goTab} flags={flags} brand={cfg.brandName} user={user} />
    </div>
  );
}
