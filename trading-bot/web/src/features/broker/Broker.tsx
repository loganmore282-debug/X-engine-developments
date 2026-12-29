// Step 4 and 5 of the dashboard: link the user's MT5 account, see it live, and start or stop the bot.
// Everything shown here comes from the server (GET /broker/status) and is kept fresh by the live events `broker` and `bot`.
// The user's MT5 password is typed once, sent to our server over HTTPS, and never shown or stored in the browser.
import { MODES, modeInfo, modeNow, type ModeId } from '../../core/modes';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../core/api';
import { onLive } from '../../core/live';
import { setQueryData, useQuery } from '../../core/query';
import { Icon } from '../../components/Icon';
import { cx, supportOf, useLock } from '../../core/util';
import type { ActivityItem, BotFeed, BotSettings, BrokerAccount, BrokerStatus, Config } from '../../core/types';
import { Flight } from '../../components/Loader';
import { Btn } from '../../components/Btn';
import { Learning } from './Learning';
import { Looks } from './Looks';
import { STRATEGIES } from '../../core/strategies';

// The MT5 link, from the shared query cache. The live `broker` and `bot` events patch it in place at once; `bot` and `subscription` also read it again.
const BKEY = 'broker:status';
export function useBroker(enabled: boolean) {
  const q = useQuery<BrokerStatus>(BKEY, () => api<BrokerStatus>('/broker/status'), { enabled, staleMs: 20000, live: ['bot', 'subscription'] });
  useEffect(() => {
    if (!enabled) return;
    const offB = onLive('broker', (acct: BrokerAccount) => setQueryData<BrokerStatus>(BKEY, (d) => (d ? { ...d, account: acct } : (d as unknown as BrokerStatus))));
    const offBot = onLive('bot', (e: { running: boolean; reason?: string; message?: string }) => setQueryData<BrokerStatus>(BKEY, (d) => (d ? { ...d, account: { ...d.account, botRunning: e.running, botStoppedReason: e.reason || '' } } : (d as unknown as BrokerStatus))));
    return () => { offB(); offBot(); };
  }, [enabled]);
  const { refetch, setData } = q;
  const reload = useCallback(() => { refetch(); }, [refetch]);
  const set = useCallback((account: BrokerAccount) => setData((d) => (d ? { ...d, account } : (d as unknown as BrokerStatus))), [setData]);
  return { data: q.data ?? null, failed: !!q.error && !q.data, reload, set };
}

const money = (n: number | undefined, cur?: string) => (n == null || !Number.isFinite(n) ? '—' : `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? ' ' + cur : ''}`);
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

// The status is still loading: a grey block, or (if the server could not be reached) a plain message with a retry button instead of a grey block that never ends.
function Waiting({ b }: { b: ReturnType<typeof useBroker> }) {
  if (!b.failed) return <div className="panel" aria-busy="true"><span className="shimmer tall" /></div>;
  return (
    <div className="panel">
      <div className="note warn" role="alert"><Icon name="warn" size={16} /><div><b>We could not load your MT5 details</b><div>Check your internet connection and try again. Nothing was changed.</div></div></div>
      <div className="row-actions"><button className="btn" onClick={() => b.reload()}>Try again</button></div>
    </div>
  );
}

function ErrorCard({ a }: { a: BrokerAccount }) {
  if (!a.error) return null;
  return (
    <div className={cx('note', a.status === 'reconnecting' ? 'warn' : 'bad')} role="alert">
      <Icon name="warn" size={16} />
      <div><b>{a.error.title}</b><div>{a.error.message}</div>
        {a.status === 'reconnecting' && <small className="muted">Reconnecting by itself{a.nextRetryAt ? ` · next try ${when(a.nextRetryAt)}` : ''}. Trades you already have keep their stop-loss and take-profit.</small>}
      </div>
    </div>
  );
}

export function Stats({ a }: { a: BrokerAccount }) {
  const x = a.account;
  return (
    <div className="acct">
      <div className="acct-top">
        <span className={cx('state', a.status === 'connected' ? 'ok' : a.status === 'error' ? 'bad' : 'wait')}><i className="dot" aria-hidden="true" />{a.status === 'connected' ? 'Connected' : a.status === 'reconnecting' ? 'Reconnecting' : a.status === 'error' ? 'Needs attention' : 'Connecting'}</span>
        {a.accountType && <span className={cx('tag', a.accountType)}>{a.accountType === 'demo' ? 'Demo account' : a.accountType === 'real' ? 'Real account' : 'Contest account'}</span>}
        <small>#{a.login} · {a.server}</small>
      </div>
      <dl className="acct-grid">
        <div><dt>Balance</dt><dd>{money(x?.balance, x?.currency)}</dd></div>
        <div><dt>Equity</dt><dd>{money(x?.equity, x?.currency)}</dd></div>
        <div><dt>Free margin</dt><dd>{money(x?.freeMargin, x?.currency)}</dd></div>
        <div><dt>Leverage</dt><dd>{x?.leverage ? `1:${x.leverage}` : '—'}</dd></div>
      </dl>
    </div>
  );
}

// The first connection: MetaTrader 5 is started for this account in the cloud, which can take some minutes. It goes on by itself when the page is closed.
const STAGES = [{ k: 'preparing', l: 'Preparing your secure connection' }, { k: 'starting', l: 'Starting MetaTrader 5' }, { k: 'signing_in', l: 'Signing in at your broker' }] as const;
function Connecting({ a, onCancel, busy }: { a: BrokerAccount; onCancel: () => void; busy: boolean }) {
  const at = Math.max(0, STAGES.findIndex((x) => x.k === a.stage));
  return (
    <div className="cn" role="status">
      <Flight size={76} />
      <h2>Connecting to your broker</h2>
      <p className="muted">{a.server} · {a.login}</p>
      <ol>{STAGES.map((x, i) => <li key={x.k} className={i < at ? 'done' : i === at ? 'now' : ''}><span aria-hidden="true">{i < at ? <Icon name="check" size={16} /> : i === at ? <span className="spin" /> : null}</span>{x.l}</li>)}</ol>
      <p className="muted small">{a.error && a.nextRetryAt ? `${a.error.message} Next try ${when(a.nextRetryAt)}.` : 'The first time usually takes 2 to 10 minutes. You can leave this page. We will tell you when it is ready.'}</p>
      <Btn type="button" className="wide" onClick={onCancel} busy={busy}>Cancel</Btn>
    </div>
  );
}

// Browsers that can draw dots over a normal text box (all current phones).
const CAN_MASK = typeof CSS !== 'undefined' && !!CSS.supports && CSS.supports('-webkit-text-security', 'disc');

export function Connect({ cfg, b, onConnected }: { cfg: Config; b: ReturnType<typeof useBroker>; onConnected: () => void }) {
  const a = b.data?.account; const support = supportOf(cfg.support);
  const [sure, setSure] = useState(false); const lock = useLock();
  const [login, setLogin] = useState(''); const [server, setServer] = useState(''); const [pw, setPw] = useState(''); const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [tried, setTried] = useState(false);
  const loginOk = /^\d{4,12}$/.test(login.trim());
  async function submit(e: FormEvent) {
    e.preventDefault(); setTried(true); setErr('');
    if (!loginOk || !server.trim() || !pw) return;
    await lock(async () => {
      setBusy(true);
      try { const r = await api<{ account: BrokerAccount }>('/broker/connect', { login: login.trim(), server: server.trim(), password: pw, platform: 'mt5' }); b.set(r.account); setPw(''); if (r.account.status === 'connected') onConnected(); }
      catch (e2) { setErr((e2 as Error).message); b.reload(); } finally { setBusy(false); }
    });
  }
  // Back from a failed try: the login and server are still there, only the password is asked again.
  useEffect(() => { if (a?.login) setLogin((v) => v || a.login || ''); if (a?.server) setServer((v) => v || a.server || ''); }, [a?.login, a?.server]);
  const disconnect = () => lock(async () => { setBusy(true); try { await api('/broker/disconnect', {}); setSure(false); b.reload(); } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); } });

  if (!b.data) return <Waiting b={b} />;
  if (!b.data.linkAvailable) {
    return (
      <div className="panel">
        <div className="panel-head"><h2 className="panel-h">Connect your MT5 account</h2><span className="state wait"><i className="dot" aria-hidden="true" />Opens after demo testing</span></div>
        <p className="muted">This step is not open yet. We are testing the bot on demo accounts first, and we will tell you the moment connecting opens.</p>
        <dl className="dl-rows text">
          <div><dt>You will need</dt><dd>Your MT5 login number, the broker server name and your trading password</dd></div>
          <div><dt>Where to start</dt><dd>A demo account, so you can watch the bot with no money at risk</dd></div>
          <div><dt>Your money</dt><dd>We never hold it. It stays with your broker</dd></div>
        </dl>
        {support.first && <p className="muted small">Questions meanwhile? <a href={support.first.href} target="_blank" rel="noreferrer">Contact support</a></p>}
      </div>
    );
  }
  const linked = a?.hasAccount && (a.status === 'connected' || a.status === 'reconnecting');
  if (a?.hasAccount && a.status === 'connecting') return <Connecting a={a} onCancel={disconnect} busy={busy} />;
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">{linked ? 'Your MT5 account' : 'Connect your MT5 account'}</h2></div>
      {linked && a ? (
        <>
          <Stats a={a} /><ErrorCard a={a} />
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          {sure ? (
            <div className="note warn" role="alert"><Icon name="warn" size={16} /><div><b>Disconnect this account?</b><div>The bot stops opening new trades. Trades you already have keep their stop-loss and take-profit at your broker.</div>
              <div className="row-actions inline"><Btn onClick={disconnect} busy={busy}>Yes, disconnect</Btn><button className="btn ghost" onClick={() => setSure(false)} disabled={busy}>Keep it connected</button></div></div></div>
          ) : (
            <div className="row-actions"><button className="btn primary" onClick={onConnected}>Back to the bot<Icon name="arrow" size={16} /></button><button className="btn" onClick={() => setSure(true)} disabled={busy}>Disconnect this account</button></div>
          )}
        </>
      ) : (
        <form className="fl" onSubmit={submit} noValidate>
          {a?.error && !err && <ErrorCard a={a} />}
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          {!!a?.error?.suggestions?.length && <div className="sg"><p>Servers with a similar name:</p>{a.error.suggestions.map((x) => <button key={x} type="button" onClick={() => setServer(x)}>{x}</button>)}</div>}
          <p className="muted">The same details you use in MetaTrader 5. Start with a demo account if you can.</p>
          {a?.error?.code === 'credentials_blocked' && <p className="hint"><Icon name="clock" size={15} />Please wait the full hour before you try again. Each wrong try can lock your broker account.</p>}
          <div className={cx('field', tried && !loginOk && 'has-err')}>
            <label htmlFor="mt-login">MT5 login number</label>
            <input id="mt-login" inputMode="numeric" autoComplete="off" value={login} onChange={(e) => setLogin(e.target.value.replace(/\D/g, ''))} placeholder="12345678" aria-invalid={tried && !loginOk} />
            {tried && !loginOk && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter the digits of your login number.</p>}
          </div>
          <div className={cx('field', tried && !server.trim() && 'has-err')}>
            <label htmlFor="mt-server">Broker server</label>
            <input id="mt-server" autoComplete="off" autoCapitalize="none" spellCheck={false} value={server} onChange={(e) => setServer(e.target.value)} placeholder="Exness-MT5Real8" aria-invalid={tried && !server.trim()} />
            <p className="hint"><Icon name="info" size={15} />Copy it exactly as it appears in your MT5 login screen.</p>
            {tried && !server.trim() && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter the broker server name.</p>}
          </div>
          <div className={cx('field', tried && !pw && 'has-err')}>
            <label htmlFor="mt-pw">MT5 trading password</label>
            <span className="pw">
              {/* not a password of this site: a hidden text box, so the phone does not offer to save or fill it */}
              <input id="mt-pw" type={show || CAN_MASK ? 'text' : 'password'} className={cx(!show && CAN_MASK && 'masked')} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} data-lpignore="true" data-1p-ignore="" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={tried && !pw} />
              <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'eyeOff' : 'eye'} size={20} /></button>
            </span>
            <p className="hint"><Icon name="lock" size={15} />Your main trading password, not the investor one. It is stored encrypted.</p>
            {tried && !pw && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter your trading password.</p>}
          </div>
          <Btn className="primary wide lg" busy={busy}>Connect account</Btn>
        </form>
      )}
    </div>
  );
}


// What the bot did and why: loaded once, then kept current by the live `activity` and `trade` events.
export function useBotFeed(enabled: boolean) {
  const [feed, setFeed] = useState<BotFeed | null>(null);
  const load = useCallback(() => api<BotFeed & { status: string }>('/broker/activity').then((r) => setFeed({ activity: r.activity, trades: r.trades, decisions: r.decisions || {}, lock: r.lock || null, learning: r.learning || null })).catch(() => {}), []);
  useEffect(() => { if (enabled) load(); }, [enabled, load]);
  useEffect(() => {
    if (!enabled) return;
    let t: number | undefined; const soon = () => { window.clearTimeout(t); t = window.setTimeout(load, 400); };
    const offA = onLive('activity', (it: ActivityItem) => setFeed((f) => (f ? { ...f, activity: [it, ...f.activity].slice(0, 40) } : f)));
    const offT = onLive('trade', soon); const offL = onLive('look', soon);
    return () => { window.clearTimeout(t); offA(); offT(); offL(); };
  }, [enabled, load]);
  return feed;
}

// How many trades open on one signal: a number between two buttons.
function Count({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="bs-count" role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button>
      <output>{value}</output>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= 10} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

function Settings({ a, b }: { a: BrokerAccount; b: ReturnType<typeof useBroker> }) {
  const lim = b.data?.limits; const cur = a.botSettings; const cy = a.account?.currency; const eq = a.account?.equity;
  const [risk, setRisk] = useState(String(cur?.riskPercent ?? lim?.riskDefault ?? 0.5));
  const tiny = a.small; const [small, setSmall] = useState(!!tiny?.on); useEffect(() => setSmall(!!tiny?.on), [tiny?.on]);
  const demo = typeof a.free === 'boolean'; const [free, setFree] = useState(!!a.free); useEffect(() => setFree(!!a.free), [a.free]);
  const [mode, setMode] = useState<ModeId>(modeNow(a, lim)); const now = modeInfo(mode); const cap = now.risk;
  const [own, setOwn] = useState(!!cur?.lots); const advice = Math.max(0.01, Math.floor((eq || 0) / 1000) / 100);   // 0.01 lots for every 1,000
  const [lots, setLots] = useState(String(cur?.lots || advice)); const [loss, setLoss] = useState(String(cur?.maxLoss ?? 10));
  const [buys, setBuys] = useState(cur?.buys ?? 1); const [sells, setSells] = useState(cur?.sells ?? 1);
  // The page may start from a remembered copy: when the server's answer differs, the form shows the server's settings.
  const saved = JSON.stringify([cur?.mode, cur?.riskPercent, cur?.lots, cur?.maxLoss, cur?.buys, cur?.sells]); const shown = useRef(saved);
  useEffect(() => {
    if (shown.current === saved) return; shown.current = saved;
    setMode(modeNow(a, lim)); setRisk(String(cur?.riskPercent ?? lim?.riskDefault ?? 0.5)); setOwn(!!cur?.lots); if (cur?.lots) setLots(String(cur.lots)); setLoss(String(cur?.maxLoss ?? 10)); setBuys(cur?.buys ?? 1); setSells(cur?.sells ?? 1);
  }, [saved]);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const lock = useLock();
  const max = lim?.riskMax ?? 2; const r = Number(risk);
  const real = cap ? Math.min(r, cap) : r; const riskBad = !own && (!Number.isFinite(r) || r < 0.1 || r > max);
  const lossTop = demo ? (free ? 30 : 5) : a.lossMax ?? 5; const l = Number(lots); const x = Number(loss);
  const lotsBad = own && !(l >= 0.01 && l <= 500); const lossBad = own && !(x >= 1 && x <= lossTop); const many = mode === 'scalp'; const none = many && !buys && !sells;
  const bad = riskBad || lotsBad || lossBad || none; const num = (set: (v: string) => void) => (e: { target: HTMLInputElement }) => set(e.target.value.replace(',', '.'));
  async function save(e: FormEvent) {
    e.preventDefault(); if (bad) return;
    await lock(async () => {
      setBusy(true); setErr(''); setMsg('');
      const size = own ? { lots: l, maxLoss: x } : { lots: null, riskPercent: r };
      try { const res = await api<{ account: BrokerAccount }>('/broker/bot/settings', { mode, ...size, ...(many ? { buys, sells } : {}), ...(tiny && !own ? { small } : {}), ...(demo ? { free } : {}) }); b.set(res.account); setMsg('Saved. The bot uses this from its next look at the market.'); }
      catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
    });
  }
  return (
    <form className="bset x-card" onSubmit={save} noValidate>
      <header className="x-card-h"><h2>Bot settings</h2></header>
      <fieldset className="modes"><legend>Trading style</legend>
        {MODES.filter((m) => !lim?.modes || lim.modes.includes(m.id)).map((m) => (
          <label key={m.id} className={cx('mode', mode === m.id && 'on')}><input type="radio" name="bs-mode" checked={mode === m.id} onChange={() => setMode(m.id)} />
            <b>{m.name}</b><span>{m.text}</span><em>{m.hold}<i aria-hidden="true" />{m.pace}</em></label>
        ))}
        <p className="hint"><Icon name="info" size={15} />{now.tip}</p>
      </fieldset>
      {many && (
        <div className="bs-group">
          <h3>Trades on each signal</h3>
          <div className="bs-counts"><Count label="Buys" value={buys} onChange={setBuys} /><Count label="Sells" value={sells} onChange={setSells} /></div>
          {none ? <p className="field-err" role="alert"><Icon name="warn" size={15} />Choose at least one buy or one sell.</p>
            : <p className="hint"><Icon name="info" size={15} />{own ? 'Each trade uses your lot size.' : 'They share the lots of one trade, so the risk stays the same.'}{!buys ? ' The bot will only sell.' : !sells ? ' The bot will only buy.' : ''}</p>}
        </div>
      )}
      <div className="bs-group">
        <h3>Trade size</h3>
        <div className="x-seg bs-seg" role="group" aria-label="Trade size">
          <button type="button" className={cx(!own && 'on')} aria-pressed={!own} onClick={() => setOwn(false)}>Automatic</button>
          <button type="button" className={cx(own && 'on')} aria-pressed={own} onClick={() => setOwn(true)}>My own lots</button>
        </div>
        {own ? (
          <>
            <div className="bs-pair">
              <div className={cx('field', lotsBad && 'has-err')}><label htmlFor="bs-lots">Lots per trade</label><input id="bs-lots" inputMode="decimal" value={lots} onChange={num(setLots)} aria-invalid={lotsBad} /></div>
              <div className={cx('field', lossBad && 'has-err')}><label htmlFor="bs-loss">Stop-loss (percent)</label><input id="bs-loss" inputMode="decimal" value={loss} onChange={num(setLoss)} aria-invalid={lossBad} /></div>
            </div>
            {lotsBad && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter a lot size from 0.01 to 500.</p>}
            {lossBad && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter a stop-loss from 1 to {lossTop} percent.{lossTop < 30 && demo ? ' Up to 30 percent needs No limits.' : ''}</p>}
            {!!eq && !lotsBad && l > 3 * advice && <p className="hint"><Icon name="warn" size={15} />That is a lot for this account. {advice.toFixed(2)} lots would be moderate.</p>}
            {!!eq && !lossBad && <p className="hint bs-loss"><Icon name="info" size={15} />Trades get room to wait. If your open trades are down {money(eq * x / 100, cy)} together, the bot closes them all and rests until tomorrow. One such day can cost more than many wins.</p>}
          </>
        ) : (
          <div className={cx('field', riskBad && 'has-err')}>
            <label htmlFor="bs-risk">Risk per trade (percent of your account)</label>
            <input id="bs-risk" inputMode="decimal" value={risk} onChange={num(setRisk)} aria-invalid={riskBad} />
            <p className="hint"><Icon name="info" size={15} />{riskBad || !eq ? `Between 0.1 and ${max}. Smaller is safer.` : `Between 0.1 and ${max}. ${cap && r > cap ? `${now.name} uses ${cap} percent at most` : `At ${r} percent`}: a losing trade costs about ${money(eq * real / 100, cy)}.`}</p>
            {riskBad && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter a number from 0.1 to {max}.</p>}
          </div>
        )}
      </div>
      {demo && (
        <div className="bs-small">
          <button type="button" role="switch" aria-checked={free} className="x-sw" onClick={() => setFree(!free)}><span><b>No limits (demo only)</b></span><span className={cx('x-sw-t', free && 'on')} aria-hidden="true"><i /></span></button>
          <p className="hint"><Icon name="info" size={15} />{free ? (own ? 'Many more trades, so the demo balance can fall fast. Every trade still has a stop-loss.' : 'Many more trades. There is no stop after a bad day, so the demo balance can fall fast. Every trade still has a stop-loss.') : 'Off: the bot trades as it would on a real account.'}</p>
        </div>
      )}
      {tiny && eq && !own && (
        <div className="bs-small">
          <button type="button" role="switch" aria-checked={small} className="x-sw" onClick={() => setSmall(!small)}><span><b>Small account trades</b></span><span className={cx('x-sw-t', small && 'on')} aria-hidden="true"><i /></span></button>
          <p className="hint"><Icon name="info" size={15} />{small ? `When your risk setting is too small for a trade, the bot takes 0.01 lots. That can lose up to ${money(eq * tiny.perTrade / 100, cy)}, ${tiny.perTrade} percent.${free ? '' : ` New trades stop for the day at a loss of ${tiny.daily} percent.`}` : 'Off: your account is too small for many trades, so the bot will skip them.'}</p>
        </div>
      )}
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {msg && <div className="note info" role="status"><Icon name="check" size={16} />{msg}</div>}
      <Btn busy={busy} disabled={bad}>Save settings</Btn>
    </form>
  );
}

// The strategies this bot trades with. The best signal of all of them wins.
function Plans({ on, mode }: { on?: string[]; mode: ModeId }) {
  const list = STRATEGIES.filter(([id]) => on?.includes(id) && (modeInfo(mode).plans?.includes(id) ?? true));
  if (!list.length) return null;
  return (
    <section className="x-card">
      <header className="x-card-h"><h2>Strategies</h2><span className="lk-t">{list.length} working</span></header>
      <ul className="pl-g">{list.map(([id, name]) => <li key={id}><Icon name="check" size={16} />{name}</li>)}</ul>
    </section>
  );
}

const ago = (iso: string) => { const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(iso).toLocaleDateString(); };

function Feed({ items }: { items: ActivityItem[] }) {
  return (
    <section className="feed x-card">
      <header className="x-card-h"><h2>Activity</h2></header>
      {!items.length ? <p className="muted small">Nothing yet. Trades it opens, stops it moves and signals it skips appear here.</p> : (
        <ul className="feed-list">{items.map((it, i) => <li key={it.at + i} className={cx('feed-i', it.level)}><span className="feed-dot" aria-hidden="true" /><div><span>{it.message}</span><small className="muted">{ago(it.at)}</small></div></li>)}</ul>
      )}
    </section>
  );
}

// Control: is the bot running, start or stop it, its settings, and what it is doing. Balance and equity are on Home and MT5, the pairs in their own section.
export function Run({ b, subscribed, onManage, onPairs, stop }: { b: ReturnType<typeof useBroker>; subscribed: boolean; onManage?: () => void; onPairs?: () => void; stop?: ReactNode }) {
  const feed = useBotFeed(!!b.data && b.data.account.hasAccount);
  const a = b.data?.account; const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const lock = useLock();
  if (!b.data) return <Waiting b={b} />;
  // A link that dropped (reconnecting) still shows the whole panel, so the user can always reach Stop. Only Start needs a live link.
  const linked = !!a && a.hasAccount && (a.status === 'connected' || a.status === 'reconnecting');
  const live = !!a && a.status === 'connected';
  const toggle = (start: boolean) => lock(async () => { setBusy(true); setErr(''); try { const r = await api<{ account: BrokerAccount }>(start ? '/broker/bot/start' : '/broker/bot/stop', {}); b.set(r.account); } catch (e2) { setErr((e2 as Error).message); b.reload(); } finally { setBusy(false); } });
  if (!linked || !a) {
    return (
      <div className="panel">
        <div className="panel-head"><h2 className="panel-h">Run the bot</h2><span className="state idle"><Icon name="lock" size={14} />Locked</span></div>
        <p className="muted">{a?.status === 'connecting' ? 'Your MT5 account is being connected. This can take a few minutes the first time.' : a?.hasAccount ? 'Your MT5 link needs attention before the bot can run.' : 'Connect your MT5 account first. Then you can start and stop the bot here and see what it is doing.'}</p>
        {a?.error && <ErrorCard a={a} />}
        {onManage && <div className="row-actions"><button className="btn primary" onClick={onManage}>{a?.status === 'connecting' ? 'See progress' : a?.hasAccount ? 'Fix the connection' : 'Connect MT5'}<Icon name="arrow" size={16} /></button></div>}
      </div>
    );
  }
  const mapping = Object.entries(a.mapping || {}).filter(([, m]) => m.on !== false);
  const mapped = mapping.filter(([, m]) => m.status === 'mapped').length; const toChoose = mapping.filter(([, m]) => m.status === 'ambiguous').length;
  const stoppedMsg = a.botStoppedReason === 'subscription_expired' ? 'Your activation has expired, so the bot stopped opening new trades. Trades you already have keep their stop-loss and take-profit. Renew to start it again.' : '';
  const looked = mapping.filter(([k, m]) => m.status === 'mapped' && m.on !== false).map(([k]) => k);
  const startOff = busy || !subscribed || mapped === 0 || !live;
  const why = !subscribed ? 'Renew your plan to start the bot.' : !live ? 'Waiting for the MT5 link to come back.' : mapped === 0 ? 'None of the pairs match your broker yet. See Pairs.' : '';
  const results = feed ? <Feed items={feed.activity} /> : null;
  return (
    <>
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">Run the bot</h2><span className={cx('state', a.botRunning ? 'ok' : 'idle')}><i className={cx('dot', a.botRunning && 'live')} aria-hidden="true" />{a.botRunning ? 'Running' : 'Stopped'}</span></div>
      {onManage && <button type="button" className="bot-acct" onClick={onManage}><i className={cx('dot', live ? 'live ok' : 'wait')} aria-hidden="true" /><span>MT5{a.accountType ? ` · ${a.accountType === 'demo' ? 'Demo' : a.accountType === 'real' ? 'Real' : 'Contest'}` : ''} <small>#{a.login}</small></span><em>{live ? 'Connected' : 'Reconnecting'}</em><Icon name="arrow" size={16} /></button>}
      {a.error && <ErrorCard a={a} />}
      {stoppedMsg && !a.botRunning && <div className="note warn" role="status"><Icon name="info" size={16} />{stoppedMsg}</div>}
      {a.lastTradeError && (
        <div className="note warn" role="status"><Icon name="warn" size={16} /><div><b>{a.lastTradeError.title}</b>{a.lastTradeError.symbol ? ` (${a.lastTradeError.symbol})` : ''}<div>{a.lastTradeError.message}</div><small className="muted">{when(a.lastTradeError.at)} · the bot skipped that trade and carries on.</small></div></div>
      )}
      {b.data.limits && !b.data.limits.engineOn && <div className="note info" role="status"><Icon name="info" size={16} />The trading engine is not switched on yet. You can set everything up and start your bot, and it will begin when we switch the engine on.</div>}
      {a.botNote && <div className="note info" role="status"><Icon name="info" size={16} />{a.botNote}</div>}
      {feed?.lock?.locked && !a.free && <div className="note warn" role="status"><Icon name="warn" size={16} />Daily loss limit reached. No new trades until tomorrow (UTC). Trades already open keep their stop-loss and take-profit.</div>}
      <div className="control">
        <div>
          <b>{a.botRunning ? 'The bot is running' : 'The bot is stopped'}</b>
          <p className="muted small">{a.botRunning ? 'Stopping only stops NEW trades. Trades you already have keep their stop-loss and take-profit.' : why || 'Check your settings below, then start. It then looks at the market as often as its mode says.'}</p>
        </div>
        {a.botRunning
          ? <Btn className="lg" onClick={() => toggle(false)} busy={busy}>Stop the bot</Btn>
          : <Btn className="primary lg" onClick={() => toggle(true)} busy={busy} disabled={startOff}>Start the bot</Btn>}
      </div>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {toChoose > 0 && onPairs && <div className="note warn" role="status"><Icon name="info" size={16} /><div>{toChoose === 1 ? 'One pair needs' : `${toChoose} pairs need`} your choice. <button type="button" className="link" onClick={onPairs}>Open Pairs</button></div></div>}
      {stop}
    </div>
    <Settings a={a} b={b} />
    {a.botRunning && feed && !!b.data.limits?.engineOn && <Looks decisions={feed.decisions} pairs={looked} every={modeInfo(modeNow(a, b.data.limits)).every} />}
    {feed?.learning && !!b.data.limits?.engineOn && <Learning data={feed.learning} />}
    <Plans on={b.data.limits?.strategies} mode={modeNow(a, b.data.limits)} />
    {results}
    </>
  );
}
