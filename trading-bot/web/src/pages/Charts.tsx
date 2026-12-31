// Charts: one large live candle chart, and every pair below it (beside it on a computer) with its own small chart of today. Tapping a pair puts it in the large chart.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../core/api';
import { useT } from '../core/i18n';
import { priceOf } from '../core/fmt';
import { useQuery } from '../core/query';
import { navigate, takePair, useHash } from '../core/route';
import { memorize, remember } from '../core/store';
import { cx } from '../core/util';
import { Icon } from '../components/Icon';
import { PairIcon, pairName } from '../components/PairIcon';
import { EmptyBlock, ErrorBlock } from '../components/ui';
import { useDash } from '../features/dashboard/context';
import { PageHead } from '../features/dashboard/parts';
import { PositionList, type TradeRow } from '../features/trading/Trading';
import { CrashProbe } from '../core/testHooks';
import type { Frame, Quote } from '../features/charts/Candles';

const Candles = lazy(() => import('../features/charts/Candles').then((m) => ({ default: m.Candles })));
const FRAME_KEYS: Frame[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
interface Item { symbol: string; label: string; digits: number | null; price: number | null; base: number | null; change: number | null; points: [number, number][]; missing?: boolean; failed?: boolean }
interface List { source: 'own' | 'feed' | 'none'; items: Item[] }

const show = (x: Item, n: number | null) => (n === null ? '—' : x.digits !== null ? n.toFixed(x.digits) : priceOf(x.symbol, n));
function Change({ v }: { v: number | null }) {
  const t = useT(); if (v === null) return null;
  return <span className={cx('ck-ch', v > 0 ? 'up' : v < 0 ? 'dn' : '')}>{v !== 0 && <i aria-hidden="true" />}{Math.abs(v).toFixed(2)}%<span className="sr-only"> {v > 0 ? t('up today') : v < 0 ? t('down today') : t('unchanged today')}</span></span>;
}
// Today's line: it grows from left to right through the day; the dashed line is yesterday's close.
function Mini({ x }: { x: Item }) {
  if (!x.points.length || x.base === null) return <svg className="mini" viewBox="0 0 96 40" aria-hidden="true"><path className="mini-b" d="M0 20H96" /></svg>;
  const v = x.points.map((p) => p[1]).concat(x.base); const lo = Math.min(...v); const span = Math.max(...v) - lo || 1; const y = (n: number) => (37 - ((n - lo) / span) * 34).toFixed(2);
  const line = [`0 ${y(x.base)}`, ...x.points.map(([i, n]) => `${Math.min(96, i + 1)} ${y(n)}`)]; const end = Math.min(96, x.points[x.points.length - 1][0] + 1);
  return (
    <svg className={cx('mini', (x.change || 0) >= 0 ? 'up' : 'dn')} viewBox="0 0 96 40" preserveAspectRatio="none" aria-hidden="true">
      <path className="mini-b" d={`M0 ${y(x.base)}H96`} /><path className="mini-a" d={`M${line.join('L')}L${end} ${y(x.base)}Z`} /><path className="mini-l" d={`M${line.join('L')}`} />
    </svg>
  );
}

export default function Charts() {
  const t = useT(); const { symbols, tr, user, linkedOk, goTab } = useDash();
  const q = useQuery<List>('charts:list', () => api('/charts/list'), { staleMs: 7000, pollMs: 10000, live: ['bot'] });
  const watched = symbols.map((x) => x.name).join(); const seen = useRef(watched); useEffect(() => { if (seen.current !== watched) { seen.current = watched; q.refetch(); } }, [watched]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [sym, setSym] = useState(() => remember<string>('charts.symbol', '')); const [frame, setFrame] = useState<Frame>(() => remember<Frame>('charts.frame', 'H1'));
  const hash = useHash(); useEffect(() => { const p = takePair(); if (p) { setSym(p); memorize('charts.symbol', p); } }, [hash]);   // from a push notification
  const [quote, setQuote] = useState<(Quote & { symbol: string }) | null>(null);
  const items: Item[] = q.data ? q.data.items : symbols.map((s) => ({ symbol: s.name, label: s.label, digits: null, price: null, base: null, change: null, points: [] }));
  const openOf = (s: string) => (tr.pos || []).find((p) => p.symbol === s); const sorted = [...items].sort((a, b) => Number(!!openOf(b.symbol)) - Number(!!openOf(a.symbol)));   // pairs with an open trade come first
  const cur = items.find((x) => x.symbol === sym && !x.missing) || (!sym && sorted.find((x) => !x.missing)) || items.find((x) => !x.missing) || items[0];
  const name = cur?.symbol || ''; const source = q.data?.source;
  const onQuote = useCallback((p: Quote) => setQuote({ ...p, symbol: name }), [name]);
  const mine = useMemo(() => (tr.pos || []).filter((p) => p.symbol === name), [tr.pos, name]);
  const pastQ = useQuery<{ trades: TradeRow[] }>(name && linkedOk ? `charts:past:${name}` : null, () => api(`/broker/trades?status=closed&symbol=${encodeURIComponent(name)}&limit=12`), { staleMs: 30000, live: ['trade'] }); const past = useMemo(() => pastQ.data?.trades || [], [pastQ.data]);
  const pick = (s: string) => { setSym(s); memorize('charts.symbol', s); if (window.innerWidth < 1024) window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const now = quote && quote.symbol === name ? quote : null; const bid = now ? now.bid : cur?.price ?? null; const digits = cur?.digits ?? (bid !== null ? (priceOf(name, bid).split('.')[1] || '').length : 5);
  const change = cur && bid !== null && cur.base ? (bid / cur.base - 1) * 100 : cur?.change ?? null;
  return (
    <>
      <CrashProbe name="charts" />
      <PageHead title={t('Charts')} />
      <div className="ck-grid">
        <section className="ck" aria-label={t('Chart')}>
          {cur && (
            <header className="ck-h">
              <PairIcon symbol={name} size={42} />
              <div className="ck-id"><h2>{pairName(name)}</h2><small>{cur.label}</small></div>
              {bid !== null && <div className="ck-now"><b>{bid.toFixed(digits)}</b><Change v={change} /></div>}
            </header>
          )}
          {!q.data && q.error ? <ErrorBlock text={t('We could not load the prices.')} onRetry={q.refetch} />
            : source === 'none' ? <EmptyBlock icon="candles" title={t('Connect MT5 to see live charts')} text={t('Prices come straight from your own broker, so they match your MetaTrader 5.')} action={<button type="button" className="btn primary" onClick={() => navigate(user.subscribed ? '#/mt5' : '#/me/plan')}>{user.subscribed ? t('Connect MT5') : t('Activate first')}<Icon name="arrow" size={16} /></button>} />
            : (
              <>
                <div className="ck-tf" role="group" aria-label={t('Timeframe')} data-noswipe>{FRAME_KEYS.map((f) => <button key={f} type="button" aria-pressed={frame === f} className={cx(frame === f && 'on')} onClick={() => { setFrame(f); memorize('charts.frame', f); }}>{f}</button>)}</div>
                <Suspense fallback={<div className="ck-plot" />}>{source && name ? <Candles symbol={name} frame={frame} digits={digits} positions={mine} past={past} onQuote={onQuote} /> : <div className="ck-plot" />}</Suspense>
                <dl className="ck-q"><div><dt>{t('Sell at')}</dt><dd>{now ? now.bid.toFixed(digits) : '—'}</dd></div><div><dt>{t('Buy at')}</dt><dd>{now ? now.ask.toFixed(digits) : '—'}</dd></div><div><dt>{t('Spread')}</dt><dd>{now ? (now.ask - now.bid).toFixed(digits) : '—'}</dd></div></dl>
                {mine.length > 0 && <div className="ck-open"><h3>{mine.length > 1 ? t('Open trades') : t('Open trade')}</h3><PositionList pos={mine} /></div>}
              </>
            )}
        </section>
        <section className="ck-all" aria-labelledby="ck-all-h">
          <header className="ck-all-t"><h2 id="ck-all-h">{t('Your pairs')}</h2>{linkedOk && <button type="button" className="btn sm" onClick={() => { memorize('bot.view', 'pairs'); goTab('bot'); }}><Icon name="plus" size={16} />{t('Choose pairs')}</button>}</header>
          <ul>
            {sorted.map((x) => { const o = openOf(x.symbol); return (
              <li key={x.symbol}>
                <button type="button" className={cx('ck-t', x.symbol === name && 'on')} aria-pressed={x.symbol === name} disabled={x.missing} onClick={() => pick(x.symbol)}>
                  <span className="ck-t-h"><PairIcon symbol={x.symbol} size={28} /><b>{pairName(x.symbol)}</b>{o && <Icon name={o.side === 'buy' ? 'arrowUp' : 'arrowDown'} size={16} className={cx('ck-t-o', o.side)} />}{o && <span className="sr-only">{o.side === 'buy' ? t('Open buy trade') : t('Open sell trade')}</span>}</span>
                  <Mini x={x} />
                  <span className="ck-t-f"><b>{x.missing ? t('Not at your broker') : show(x, x.price)}</b><Change v={x.change} /></span>
                </button>
              </li>
            ); })}
          </ul>
        </section>
      </div>
    </>
  );
}
