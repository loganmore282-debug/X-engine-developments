// Step 4 and 5 of the dashboard: link the user's MT5 account, see it live, and start or stop the bot.
// Everything shown here comes from the server (GET /broker/status) and is kept fresh by the live events `broker` and `bot`.
// The user's MT5 password is typed once, sent to our server over HTTPS, and never shown or stored in the browser.
import { MODES, modeInfo, modeNow, type ModeId, RAPID } from '../../core/modes';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../core/api';
import { onLive } from '../../core/live';
import { setQueryData, useQuery } from '../../core/query';
import { Icon } from '../../components/Icon';
import { cx, supportOf, useLock } from '../../core/util';
import { signed } from '../../core/fmt';
import type { ActivityItem, BotFeed, BotSettings, BrokerAccount, BrokerStatus, Config, Signals } from '../../core/types';
import { Flight } from '../../components/Loader';
import { Btn } from '../../components/Btn';
import { Looks } from './Looks';
import { styleSaved, splitTime, UNITS, zone, type Unit } from '../../core/own';
import { Strength } from './Strength';
import { Scalping } from './Scalping';
import { pairName } from '../../components/PairIcon';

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
        {a.status === 'reconnecting' && <small className="muted">Reconnecting by itself{a.nextRetryAt ? ` · next try ${when(a.nextRetryAt)}` : ''}. {a.rapid ? 'Open scalps have no stop-loss. They are closed as soon as the link is back.' : 'Trades you already have keep their stop-loss and take-profit.'}</small>}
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
            <div className="note warn" role="alert"><Icon name="warn" size={16} /><div><b>Disconnect this account?</b><div>{a.rapid ? 'The bot stops and closes its open scalps first. This can take a few seconds.' : 'The bot stops opening new trades. Trades you already have keep their stop-loss and take-profit at your broker.'}</div>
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
  const load = useCallback(() => api<BotFeed & { status: string }>('/broker/activity').then((r) => setFeed({ activity: r.activity, trades: r.trades, decisions: r.decisions || {}, lock: r.lock || null, session: r.session || null, rapid: r.rapid || null })).catch(() => {}), []);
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

export const useSignals = (enabled: boolean) => useQuery<Signals>('broker:signals', () => api<Signals>('/broker/signals'), { enabled, staleMs: 10000, pollMs: 15000, persist: false, live: ['bot'] });

function Switch({ on, set, title, children }: { on: boolean; set: (v: boolean) => void; title: string; children?: ReactNode }) {
  return (
    <div className="bs-small">
      <button type="button" role="switch" aria-checked={on} className="x-sw" onClick={() => set(!on)}><span><b>{title}</b></span><span className={cx('x-sw-t', on && 'on')} aria-hidden="true"><i /></span></button>
      {children && <p className="hint"><Icon name="info" size={15} />{children}</p>}
    </div>
  );
}
const Wrong = ({ children }: { children: ReactNode }) => <p className="field-err" role="alert"><Icon name="warn" size={15} />{children}</p>;

function Settings({ a, b, signals }: { a: BrokerAccount; b: ReturnType<typeof useBroker>; signals?: Signals }) {
  const lim = b.data?.limits; const cur = a.botSettings; const cy = a.account?.currency; const eq = a.account?.equity;
  const [risk, setRisk] = useState(String(cur?.riskPercent ?? lim?.riskDefault ?? 0.5));
  const tiny = a.small; const [small, setSmall] = useState(!!tiny?.on); useEffect(() => setSmall(!!tiny?.on), [tiny?.on]);
  const demo = typeof a.free === 'boolean'; const [free, setFree] = useState(!!a.free); useEffect(() => setFree(!!a.free), [a.free]);
  const [mode, setMode] = useState<ModeId>(modeNow(a, lim)); const now = modeInfo(mode); const cap = now.risk;
  const advice = Math.max(0.01, Math.floor((eq || 0) / 1000) / 100);   // 0.01 lots for every 1,000
  // Each style remembers its own lots, buys, sells and time; the two limits belong to the account.
  const fastFor = (m: ModeId, noLimits: boolean) => m === 'scalp' && !!a.rapidCan && noLimits; const rapid = fastFor(mode, free); const days = mode === 'swing' || mode === 'follow';
  const load = (m: ModeId, noLimits = free) => { const saved_ = styleSaved(cur, m); const fast = fastFor(m, noLimits); const x = fast === !!saved_.rapid ? saved_ : { ...saved_, buys: undefined, sells: undefined, seconds: undefined }; const each = fast ? RAPID.each : 1; const time = splitTime(fast && x.seconds ? Math.min(x.seconds, RAPID.seconds) : x.seconds); return { own: !!x.lots, lots: String(x.lots || advice), buys: x.buys ?? each, sells: x.sells ?? each, time: time.n, unit: x.seconds ? time.unit : (m === 'scalp' ? 'seconds' : m === 'day' ? 'minutes' : 'hours') as Unit, wait: x.wait !== false, from: x.from ?? 35 }; };
  const [f, setF] = useState(() => load(mode)); const put = (x: Partial<typeof f>) => setF((o) => ({ ...o, ...x })); const { own, buys, sells } = f;
  const shownLoss = () => (cur?.maxLoss != null ? String(cur.maxLoss) : fastFor(modeNow(a, lim), !!a.free) && !styleSaved(cur, 'scalp').rapid ? '30' : styleSaved(cur, mode).lots ? '10' : ''); const [loss, setLoss] = useState(shownLoss); const [gain, setGain] = useState(cur?.maxProfit != null ? String(cur.maxProfit) : '');
  const [keep, setKeep] = useState(cur?.keepProfit ?? 70);
  const choose = (m: ModeId) => { setMode(m); const x = load(m); setF(x); if (!loss && fastFor(m, free)) setLoss('30'); else if (x.own && !loss) setLoss('10'); };
  const unlimited = (v: boolean) => { setFree(v); if (mode === 'scalp') { setF(load(mode, v)); if (v && !loss) setLoss('30'); } };
  // The page may start from a remembered copy: when the server's answer differs, the form shows the server's settings.
  const saved = JSON.stringify([cur?.mode, cur?.riskPercent, cur?.lots, cur?.maxLoss, cur?.maxProfit, cur?.keepProfit, cur?.buys, cur?.sells, cur?.styles]); const shown = useRef(saved); const form = useRef(''); const sent = useRef('');
  useEffect(() => {
    if (shown.current === saved) return; shown.current = saved; if (sent.current && sent.current !== form.current) return;   // changed while saving: keep what was typed
    const m = modeNow(a, lim);
    setMode(m); setF(load(m)); setRisk(String(cur?.riskPercent ?? lim?.riskDefault ?? 0.5)); setLoss(shownLoss()); setGain(cur?.maxProfit != null ? String(cur.maxProfit) : ''); setKeep(cur?.keepProfit ?? 70);
  }, [saved]);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const lock = useLock();
  form.current = JSON.stringify([mode, f, risk, loss, gain, keep, small, free]);
  const max = lim?.riskMax ?? 2; const r = Number(risk);
  const real = cap ? Math.min(r, cap) : r; const riskBad = !own && !rapid && (!Number.isFinite(r) || r < 0.1 || r > max);
  const lossTop = demo ? (free ? 30 : 5) : a.lossMax ?? 5; const l = Number(f.lots); const x = Number(loss); const g = Number(gain); const secs = f.time.trim() ? Math.round(Number(f.time) * UNITS[f.unit]) : null;
  const lotsBad = own && !(l >= 0.01 && l <= 500); const lossBad = loss.trim() ? !(x >= 1 && x <= lossTop) : own; const gainBad = !!gain.trim() && !(g >= 1 && g <= 1000); const none = !buys && !sells; const timeBad = secs !== null && !(secs >= (rapid ? 1 : 5) && secs <= (rapid ? RAPID.seconds : 30 * 86400));
  const bad = riskBad || lotsBad || lossBad || gainBad || none || timeBad; const num = (set: (v: string) => void) => (e: { target: HTMLInputElement }) => set(e.target.value.replace(',', '.'));
  async function save(e: FormEvent) {
    e.preventDefault(); if (bad) return;
    await lock(async () => {
      setBusy(true); setErr(''); setMsg(''); sent.current = form.current;
      const body = { mode, ...(own ? { lots: l } : { lots: null, ...(rapid ? {} : { riskPercent: r }) }), buys, sells, seconds: secs, ...(rapid ? { rapid: true } : { wait: f.wait, ...(mode === 'scalp' ? { rapid: false } : {}) }), ...(demo && free ? { from: f.from } : {}), maxLoss: loss.trim() ? x : null, maxProfit: gain.trim() ? g : null, keepProfit: keep, ...(tiny && !own && !rapid ? { small } : {}), ...(demo ? { free } : {}) };
      try { const res = await api<{ account: BrokerAccount }>('/broker/bot/settings', body); b.set(res.account); setMsg(res.account.botRunning ? 'Saved. The bot is looking at all your pairs right now.' : 'Saved. The bot uses this when you start it.'); }
      catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
    });
  }
  const best = (m: ModeId) => signals?.styles[m]?.[0];
  return (
    <form className="bset x-card" onSubmit={save} noValidate>
      <header className="x-card-h"><h2>Bot settings</h2></header>
      <fieldset className="modes"><legend>Trading style</legend>
        {MODES.filter((m) => !lim?.modes || lim.modes.includes(m.id)).map((m) => { const top = fastFor(m.id, free) ? undefined : best(m.id); return (
          <label key={m.id} className={cx('mode', mode === m.id && 'on', top && 'has-sg')}><input type="radio" name="bs-mode" checked={mode === m.id} onChange={() => choose(m.id)} />
            <b>{m.name}</b><span>{m.text}</span><em>{fastFor(m.id, free) ? `${RAPID.seconds} seconds at most` : m.hold}<i aria-hidden="true" />{m.pace}</em>
            {top && <Strength percent={top.percent} label={top.side ? `${pairName(top.symbol)} ${top.side}` : 'No signal'} />}</label>
        ); })}
        <p className="hint"><Icon name="info" size={15} />{rapid ? RAPID.tip : now.tip}</p>
      </fieldset>
      {demo && free && (
        <div className="bs-group">
          <div className="bs-line"><h3><label htmlFor="bs-from">Trade when the signal reaches</label></h3><output className={cx('bs-from', zone(f.from))} htmlFor="bs-from">{f.from}%</output></div>
          <input id="bs-from" className="bs-range" type="range" min={5} max={100} step={5} value={f.from} onChange={(e) => put({ from: Number(e.target.value) })} />
          <p className="hint"><Icon name="info" size={15} />{f.from < 35 ? 'Red: it trades almost at once, on weak signals.' : f.from < 70 ? 'Yellow: it trades early when the chart is promising, and always on green.' : 'Green: it waits for the full signal.'} The percentage shows how much agrees. It is not the chance of winning.</p>
        </div>
      )}
      <div className="bs-group">
        <h3>{rapid ? 'Most trades at once on each pair' : 'Trades on each signal'}</h3>
        <div className="bs-counts"><Count label="Buys" value={buys} onChange={(n) => put({ buys: n })} /><Count label="Sells" value={sells} onChange={(n) => put({ sells: n })} /></div>
        {none ? <Wrong>Choose at least one buy or one sell.</Wrong>
          : <p className="hint"><Icon name="info" size={15} />{rapid ? 'The signal decides: a pair buys or sells, not both. When the signal turns, the old trades close first.' : own ? 'Each trade uses your lot size.' : 'They share the lots of one trade, so the risk stays the same.'}{!buys ? ' The bot will only sell.' : !sells ? ' The bot will only buy.' : ''}</p>}
      </div>
      <div className="bs-group">
        <h3>Trade size</h3>
        <div className="x-seg bs-seg" role="group" aria-label="Trade size">
          <button type="button" className={cx(!own && 'on')} aria-pressed={!own} onClick={() => put({ own: false })}>Automatic</button>
          <button type="button" className={cx(own && 'on')} aria-pressed={own} onClick={() => { put({ own: true }); if (!loss) setLoss('10'); }}>My own lots</button>
        </div>
        {!rapid && <p className="hint"><Icon name="chart" size={15} />The last target is 3 times the stop-loss. TP1 closes half and takes the risk off, TP2 closes half of the rest.</p>}
        {own ? (
          <div className={cx('field', lotsBad && 'has-err')}>
            <label htmlFor="bs-lots">Lots per trade</label><input id="bs-lots" inputMode="decimal" value={f.lots} onChange={num((v) => put({ lots: v }))} aria-invalid={lotsBad} />
            {lotsBad ? <Wrong>Enter a lot size from 0.01 to 500.</Wrong> : !!eq && l > 3 * advice && <p className="hint"><Icon name="warn" size={15} />That is a lot for this account. {advice.toFixed(2)} lots would be moderate.</p>}
          </div>
        ) : rapid ? <p className="hint"><Icon name="info" size={15} />Each trade stays small, because there are many at once.</p> : (
          <div className={cx('field', riskBad && 'has-err')}>
            <label htmlFor="bs-risk">Risk per trade (percent of your account)</label>
            <input id="bs-risk" inputMode="decimal" value={risk} onChange={num(setRisk)} aria-invalid={riskBad} />
            <p className="hint"><Icon name="info" size={15} />{riskBad || !eq ? `Between 0.1 and ${max}. Smaller is safer.` : `Between 0.1 and ${max}. ${cap && r > cap ? `${now.name} uses ${cap} percent at most` : `At ${r} percent`}: a losing trade costs about ${money(eq * real / 100, cy)}.`}</p>
            {riskBad && <Wrong>Enter a number from 0.1 to {max}.</Wrong>}
          </div>
        )}
      </div>
      <div className="bs-group">
        <h3><label htmlFor="bs-time">{rapid ? 'Close every trade within' : 'Close a winning trade after'}</label></h3>
        <div className="bs-time"><input id="bs-time" inputMode="decimal" placeholder={rapid ? String(RAPID.seconds) : 'Auto'} value={f.time} onChange={num((v) => put({ time: v }))} aria-invalid={timeBad} />
          {rapid ? <span className="bs-unit">seconds</span> : <div className="x-seg bs-seg" role="group" aria-label="Unit of time">{(Object.keys(UNITS) as Unit[]).map((u) => <button key={u} type="button" className={cx(f.unit === u && 'on')} aria-pressed={f.unit === u} onClick={() => put({ unit: u })}>{u === 'seconds' ? 'Seconds' : u === 'minutes' ? 'Minutes' : 'Hours'}</button>)}</div>}</div>
        {timeBad ? <Wrong>{rapid ? `Enter a time from 1 to ${RAPID.seconds} seconds.` : 'Enter a time from 5 seconds to 30 days.'}</Wrong> : <p className="hint"><Icon name="info" size={15} />{rapid ? 'It closes sooner when price turns against it, or when a winner starts to fall back.' : secs === null ? (mode === 'scalp' ? 'Empty means up to 30 minutes. A short time closes trades before TP3.' : `Empty means ${now.name} decides by itself.`) : 'It can close sooner, at its target or stop-loss.'}</p>}
        {!rapid && <Switch on={f.wait} set={(v) => put({ wait: v })} title="Losing trades wait">{f.wait ? (mode === 'day' ? 'They also wait over the night, until they are back in profit or hit the stop-loss. On Friday evening all are closed.' : 'They stay open until they are back in profit or hit the stop-loss. More trades win, but a loss is bigger.') : secs === null && mode !== 'scalp' ? 'The bot may close a losing trade early.' : 'Every trade closes when the time is up, also at a loss.'}</Switch>}
      </div>
      <div className="bs-group">
        <h3>Protect my profit</h3>
        <div className="x-seg bs-seg" role="group" aria-label="Protect my profit">{[0, 50, 70, 80].map((k) => <button key={k} type="button" className={cx(keep === k && 'on')} aria-pressed={keep === k} onClick={() => setKeep(k)}>{k ? `${k}%` : 'Off'}</button>)}</div>
        <p className="hint"><Icon name="info" size={15} />{keep ? `Starts when the bot is ${days ? (eq && eq < 1000 ? 6 : 5) : eq && eq < 1000 ? 1.5 : 1} percent ahead. If the profit then falls back, the bot closes all to keep about ${keep} percent of the best (less early on), ${mode === 'scalp' ? 'and stops.' : 'rests for an hour and carries on.'}` : 'Off: the bot can lose again what it has won.'}</p>
      </div>
      <div className="bs-group">
        <h3>Close all and stop the bot when</h3>
        <div className="bs-pair">
          <div className={cx('field', lossBad && 'has-err')}><label htmlFor="bs-loss">Loss reaches (percent)</label><input id="bs-loss" inputMode="decimal" placeholder="No limit" value={loss} onChange={num(setLoss)} aria-invalid={lossBad} />{!!eq && !lossBad && !!loss.trim() && <small className="bs-m down">−{money(eq * x / 100, cy)}</small>}</div>
          <div className={cx('field', gainBad && 'has-err')}><label htmlFor="bs-gain">Profit reaches (percent)</label><input id="bs-gain" inputMode="decimal" placeholder="No limit" value={gain} onChange={num(setGain)} aria-invalid={gainBad} />{!!eq && !gainBad && !!gain.trim() && <small className="bs-m up">+{money(eq * g / 100, cy)}</small>}</div>
        </div>
        {lossBad && <Wrong>{own && !loss.trim() ? 'Your own lots need a loss limit.' : `Enter a loss from 1 to ${lossTop} percent.${lossTop < 30 && demo ? ' Up to 30 percent needs No limits.' : ''}`}</Wrong>}
        {gainBad && <Wrong>Enter a profit from 1 to 1000 percent.</Wrong>}
        <p className="hint"><Icon name="info" size={15} />Counted from when you start the bot, or change a limit. Open trades count too. A sudden price jump can take it past the limit.</p>
      </div>
      {demo && <Switch on={free} set={unlimited} title="No limits (demo only)">{rapid ? 'Rapid scalping needs this. Switched off, Scalping trades slowly, with a stop-loss.' : free ? 'Many more trades, day and night. The demo balance can fall fast. Every trade still has a stop-loss.' : 'Off: the bot trades as it would on a real account.'}</Switch>}
      {tiny && eq && !own && !rapid && <Switch on={small} set={setSmall} title="Small account trades">{small ? `When your risk setting is too small for a trade, the bot takes 0.01 lots. That can lose up to ${money(eq * tiny.perTrade / 100, cy)}, ${tiny.perTrade} percent.${free ? '' : ` New trades stop for the day at a loss of ${tiny.daily} percent.`}` : 'Off: your account is too small for many trades, so the bot will skip them.'}</Switch>}
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {msg && <div className="note info" role="status"><Icon name="check" size={16} />{msg}</div>}
      <Btn busy={busy} disabled={bad}>Save settings</Btn>
    </form>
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
  const feed = useBotFeed(!!b.data && b.data.account.hasAccount); const signals = useSignals(!!b.data && b.data.account.status === 'connected' && !!b.data.limits?.engineOn).data;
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
  const stoppedMsg = a.botStoppedReason === 'subscription_expired' ? 'Your activation has expired, so the bot stopped. ' + (a.rapid ? 'Its open scalps were closed.' : 'Trades you already have keep their stop-loss and take-profit.') + ' Renew to start it again.' : a.botStoppedReason === 'loss_limit' ? 'Your loss limit was reached, so the bot closed its trades and stopped. Start it again when you are ready.' : a.botStoppedReason === 'profit_limit' ? 'Your profit limit was reached, so the bot closed its trades and stopped. Start it again when you are ready.' : a.botStoppedReason === 'profit_kept' ? 'Profit protected. It was falling back, so the bot closed its trades and stopped to keep the rest. Start it again when you are ready.' : '';
  const ses = a.botRunning ? feed?.session : null;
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
      {a.lastTradeError && Date.now() - new Date(a.lastTradeError.at || 0).getTime() < 3600000 && (
        <div className="note warn" role="status"><Icon name="warn" size={16} /><div><b>{a.lastTradeError.title}</b>{a.lastTradeError.symbol ? ` (${a.lastTradeError.symbol})` : ''}<div>{a.lastTradeError.message}</div><small className="muted">{when(a.lastTradeError.at)} · the bot skipped that trade and carries on.</small></div></div>
      )}
      {b.data.limits && !b.data.limits.engineOn && <div className="note info" role="status"><Icon name="info" size={16} />The trading engine is not switched on yet. You can set everything up and start your bot, and it will begin when we switch the engine on.</div>}
      {a.botNote && <div className="note info" role="status"><Icon name="info" size={16} />{a.botNote}</div>}
      {feed?.lock?.locked && !a.free && <div className="note warn" role="status"><Icon name="warn" size={16} />Daily loss limit reached. No new trades until tomorrow (UTC). Trades already open keep their stop-loss and take-profit.</div>}
      {ses && <div className="bot-ses"><span>Since you started it</span><b className={ses.change > 0 ? 'up' : ses.change < 0 ? 'down' : ''}>{ses.change > 0 ? '+' : ses.change < 0 ? '−' : ''}{money(Math.abs(ses.change), a.account?.currency)} <small>{signed(ses.percent)}%</small></b>{!!ses.best && ses.best > 0 && <p><span>Best <b className="up">+{money(ses.best, a.account?.currency)}</b></span>{ses.floor != null && <span>Protected <b className="up">+{money(ses.floor, a.account?.currency)}</b></span>}</p>}</div>}
      <div className="control">
        <div>
          <b>{a.botRunning ? 'The bot is running' : 'The bot is stopped'}</b>
          <p className="muted small">{a.botRunning ? (a.rapid ? 'Stopping also closes all open scalps at once.' : 'Stopping only stops NEW trades. Trades you already have keep their stop-loss and take-profit.') : why || 'Check your settings below, then start. It then looks at the market as often as its mode says.'}</p>
        </div>
        {a.botRunning
          ? <Btn className="lg" onClick={() => toggle(false)} busy={busy}>Stop the bot</Btn>
          : <Btn className="primary lg" onClick={() => toggle(true)} busy={busy} disabled={startOff}>Start the bot</Btn>}
      </div>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {toChoose > 0 && onPairs && <div className="note warn" role="status"><Icon name="info" size={16} /><div>{toChoose === 1 ? 'One pair needs' : `${toChoose} pairs need`} your choice. <button type="button" className="link" onClick={onPairs}>Open Pairs</button></div></div>}
      {stop}
    </div>
    <Settings a={a} b={b} signals={signals} />
    {a.botRunning && feed && !!b.data.limits?.engineOn && (a.rapid ? <Scalping s={feed.rapid || null} pairs={looked} /> : <Looks decisions={feed.decisions} pairs={looked} every={modeInfo(modeNow(a, b.data.limits)).every} signals={signals?.styles[modeNow(a, b.data.limits)]} early={!!a.free} />)}
    {results}
    </>
  );
}
