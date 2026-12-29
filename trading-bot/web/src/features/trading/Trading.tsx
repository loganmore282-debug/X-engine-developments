// The trading screens: the home dashboard, open positions, trade history, performance, and the emergency stop.
// All figures come from the server (GET /broker/overview, /positions, /trades, /performance); nothing here is invented.
// Live events (`trade`, `bot`, `broker`) and a short poll keep them fresh while the page is open.
import { strategyName } from '../../core/strategies';
import { navigate } from '../../core/route';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../core/api';
import { onLive } from '../../core/live';
import { useQuery } from '../../core/query';
import { HomeSkeleton } from '../../components/Skeleton';
import { ErrorBlock } from '../../components/ui';
import { Btn } from '../../components/Btn';
import { Icon } from '../../components/Icon';
import { AreaLine, DayBars, Ring } from '../../components/Charts';
import { ago, dt, n2, pct, priceOf, reasonOf, signed, tone } from '../../core/fmt';
import { useT } from '../../core/i18n';
import { cx, daysLeft, fmtDate, isYearly, useLock } from '../../core/util';
import type { ActivityItem, BrokerAccount, User } from '../../core/types';
import type { useBroker } from '../broker/Broker';

export interface Totals { closedProfit: number; open: number; closed: number; wins: number; losses: number; winRate: number | null; avgWin: number | null; avgLoss: number | null; profitFactor: number | null; riskReward: number | null; maxDrawdownPct: number | null; bestPair: { symbol: string; profit: number } | null; worstPair: { symbol: string; profit: number } | null }
export interface Overview {
  linked: boolean; stale: boolean; lastSyncAt: string | null; floating: number | null;
  account: { balance: number | null; equity: number | null; margin: number | null; freeMargin: number | null; marginLevel: number | null; currency: string; leverage: number | null; type: string | null; broker?: string; server?: string; login?: string } | null;
  link: { state: string; botRunning: boolean; error: { title: string; message: string } | null };
  today: { closed: number; floating: number | null; total: number | null } | null; totals: Totals;
  growth?: { trades: number; start: number; best: number; gain: number; gainPercent: number; fallPercent: number; sizePercent: number; state: 'full' | 'careful' | 'guard' | 'fixed' | 'small' } | null;
  bot: { running: boolean; since: string | null; runningSeconds: number | null; lastTrade: { symbol: string; side: string; profit: number | null; closedAt: string } | null; lastDecisionAt: string | null };
}
export interface Position { id: string; symbol: string; brokerSymbol: string; side: 'buy' | 'sell'; lots: number; entry: number; current: number | null; sl: number | null; tp: number | null; profit: number; swap: number; openedAt: string; source: 'bot' | 'other'; care?: { firstSl: number | null; r: number | null; riskOff: boolean; banked: number | null; extended: number; steps?: number; tps?: number[] | null } | null }
export interface TradeRow { id: string; symbol: string; strategy?: string; side: 'buy' | 'sell'; lots: number; entry: number | null; sl: number | null; tp: number | null; status: 'open' | 'pending' | 'closed'; openedAt: string | null; closedAt: string | null; closePrice: number | null; profit: number | null; closeReason: string | null; closeCode?: string | null; steps?: number; checks?: Record<string, number> | null; resultPending: boolean; confluence: string; grade?: 'strong' | 'fair' | null; reasons?: string[] }
interface Perf { range: string; daily: { date: string; profit: number; trades: number }[]; cumulative: { date: string; value: number }[]; equity: { t: string; equity: number }[]; byStrategy?: { strategy: string; trades: number; winRate: number | null; profit: number }[]; byPair: { symbol: string; trades: number; wins: number; profit: number; winRate: number | null }[]; monthly: { month: string; profit: number; trades: number }[]; summary: Totals }

// One place that loads the account figures and open positions and keeps them current. Both come from the shared query cache:
// a reload paints the last figures at once, a live `trade` / `bot` / `broker` event or a 15 s tick refreshes them, and every screen asking shares one request.
export function useTrading(on: boolean) {
  const o = { enabled: on, staleMs: 10000, live: ['trade', 'bot', 'broker'], pollMs: 15000 };
  const ovQ = useQuery<Overview & { status: string }>('broker:overview', () => api('/broker/overview'), o);
  const posQ = useQuery<{ positions: Position[] }>('broker:positions', () => api('/broker/positions'), o);
  const reload = useCallback(() => { ovQ.refetch(); posQ.refetch(); }, [ovQ.refetch, posQ.refetch]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { ov: ovQ.data ?? null, pos: posQ.data ? posQ.data.positions : posQ.error ? [] : null, failed: !!ovQ.error && !ovQ.data, reload };
}
export type Trading = ReturnType<typeof useTrading>;

function Empty({ icon, title, text }: { icon: 'candles' | 'history' | 'chart' | 'trade'; title: string; text?: string }) {
  return <div className="x-empty"><span className="x-empty-ic"><Icon name={icon} size={22} /></span><b>{title}</b>{text && <p>{text}</p>}</div>;
}
function Card({ title, aside, children, className }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cx('x-card', className)}>{(title || aside) && <header className="x-card-h">{title && <h2>{title}</h2>}{aside}</header>}{children}</section>;
}

// ---------- Home: how the account has grown through the bot, and what the bot does with it (engine/growth.js) ----------
const GROW_NOTE = { full: 'Strong setups get your full trade size, the others a little less.', careful: 'Below its best, so trades are smaller until it is won back.', guard: 'Half of a good day was given back, so trades are half size until tomorrow.', fixed: '', small: 'On a small account every trade is the smallest lot, 0.01.' };
function Growth({ g, cur, balance }: { g: NonNullable<Overview['growth']>; cur: string; balance: number }) {
  const t = useT(); const top = Math.max(g.best, balance); const low = Math.min(g.start, balance); const at = (v: number) => `${top > low ? (100 * (v - low)) / (top - low) : 0}%`;
  if (!g.trades) return <Card title={t('Account growth')}><p className="gr-note">{t('This starts with the first trade the bot closes.')}</p></Card>;
  return (
    <Card title={t('Account growth')} className="gr">
      <p className="gr-top"><b className={tone(g.gain)}>{signed(g.gainPercent)}%</b><span>{signed(g.gain)} {cur}<small>{t('since the bot started')}</small></span></p>
      <div className="gr-bar" aria-hidden="true"><i className={tone(g.gain)} style={{ insetInlineStart: at(Math.min(g.start, balance)), insetInlineEnd: `calc(100% - ${at(Math.max(g.start, balance))})` }} /><em style={{ insetInlineStart: at(g.start) }} /></div>
      <dl className="gr-rows">
        <div><dt>{t('Started with')}</dt><dd>{n2(g.start)}</dd></div>
        <div><dt>{t('Highest')}</dt><dd>{n2(top)}</dd></div>
        <div><dt>{t('Trade size')}</dt><dd>{g.state === 'small' ? t('Smallest') : g.sizePercent >= 100 ? t('Full') : `${g.sizePercent}%`}</dd></div>
      </dl>
      {GROW_NOTE[g.state] && <p className="gr-note">{t(GROW_NOTE[g.state])}</p>}
    </Card>
  );
}

// ---------- Home: the account at a glance ----------
function Spark({ values }: { values: number[] }) { return values.length < 2 ? null : <div className="x-hero-spark"><AreaLine level values={values} height={72} label="Equity over the last 7 days" /></div>; }

export function HomeDash({ b, tr, user, go }: { b: ReturnType<typeof useBroker>; tr: Trading; user: User; go: (t: 'bot' | 'mt5' | 'history' | 'me') => void }) {
  const a = b.data?.account; const ov = tr.ov;
  const perf = useQuery<Perf>('broker:perf:7d', () => api('/broker/performance?range=7d'), { staleMs: 60000, live: ['trade'] });
  const eq = ov?.account?.equity; const spark = perf.data ? [...perf.data.equity.map((e) => e.equity), ...(typeof eq === 'number' ? [eq] : [])] : [];   // ends at this moment, so its colour and the figure above it agree
  if (!a || !ov) return tr.failed ? <div className="x-card"><ErrorBlock text="We could not load your account figures." onRetry={tr.reload} /></div> : <HomeSkeleton title={false} />;
  const x = ov.account; const cur = x?.currency || ''; const bad = a.status === 'error' || a.status === 'reconnecting';
  const type = (x?.type || a.accountType) === 'demo' ? 'Demo' : (x?.type || a.accountType) === 'real' ? 'Real' : '';
  const t = ov.totals; const today = ov.today?.total ?? null;
  return (
    <div className="x-home">
      <section className="hero-card x-hero" aria-label="Your account">
        <div className="x-hero-top">
          <span className="hc-acct"><i className={bad ? 'off' : ''} aria-hidden="true" />MT5{type ? ` · ${type}` : ''} <small>#{a.login}</small></span>
          <span className={cx('hc-pill', a.botRunning && 'on')}>{a.botRunning ? 'Bot running' : 'Bot stopped'}</span>
        </div>
        <p className="hc-label">Equity</p>
        <p className="hc-big"><b>{n2(x?.equity)}</b><span>{cur}</span></p>
        <div className="x-hero-chips">
          <span className={cx('x-chip', tone(today))}>Today {signed(today)} {cur}</span>
          {ov.floating != null && <span className={cx('x-chip', tone(ov.floating))}>Open {signed(ov.floating)}</span>}
        </div>
        <Spark values={spark} />
        <dl className="x-hero-rows">
          <div><dt>Balance</dt><dd>{n2(x?.balance)}</dd></div>
          <div><dt>Free margin</dt><dd>{n2(x?.freeMargin)}</dd></div>
          <div><dt>Margin level</dt><dd>{x?.marginLevel != null ? `${n2(x.marginLevel, 0)}%` : '—'}</dd></div>
          <div><dt>Leverage</dt><dd>{x?.leverage ? `1:${x.leverage}` : '—'}</dd></div>
        </dl>
        {bad && <p className="hc-note"><Icon name="warn" size={16} />{a.status === 'reconnecting' ? 'The MT5 link dropped and is reconnecting by itself.' : 'Your MT5 link needs attention.'}</p>}
        {ov.stale && !bad && <p className="x-stale">Showing the last figures we could read. Updating.</p>}
        <div className="hc-actions"><button className="btn primary" onClick={() => go('bot')}>Open the bot<Icon name="arrow" size={16} /></button><button className="btn ghost" onClick={() => go('mt5')}>MT5 account</button></div>
        <span className="sr-only">Plan: {daysLeft(user.subscriptionUntil)} days left.</span>
      </section>

      {ov.growth && x?.balance != null && <Growth g={ov.growth} cur={cur} balance={x.balance} />}

      <div className="x-tiles">
        <div className="x-tile"><span>Closed profit</span><b className={tone(t.closedProfit)}>{signed(t.closedProfit)}</b><small>{t.closed} {t.closed === 1 ? 'trade' : 'trades'}</small></div>
        <div className="x-tile"><span>Open trades</span><b>{tr.pos ? tr.pos.length : t.open}</b><small className={tone(ov.floating)}>{ov.floating != null ? `${signed(ov.floating)} floating` : 'right now'}</small></div>
        <div className="x-tile"><span>Win rate</span><b>{pct(t.winRate)}</b><small>{t.wins} won · {t.losses} lost</small></div>
        <div className="x-tile"><span>Profit factor</span><b>{t.profitFactor != null ? n2(t.profitFactor) : '—'}</b><small>{t.profitFactor != null ? 'wins ÷ losses' : 'needs a win and a loss'}</small></div>
      </div>

      <Card title="Open trades" aside={<span className="x-count">{tr.pos?.length ?? 0}</span>}><PositionList pos={tr.pos} compact /></Card>
      <Card title="Recent trades" aside={<button className="x-link" onClick={() => go('history')}>See all</button>}><TradeList limit={5} compact /></Card>
    </div>
  );
}

// The right-hand column of Home: the bot, the plan, what it just did.
export function HomeSide({ b, tr, user, go, planDays }: { b: ReturnType<typeof useBroker>; tr: Trading; user: User; go: (t: 'bot' | 'mt5' | 'history' | 'me') => void; planDays: number }) {
  const [feed, setFeed] = useState<ActivityItem[]>([]);
  useEffect(() => {
    let off = () => {}; api<{ activity: ActivityItem[] }>('/broker/activity').then((r) => setFeed(r.activity.slice(0, 6))).catch(() => {});
    off = onLive('activity', (it: ActivityItem) => setFeed((f) => [it, ...f].slice(0, 6))); return () => off();
  }, []);
  const left = daysLeft(user.subscriptionUntil); const total = Math.max(planDays, left, 1);
  return (
    <>
      <BotCard b={b} tr={tr} />
      <Card title="Your plan">
        <div className="x-plan">
          <Ring value={left / total} size={84} stroke={8} label={`${left} of ${total} days left`}><b>{left}</b><span>{left === 1 ? 'day' : 'days'}</span></Ring>
          <div><b>{isYearly(total) ? 'Annual' : 'Active plan'}</b><p>Active until {fmtDate(user.subscriptionUntil)}</p><button className="x-link" onClick={() => navigate('#/me/plan')}>View plan</button></div>
        </div>
      </Card>
      <Card title="Latest activity" aside={<button className="x-link" onClick={() => go('bot')}>Open</button>}>
        {feed.length === 0 ? <Empty icon="history" title="Nothing yet" text="The bot writes here when it opens a trade, moves a stop, or skips one." /> : (
          <ul className="x-feed">{feed.map((it, i) => <li key={it.at + i} className={it.level}><i aria-hidden="true" /><div><span>{it.message}</span><small>{ago(it.at)}</small></div></li>)}</ul>
        )}
      </Card>
    </>
  );
}

// Start, stop and the emergency stop, in one card.
export function BotCard({ b, tr }: { b: ReturnType<typeof useBroker>; tr: Trading }) {
  const a = b.data?.account; const lock = useLock(); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  if (!a) return null;
  const live = a.status === 'connected'; const sub = b.data?.subscribed;
  const toggle = (start: boolean) => lock(async () => { setBusy(true); setErr(''); try { const r = await api<{ account: BrokerAccount }>(start ? '/broker/bot/start' : '/broker/bot/stop', {}); b.set(r.account); tr.reload(); } catch (e) { setErr((e as Error).message); b.reload(); } finally { setBusy(false); } });
  const since = tr.ov?.bot.since; const last = tr.ov?.bot.lastDecisionAt;
  return (
    <Card title="Bot" aside={<span className={cx('state', a.botRunning ? 'ok' : 'idle')}><i className={cx('dot', a.botRunning && 'live')} aria-hidden="true" />{a.botRunning ? 'Running' : 'Stopped'}</span>}>
      <p className="x-bot-line">{a.botRunning ? (since ? `Running since ${dt(since)}.` : 'Running.') : 'The bot is stopped and opening no new trades.'}{last ? ` Last look at the market ${ago(last)}.` : ''}</p>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {a.botRunning
        ? <Btn className="wide" onClick={() => toggle(false)} busy={busy}>Stop the bot</Btn>
        : <Btn className="primary wide" onClick={() => toggle(true)} busy={busy} disabled={!sub || !live}>Start the bot</Btn>}
      {!a.botRunning && !live && <p className="muted small">Waiting for the MT5 link to come back.</p>}
      <EmergencyStop b={b} tr={tr} />
    </Card>
  );
}

export function EmergencyStop({ b, tr }: { b: ReturnType<typeof useBroker>; tr: Trading }) {
  const [open, setOpen] = useState(false); const [closeAll, setCloseAll] = useState(false); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const lock = useLock();
  const go = () => lock(async () => {
    setBusy(true); setErr('');
    try {
      const r = await api<{ account: BrokerAccount; closeAll?: { requested: boolean; closed: number; failed: unknown[]; error: string | null } }>('/broker/emergency-stop', { confirm: true, closeAll });
      b.set(r.account); tr.reload(); setOpen(false); setCloseAll(false);
      const c = r.closeAll; setMsg(c && c.requested ? (c.error ? 'The bot is stopped. We could not read your open trades to close them. They keep their stop-loss and take-profit.' : `The bot is stopped. ${c.closed} ${c.closed === 1 ? 'trade' : 'trades'} closed${c.failed.length ? `, ${c.failed.length} could not be closed` : ''}.`) : 'The bot is stopped. Trades already open keep their stop-loss and take-profit.');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  });
  return (
    <div className="x-estop">
      {msg && <div className="note info" role="status"><Icon name="check" size={16} />{msg}</div>}
      {!open ? <button className="x-danger-link" onClick={() => { setOpen(true); setMsg(''); }}><Icon name="power" size={16} />Emergency stop</button> : (
        <div className="x-estop-box" role="alertdialog" aria-label="Emergency stop">
          <b>Stop the bot right now?</b>
          <p>It will not open anything new. By default, open trades keep their stop-loss and take-profit. Open scalps without a stop-loss are closed.</p>
          <label className="x-check"><input type="checkbox" checked={closeAll} onChange={(e) => setCloseAll(e.target.checked)} /><span>Also close the trades this bot opened</span></label>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          <div className="x-estop-actions"><Btn className="danger" onClick={go} busy={busy}>{closeAll ? 'Stop and close trades' : 'Stop the bot'}</Btn><button className="btn ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</button></div>
        </div>
      )}
    </div>
  );
}

// ---------- Open positions ----------
// Where price stands between the stop and the target, and what the bot has already done for the trade.
function TradeCare({ p }: { p: Position }) {
  const t = useT(); const { sl, tp, current: c, care } = p; if (!sl || !tp || c == null || sl === tp) return null;
  const at = (v: number) => Math.min(100, Math.max(0, 100 * (v - sl) / (tp - sl))); const now = at(c); const start = at(p.entry); const up = (c - p.entry) * (p.side === 'buy' ? 1 : -1) >= 0;
  const steps = care?.steps || 0; const tps = care?.tps?.length === 2 ? care.tps : null;
  const done = care ? [care.riskOff && t('Risk off'), care.banked && t('{n} lots banked', { n: care.banked }), care.extended > 0 && t('Target moved on')].filter(Boolean) as string[] : [];
  return (
    <div className="tc">
      <div className="tc-bar" role="img" aria-label={t('{n} percent of the way from the stop-loss to the target', { n: Math.round(now) })}><i className={up ? 'pos' : 'neg'} style={{ insetInlineStart: `${Math.min(now, start)}%`, width: `${Math.abs(now - start)}%` }} /><u style={{ insetInlineStart: `${start}%` }} />{tps?.map((v, i) => <s key={i} className={i < steps ? 'hit' : ''} style={{ insetInlineStart: `${at(v)}%` }} />)}<b className={up ? 'pos' : 'neg'} style={{ insetInlineStart: `${now}%` }} /></div>
      {tps ? <ol className="tc-t">
        <li className={care?.riskOff ? 'hit' : 'sl'}><span>{t('Stop')}</span><b>{priceOf(p.symbol, sl)}</b></li>
        {[...tps, tp].map((v, i) => <li key={i} className={i < steps ? 'hit' : ''}><span>{i < steps && <Icon name="check" size={13} />}TP{i + 1}</span><b>{priceOf(p.symbol, v)}</b></li>)}
      </ol> : <div className="tc-x"><span>{t('Stop')}</span><span>{t('Target')}</span></div>}
      {done.length > 0 && <ul className="tc-done">{done.map((x) => <li key={x}><Icon name="check" size={14} />{x}</li>)}</ul>}
    </div>
  );
}
export function PositionList({ pos, compact }: { pos: Position[] | null; compact?: boolean }) {
  if (pos === null) return <span className="shimmer tall" />;
  if (!pos.length) return <Empty icon="candles" title="No open trades" text="Open trades appear here with their live profit." />;
  return (
    <ul className="x-rows">
      {pos.map((p) => (
        <li key={p.id} className="x-row">
          <div className="x-row-main"><b>{p.symbol}</b><span className={cx('x-side', p.side)}>{p.side === 'buy' ? 'Buy' : 'Sell'}</span><small>{p.lots} lots{p.source === 'other' ? ' · not opened by the bot' : ''}</small></div>
          <div className="x-row-meta"><span>{priceOf(p.symbol, p.entry)} → {priceOf(p.symbol, p.current)}</span>{!compact && (!!p.sl || !!p.tp) && !(p.sl && p.tp && p.care?.tps) && <span>SL {priceOf(p.symbol, p.sl)} · TP {priceOf(p.symbol, p.tp)}</span>}{!compact && <span>Opened {dt(p.openedAt)}</span>}</div>
          <div className={cx('x-row-pl', tone(p.profit))}>{signed(p.profit)}</div>
          {!compact && <TradeCare p={p} />}
        </li>
      ))}
    </ul>
  );
}

// ---------- Trade history ----------
export function TradeList({ limit = 20, compact, status = 'closed', filterBar }: { limit?: number; compact?: boolean; status?: 'open' | 'closed' | 'all'; filterBar?: boolean }) {
  const [st, setSt] = useState(status); const [rows, setRows] = useState<TradeRow[] | null>(null); const [next, setNext] = useState<string | null>(null); const [more, setMore] = useState(false);
  const load = useCallback(() => api<{ trades: TradeRow[]; nextCursor: string | null }>(`/broker/trades?status=${st}&limit=${limit}`).then((r) => { setRows(r.trades); setNext(r.nextCursor); }).catch(() => setRows((x) => x ?? [])), [st, limit]);
  const loadRef = useRef(load); loadRef.current = load;
  useEffect(() => { setRows(null); load(); }, [load]);
  useEffect(() => { let t: number | undefined; const off = onLive('trade', () => { window.clearTimeout(t); t = window.setTimeout(() => loadRef.current(), 600); }); return () => { window.clearTimeout(t); off(); }; }, []);
  const loadMore = async () => { if (!next || more) return; setMore(true); try { const r = await api<{ trades: TradeRow[]; nextCursor: string | null }>(`/broker/trades?status=${st}&limit=${limit}&cursor=${encodeURIComponent(next)}`); setRows((x) => [...(x || []), ...r.trades]); setNext(r.nextCursor); } finally { setMore(false); } };
  return (
    <>
      {filterBar && <div className="x-seg" role="tablist" aria-label="Filter trades">{(['closed', 'open', 'all'] as const).map((k) => <button key={k} role="tab" aria-selected={st === k} className={cx(st === k && 'on')} onClick={() => setSt(k)}>{k === 'closed' ? 'Closed' : k === 'open' ? 'Open' : 'All'}</button>)}</div>}
      {rows === null ? <span className="shimmer tall" /> : !rows.length ? <Empty icon="history" title={st === 'open' ? 'No open trades' : 'No trades yet'} text="When the bot closes a trade, the result shows here." /> : (
        <ul className="x-rows">
          {rows.map((t) => (
            <li key={t.id} className="x-row">
              <div className="x-row-main"><b>{t.symbol}</b><span className={cx('x-side', t.side)}>{t.side === 'buy' ? 'Buy' : 'Sell'}</span><small>{t.lots} lots{t.confluence ? ` · ${t.confluence} signals` : ''}</small></div>
              <div className="x-row-meta">
                <span>{priceOf(t.symbol, t.entry)}{t.status === 'closed' ? ` → ${priceOf(t.symbol, t.closePrice)}` : ''}</span>
                {!compact && <span>{t.status === 'closed' ? `${dt(t.openedAt)} – ${dt(t.closedAt)}` : `Opened ${dt(t.openedAt)}`}</span>}
                {t.status === 'closed' && reasonOf(t.closeReason) && <span>{reasonOf(t.closeReason, t.profit, t.closeCode)}</span>}
              </div>
              <div className={cx('x-row-pl', tone(t.profit))}>{t.status !== 'closed' ? <span className="x-pill">{t.status === 'pending' ? 'Sending' : 'Open'}</span> : t.profit != null ? signed(t.profit) : <span className="x-pill" title="We are still reading the result from your broker">Pending</span>}</div>
            </li>
          ))}
        </ul>
      )}
      {next && <Btn className="wide" onClick={loadMore} busy={more}>Load more</Btn>}
    </>
  );
}

// ---------- Performance ----------
const RANGES: { k: string; l: string }[] = [{ k: '7d', l: '7 days' }, { k: '30d', l: '30 days' }, { k: '90d', l: '90 days' }, { k: 'all', l: 'All' }];
export function Performance({ currency }: { currency: string }) {
  const [range, setRange] = useState('30d');
  const q = useQuery<Perf>(`broker:perf:${range}`, () => api(`/broker/performance?range=${range}`), { staleMs: 30000, live: ['trade'] });
  const p = q.data ?? null; const failed = !!q.error && !p; const load = () => { q.refetch(); };
  const s = p?.summary;
  return (
    <div className="x-perf">
      <div className="x-seg" role="tablist" aria-label="Period">{RANGES.map((r) => <button key={r.k} role="tab" aria-selected={range === r.k} className={cx(range === r.k && 'on')} onClick={() => setRange(r.k)}>{r.l}</button>)}</div>
      {failed ? <div className="note warn" role="alert"><Icon name="warn" size={16} />We could not load your results. <button className="x-link" onClick={load}>Try again</button></div> : !p || !s ? <span className="shimmer tall" /> : (s.closed === 0 && !p.daily.length ? <Card><Empty icon="chart" title="No results yet" text="Your charts and statistics appear after the bot closes its first trades." /></Card> : (
        <>
          <div className="x-tiles">
            <div className="x-tile"><span>Net profit</span><b className={tone(s.closedProfit)}>{signed(s.closedProfit)}</b><small>{currency}</small></div>
            <div className="x-tile"><span>Win rate</span><b>{pct(s.winRate)}</b><small>{s.wins} won · {s.losses} lost</small></div>
            <div className="x-tile"><span>Profit factor</span><b>{s.profitFactor != null ? n2(s.profitFactor) : '—'}</b><small>{s.riskReward != null ? `${n2(s.riskReward)} reward for 1 risk` : 'needs a win and a loss'}</small></div>
            <div className="x-tile"><span>Biggest fall</span><b>{s.maxDrawdownPct != null ? `${n2(s.maxDrawdownPct, 1)}%` : '—'}</b><small>from a peak</small></div>
          </div>
          <Card title="Profit over time"><AreaLine values={p.cumulative.map((c) => c.value)} height={150} label="Running profit over the period" /></Card>
          <Card title="Profit each day"><DayBars days={p.daily} label="Profit or loss for each day" />
            {p.daily.length > 0 && <div className="x-axis"><span>{p.daily[0].date.slice(5)}</span><span>{p.daily[p.daily.length - 1].date.slice(5)}</span></div>}</Card>
          {p.byPair.length > 0 && (
            <Card title="By pair">
              <ul className="x-rows">{p.byPair.map((r) => (
                <li key={r.symbol} className="x-row"><div className="x-row-main"><b>{r.symbol}</b><small>{r.trades} {r.trades === 1 ? 'trade' : 'trades'}</small></div><div className="x-row-meta"><span>Win rate {pct(r.winRate)}</span></div><div className={cx('x-row-pl', tone(r.profit))}>{signed(r.profit)}</div></li>
              ))}</ul>
            </Card>
          )}
          {!!p.byStrategy?.length && (
            <Card title="By strategy">
              <ul className="x-rows">{p.byStrategy.map((r) => (
                <li key={r.strategy} className="x-row"><div className="x-row-main"><b>{strategyName(r.strategy) || r.strategy}</b><small>{r.trades} {r.trades === 1 ? 'trade' : 'trades'}</small></div><div className="x-row-meta"><span>Win rate {pct(r.winRate)}</span></div><div className={cx('x-row-pl', tone(r.profit))}>{signed(r.profit)}</div></li>
              ))}</ul>
            </Card>
          )}
          {p.monthly.length > 0 && <Card title="By month"><ul className="x-rows">{p.monthly.map((m) => <li key={m.month} className="x-row"><div className="x-row-main"><b>{m.month}</b><small>{m.trades} {m.trades === 1 ? 'trade' : 'trades'}</small></div><div className="x-row-meta" /><div className={cx('x-row-pl', tone(m.profit))}>{signed(m.profit)}</div></li>)}</ul></Card>}
          <p className="muted small x-note">Past results do not predict future results. Trading carries a high risk of loss.</p>
        </>
      ))}
    </div>
  );
}
