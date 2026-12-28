// Step 4 and 5 of the dashboard: link the user's MT5 account, see it live, and start or stop the bot.
// Everything shown here comes from the server (GET /broker/status) and is kept fresh by the live events `broker` and `bot`.
// The user's MT5 password is typed once, sent to our server over HTTPS, and never shown or stored in the browser.
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { onLive } from './live';
import { Icon } from './components/Icon';
import { cx, supportOf, useLock } from './util';
import type { ActivityItem, BotFeed, BotSettings, BotTrade, BrokerAccount, BrokerStatus, Config, Symbol as Sym } from './types';

export function useBroker(enabled: boolean) {
  const [data, setData] = useState<BrokerStatus | null>(null); const [failed, setFailed] = useState(false);
  const load = useCallback(() => api<BrokerStatus>('/broker/status').then((d) => { setFailed(false); setData(d); }).catch(() => setFailed(true)), []);
  useEffect(() => { if (enabled) load(); }, [enabled, load]);
  useEffect(() => {
    if (!enabled) return;
    const offB = onLive('broker', (acct: BrokerAccount) => setData((d) => (d ? { ...d, account: acct } : d)));
    const offBot = onLive('bot', (e: { running: boolean; reason?: string; message?: string }) => { setData((d) => (d ? { ...d, account: { ...d.account, botRunning: e.running, botStoppedReason: e.reason || '' } } : d)); load(); });
    const offSub = onLive('subscription', () => load());
    return () => { offB(); offBot(); offSub(); };
  }, [enabled, load]);
  return { data, failed, reload: load, set: (account: BrokerAccount) => setData((d) => (d ? { ...d, account } : d)) };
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
      try { const r = await api<{ account: BrokerAccount }>('/broker/connect', { login: login.trim(), server: server.trim(), password: pw, platform: 'mt5' }); b.set(r.account); setPw(''); onConnected(); }
      catch (e2) { setErr((e2 as Error).message); b.reload(); } finally { setBusy(false); }
    });
  }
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
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">{linked ? 'Your MT5 account' : 'Connect your MT5 account'}</h2></div>
      {linked && a ? (
        <>
          <Stats a={a} /><ErrorCard a={a} />
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          {sure ? (
            <div className="note warn" role="alert"><Icon name="warn" size={16} /><div><b>Disconnect this account?</b><div>The bot stops opening new trades. Trades you already have keep their stop-loss and take-profit at your broker.</div>
              <div className="row-actions inline"><button className="btn" onClick={disconnect} disabled={busy}>{busy ? 'Disconnecting' : 'Yes, disconnect'}</button><button className="btn ghost" onClick={() => setSure(false)} disabled={busy}>Keep it connected</button></div></div></div>
          ) : (
            <div className="row-actions"><button className="btn primary" onClick={onConnected}>Back to the bot<Icon name="arrow" size={16} /></button><button className="btn" onClick={() => setSure(true)} disabled={busy}>Disconnect this account</button></div>
          )}
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          {a?.error && <ErrorCard a={a} />}
          <p className="muted">Use the same details you use to sign in to MetaTrader 5. <b>We recommend starting with a demo account.</b> Use your main trading password, not the investor (view-only) password.</p>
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
              <input id="mt-pw" type={show ? 'text' : 'password'} autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={tried && !pw} />
              <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
            </span>
            <p className="hint"><Icon name="lock" size={15} />Sent over a secure connection and stored encrypted. Your money stays with your broker.</p>
            {tried && !pw && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter your trading password.</p>}
          </div>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          <button className="btn primary wide lg" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />Connecting, up to a minute</> : 'Connect account'}</button>
        </form>
      )}
    </div>
  );
}


// What the bot did and why: loaded once, then kept current by the live `activity` and `trade` events.
export function useBotFeed(enabled: boolean) {
  const [feed, setFeed] = useState<BotFeed | null>(null);
  const load = useCallback(() => api<BotFeed & { status: string }>('/broker/activity').then((r) => setFeed({ activity: r.activity, trades: r.trades, decisions: r.decisions || {}, lock: r.lock || null })).catch(() => {}), []);
  useEffect(() => { if (enabled) load(); }, [enabled, load]);
  useEffect(() => {
    if (!enabled) return;
    let t: number | undefined; const soon = () => { window.clearTimeout(t); t = window.setTimeout(load, 400); };
    const offA = onLive('activity', (it: ActivityItem) => setFeed((f) => (f ? { ...f, activity: [it, ...f.activity].slice(0, 40) } : f)));
    const offT = onLive('trade', soon);
    return () => { window.clearTimeout(t); offA(); offT(); };
  }, [enabled, load]);
  return feed;
}

const MODES: { id: BotSettings['mode']; name: string; text: string }[] = [
  { id: 'auto', name: 'Auto', text: 'Trades when 3 of 4 signals agree in clean markets, and asks for all 4 otherwise.' },
  { id: 'conservative', name: 'Careful', text: 'Only trades when all 4 signals agree. Fewer trades.' },
  { id: 'aggressive', name: 'Active', text: 'Trades when 3 of 4 signals agree. More trades, more losing ones.' },
];

function Settings({ a, b, symbols }: { a: BrokerAccount; b: ReturnType<typeof useBroker>; symbols: Sym[] }) {
  const lim = b.data?.limits; const cur = a.botSettings;
  const [risk, setRisk] = useState(String(cur?.riskPercent ?? lim?.riskDefault ?? 0.5));
  const [mode, setMode] = useState<BotSettings['mode']>(cur?.mode ?? ((lim?.mode as BotSettings['mode']) || 'auto'));
  const [pairs, setPairs] = useState<string[] | null>(cur?.symbols ?? null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const lock = useLock();
  const max = lim?.riskMax ?? 1; const r = Number(risk);
  const riskBad = !Number.isFinite(r) || r < 0.1 || r > max;
  const chosen = (n: string) => (pairs ? pairs.includes(n) : true);
  const toggle = (n: string) => { const all = symbols.map((x) => x.name); const now = pairs ?? all; const next = now.includes(n) ? now.filter((x) => x !== n) : [...now, n]; setPairs(next.length === all.length ? null : next); };
  async function save(e: FormEvent) {
    e.preventDefault(); if (riskBad) return;
    await lock(async () => {
      setBusy(true); setErr(''); setMsg('');
      try { const res = await api<{ account: BrokerAccount }>('/broker/bot/settings', { riskPercent: r, mode, symbols: pairs ?? [] }); b.set(res.account); setMsg('Saved. The bot uses this from its next look at the market.'); }
      catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
    });
  }
  return (
    <form className="bset" onSubmit={save} noValidate>
      <h3 className="sec-h">Your bot&apos;s settings</h3>
      <div className={cx('field', riskBad && 'has-err')}>
        <label htmlFor="bs-risk">Risk per trade (percent of your account)</label>
        <input id="bs-risk" inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value.replace(',', '.'))} aria-invalid={riskBad} />
        <p className="hint"><Icon name="info" size={15} />Between 0.1 and {max}. At 0.5 percent a losing trade costs about 5 on a 1,000 account. Smaller is safer.</p>
        {riskBad && <p className="field-err" role="alert"><Icon name="warn" size={15} />Enter a number from 0.1 to {max}.</p>}
      </div>
      <fieldset className="modes"><legend>How picky should it be?</legend>
        {MODES.map((m) => (
          <label key={m.id} className={cx('mode', mode === m.id && 'on')}><input type="radio" name="bs-mode" checked={mode === m.id} onChange={() => setMode(m.id)} /><b>{m.name}</b><span>{m.text}</span></label>
        ))}
      </fieldset>
      <fieldset className="pairs"><legend>Pairs it may trade</legend>
        <ul className="chips">{symbols.map((x) => <li key={x.name}><button type="button" className={cx('chip', 'pick', chosen(x.name) && 'on')} aria-pressed={chosen(x.name)} onClick={() => toggle(x.name)}><b>{x.name}</b></button></li>)}</ul>
      </fieldset>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {msg && <div className="note info" role="status"><Icon name="check" size={16} />{msg}</div>}
      <button className="btn" disabled={busy || riskBad}>{busy ? 'Saving' : 'Save settings'}</button>
    </form>
  );
}

const ago = (iso: string) => { const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(iso).toLocaleDateString(); };

function Trades({ list }: { list: BotTrade[] }) {
  if (!list.length) return null;
  return (
    <div className="tlist">
      <h3 className="sec-h">Trades the bot opened</h3>
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th scope="col">Trade</th><th scope="col" className="r">Lots</th><th scope="col">Stop-loss / take-profit</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {list.map((t) => (
            <tr key={t.id} className={cx('trade', t.status)}>
              <td><span className="sym-code">{t.symbol}</span> <span className={t.side === 'buy' ? 'side-buy' : 'side-sell'}>{t.side === 'buy' ? 'Buy' : 'Sell'}</span>
                {t.confluence ? <small>{t.confluence} signals agreed</small> : null}
                {t.status === 'closed' && t.closeNote ? <small>{t.closeNote}</small> : null}</td>
              <td className="r mono">{t.lots}</td>
              <td className="sl">SL {t.sl}<br />TP {t.tp}</td>
              <td><span className={cx('state', t.status === 'open' ? 'ok' : 'idle')}>{t.status === 'open' ? 'Open' : t.status === 'closed' ? 'Closed' : 'Sending'}</span></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

function Feed({ items }: { items: ActivityItem[] }) {
  return (
    <div className="feed">
      <h3 className="sec-h">What the bot is doing</h3>
      {!items.length ? <p className="muted small">Nothing yet. The bot looks at the market when each 15-minute candle closes, and writes here whenever it opens a trade, moves a stop, or skips one for a reason.</p> : (
        <ul className="feed-list">{items.map((it, i) => <li key={it.at + i} className={cx('feed-i', it.level)}><span className="feed-dot" aria-hidden="true" /><div><span>{it.message}</span><small className="muted">{ago(it.at)}</small></div></li>)}</ul>
      )}
    </div>
  );
}

export function Run({ b, subscribed, support, symbols, onManage }: { b: ReturnType<typeof useBroker>; subscribed: boolean; support: Config['support']; symbols: Sym[]; onManage?: () => void }) {
  const feed = useBotFeed(!!b.data && b.data.account.hasAccount);
  const a = b.data?.account; const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const lock = useLock();
  const sup = supportOf(support);
  if (!b.data) return <Waiting b={b} />;
  // A link that dropped (reconnecting) still shows the whole panel, so the user can always reach Stop. Only Start needs a live link.
  const linked = !!a && a.hasAccount && (a.status === 'connected' || a.status === 'reconnecting');
  const live = !!a && a.status === 'connected';
  const toggle = (start: boolean) => lock(async () => { setBusy(true); setErr(''); try { const r = await api<{ account: BrokerAccount }>(start ? '/broker/bot/start' : '/broker/bot/stop', {}); b.set(r.account); } catch (e2) { setErr((e2 as Error).message); b.reload(); } finally { setBusy(false); } });
  async function choose(symbol: string, broker: string) { try { const r = await api<{ account: BrokerAccount }>('/broker/symbol', { symbol, broker }); b.set(r.account); } catch (e2) { setErr((e2 as Error).message); } }
  if (!linked || !a) {
    return (
      <div className="panel">
        <div className="panel-head"><h2 className="panel-h">Run the bot</h2><span className="state idle"><Icon name="lock" size={14} />Locked</span></div>
        <p className="muted">{a?.hasAccount ? 'Your MT5 link needs attention before the bot can run.' : 'Connect your MT5 account first. Then you can start and stop the bot here and see what it is doing.'}</p>
        {a?.error && <ErrorCard a={a} />}
        {onManage && <div className="row-actions"><button className="btn primary" onClick={onManage}>{a?.hasAccount ? 'Fix the connection' : 'Connect MT5'}<Icon name="arrow" size={16} /></button></div>}
      </div>
    );
  }
  const mapping = Object.entries(a.mapping || {});
  const mapped = mapping.filter(([, m]) => m.status === 'mapped').length;
  const needsChoice = mapping.some(([, m]) => m.status === 'ambiguous');
  const stoppedMsg = a.botStoppedReason === 'subscription_expired' ? 'Your activation has expired, so the bot stopped opening new trades. Trades you already have keep their stop-loss and take-profit. Renew to start it again.' : '';
  const busyNow = !!feed && (a.botRunning || feed.trades.length > 0 || feed.activity.length > 0);
  const startOff = busy || !subscribed || mapped === 0 || !live;
  const why = !subscribed ? 'Renew your plan to start the bot.' : !live ? 'Waiting for the MT5 link to come back.' : mapped === 0 ? 'None of the pairs match your broker yet.' : '';
  const results = feed ? <>{<Trades list={feed.trades} />}<Feed items={feed.activity} /></> : null;
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">Run the bot</h2><span className={cx('state', a.botRunning ? 'ok' : 'idle')}><i className={cx('dot', a.botRunning && 'live')} aria-hidden="true" />{a.botRunning ? 'Running' : 'Stopped'}</span></div>
      <Stats a={a} />
      {onManage && <div className="row-actions"><button className="btn ghost manage" onClick={onManage}><Icon name="arrowLeft" size={16} />MT5 account and connection</button></div>}
      {a.error && <ErrorCard a={a} />}
      {stoppedMsg && !a.botRunning && <div className="note warn" role="status"><Icon name="info" size={16} />{stoppedMsg}</div>}
      {a.lastTradeError && (
        <div className="note warn" role="status"><Icon name="warn" size={16} /><div><b>{a.lastTradeError.title}</b>{a.lastTradeError.symbol ? ` (${a.lastTradeError.symbol})` : ''}<div>{a.lastTradeError.message}</div><small className="muted">{when(a.lastTradeError.at)} · the bot skipped that trade and carries on.</small></div></div>
      )}
      {b.data.limits && !b.data.limits.engineOn && <div className="note info" role="status"><Icon name="info" size={16} />The trading engine is not switched on yet. You can set everything up and start your bot, and it will begin when we switch the engine on.</div>}
      {a.botNote && <div className="note info" role="status"><Icon name="info" size={16} />{a.botNote}</div>}
      {feed?.lock?.locked && <div className="note warn" role="status"><Icon name="warn" size={16} />Daily loss limit reached. No new trades until tomorrow (UTC). Trades already open keep their stop-loss and take-profit.</div>}
      <div className="control">
        <div>
          <b>{a.botRunning ? 'The bot is running' : 'The bot is stopped'}</b>
          <p className="muted small">{a.botRunning ? 'Stopping only stops NEW trades. Trades you already have keep their stop-loss and take-profit.' : why || 'Check your settings below, then start. It looks at the market when each 15-minute candle closes.'}</p>
        </div>
        {a.botRunning
          ? <button className="btn lg" onClick={() => toggle(false)} disabled={busy}>{busy ? 'Please wait' : 'Stop the bot'}</button>
          : <button className="btn primary lg" onClick={() => toggle(true)} disabled={startOff}>{busy ? 'Please wait' : 'Start the bot'}</button>}
      </div>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      {busyNow && results}
      <Settings a={a} b={b} symbols={symbols} />
      {mapping.length > 0 && (
        <details className="map more" open={needsChoice || undefined}>
          <summary><span>Your broker&apos;s names for each pair<small>{mapped} of {mapping.length} matched</small></span><Icon name="chevron" size={16} /></summary>
          <ul className="map-list">
            {mapping.map(([sym, m]) => (
              <li key={sym}>
                <b>{sym}</b>
                {m.status === 'mapped' && <span className="ok-t"><Icon name="check" size={14} />{m.broker}</span>}
                {m.status === 'missing' && <span className="muted">Not offered by your broker, skipped</span>}
                {m.status === 'ambiguous' && (
                  <label className="choose"><span className="warn-t">Choose which one to trade</span>
                    <select defaultValue="" onChange={(e) => e.target.value && choose(sym, e.target.value)} aria-label={`Broker symbol for ${sym}`}>
                      <option value="" disabled>Select…</option>{(m.candidates || []).map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!busyNow && results}
      <p className="muted small">Trading carries a high risk of loss and no profit is promised.</p>
      {sup.first && <p className="muted small">Something not right? <a href={sup.first.href} target="_blank" rel="noreferrer">Contact support</a></p>}
    </div>
  );
}
