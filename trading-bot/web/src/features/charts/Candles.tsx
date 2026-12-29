// The big candle chart. Candles come from the user's own broker through our server; the last one moves with the live price.
// Drawing, pinch, scroll and the crosshair are done by lightweight-charts (TradingView, Apache 2.0; its small mark in the corner is the credit it asks for).
import { useEffect, useRef, useState } from 'react';
import { CandlestickSeries, createChart, CrosshairMode, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { api } from '../../core/api';
import { useT } from '../../core/i18n';
import { cx } from '../../core/util';
import { signed } from '../../core/fmt';
import type { Position, TradeRow } from '../trading/Trading';
import { TradeLayer } from './tradeLayer';

export const FRAMES = { M1: 60e3, M5: 300e3, M15: 900e3, M30: 1800e3, H1: 3600e3, H4: 14400e3, D1: 86400e3, W1: 604800e3 } as const;
export type Frame = keyof typeof FRAMES;
type Bar = [number, number, number, number, number];   // time (ms), open, high, low, close
interface Bars { digits: number | null; candles: Bar[] }
export interface Quote { bid: number; ask: number }

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const colours = () => ({ up: css('--up'), down: css('--down'), ink: css('--muted'), grid: css('--grid'), line: css('--line-2'), bg: css('--card'), accent: css('--accent-fill') });
// The time axis shows the phone's own clock; day and week candles keep their date.
const toAxis = (ms: number, f: Frame) => ((f === 'D1' || f === 'W1' ? ms : ms - new Date(ms).getTimezoneOffset() * 60000) / 1000) as UTCTimestamp;

export function Candles({ symbol, frame, digits, positions, past, onQuote }: { symbol: string; frame: Frame; digits: number; positions: Position[]; past: TradeRow[]; onQuote: (q: Quote) => void }) {
  const t = useT(); const box = useRef<HTMLDivElement>(null); const chart = useRef<IChartApi | null>(null); const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const bars = useRef<Bar[]>([]); const lines = useRef<IPriceLine[]>([]); const layer = useRef<TradeLayer | null>(null); const quote = useRef(onQuote); quote.current = onQuote;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading'); const [msg, setMsg] = useState(''); const [again, setAgain] = useState(0); const [read, setRead] = useState<Bar | null>(null); const [themed, setThemed] = useState(0);

  useEffect(() => {   // the drawing itself: made once, repainted when the theme changes
    const el = box.current!; const c = colours();
    const ch = createChart(el, { autoSize: true, layout: { background: { color: 'transparent' }, textColor: c.ink, fontFamily: css('--num'), fontSize: 12 }, grid: { vertLines: { color: c.grid, style: LineStyle.Dotted }, horzLines: { color: c.grid, style: LineStyle.Dotted } },
      rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.12, bottom: 0.08 } }, timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4, barSpacing: 8, minBarSpacing: 2 }, crosshair: { mode: CrosshairMode.Normal }, handleScroll: { vertTouchDrag: false } });
    const s = ch.addSeries(CandlestickSeries, { borderVisible: false }); chart.current = ch; series.current = s; layer.current = new TradeLayer(bars); s.attachPrimitive(layer.current);
    const paint = () => { const k = colours(); ch.applyOptions({ layout: { textColor: k.ink }, grid: { vertLines: { color: k.grid }, horzLines: { color: k.grid } }, crosshair: { vertLine: { color: k.line, labelBackgroundColor: k.accent }, horzLine: { color: k.line, labelBackgroundColor: k.accent } } }); s.applyOptions({ upColor: k.up, downColor: k.down, wickUpColor: k.up, wickDownColor: k.down, priceLineColor: k.accent }); };
    paint(); const themed = () => { paint(); setThemed((n) => n + 1); }; window.addEventListener('tb:theme', themed);
    ch.subscribeCrosshairMove((p) => { const d = p.seriesData.get(s) as { open: number; high: number; low: number; close: number } | undefined; setRead(d ? [0, d.open, d.high, d.low, d.close] : null); });
    return () => { window.removeEventListener('tb:theme', themed); ch.remove(); chart.current = null; series.current = null; lines.current = []; };
  }, []);

  useEffect(() => { series.current?.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 1 / 10 ** digits } }); }, [digits]);

  useEffect(() => {   // one pair in one timeframe: first candles, then the live price, and older candles when scrolling back
    let off = false; let older = false; let end = false; const ms = FRAMES[frame]; const q = `symbol=${symbol}&tf=${frame}`; const ch = chart.current!; const s = series.current!;
    const point = (b: Bar) => ({ time: toAxis(b[0], frame), open: b[1], high: b[2], low: b[3], close: b[4] });
    const draw = () => s.setData(bars.current.map(point));
    const get = (before?: number) => api<Bars>(`/charts/candles?${q}${before ? `&before=${before}` : ''}`, undefined, true, false, { quiet: true, retries: before ? 0 : 2 });
    bars.current = []; s.setData([]); setState('loading'); setRead(null); ch.timeScale().applyOptions({ timeVisible: frame !== 'D1' && frame !== 'W1' });
    const merge = (fresh: Bar[]) => { if (!fresh.length) return; bars.current = [...bars.current.filter((b) => b[0] < fresh[0][0]), ...fresh]; };
    get().then((r) => { if (off) return; if (!r.candles.length) throw new Error(t('Your broker sent no candles for this pair yet. Try again in a minute.')); bars.current = r.candles; draw(); ch.timeScale().applyOptions({ barSpacing: 8 }); ch.timeScale().scrollToRealTime(); setState('ready'); })
      .catch((e) => { if (!off) { setMsg((e as Error).message); setState('failed'); } });
    let asking = false;
    const tick = async () => {      // once a second; on a slow line the next question waits for the answer to the last one
      if (asking || off || document.hidden || !bars.current.length) return;
      asking = true;
      try {
        const p = await api<Quote>(`/charts/price?symbol=${symbol}`, undefined, true, false, { quiet: true, retries: 0 }); if (off) return;
        quote.current(p); const last = bars.current[bars.current.length - 1];
        if (Date.now() >= last[0] + ms) { const r = await get(); if (off) return; const n = bars.current.length; merge(r.candles); if (bars.current.length !== n || r.candles.length) draw(); return; }   // a new candle began: read it from the broker
        const b: Bar = [last[0], last[1], Math.max(last[2], p.bid), Math.min(last[3], p.bid), p.bid]; bars.current[bars.current.length - 1] = b; s.update(point(b));
      } catch { /* the next tick tries again; the last candles stay */ } finally { asking = false; }
    };
    const id = window.setInterval(tick, 1000); const first = window.setTimeout(tick, 500);
    const back = (r: { from: number } | null) => {
      if (!r || r.from > 15 || older || end || off || !bars.current.length) return; older = true;
      get(bars.current[0][0]).then((x) => { if (off) return; if (x.candles.length < 2) end = true; else { bars.current = [...x.candles.filter((b) => b[0] < bars.current[0][0]), ...bars.current]; draw(); } }).catch(() => {}).finally(() => { window.setTimeout(() => { older = false; }, 600); });
    };
    ch.timeScale().subscribeVisibleLogicalRangeChange(back);
    return () => { off = true; window.clearInterval(id); window.clearTimeout(first); chart.current?.timeScale().unsubscribeVisibleLogicalRangeChange(back); };
  }, [symbol, frame, again]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {   // the trades of this pair (tradeLayer.ts), and their prices on the scale at the side
    const s = series.current; if (!s) return; lines.current.forEach((l) => s.removePriceLine(l)); lines.current = []; const c = colours(); const ink = css('--ink');
    const add = (price: number | null, color: string, text?: string) => { if (price) lines.current.push(s.createPriceLine({ price, color, title: '', lineVisible: false, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: text })); };
    positions.forEach((p) => { add(p.entry, ink, c.bg); add(p.sl, c.down); add(p.tp, c.up); });
    chart.current?.priceScale('right').applyOptions({ scaleMargins: positions.length ? { top: 0.16, bottom: 0.14 } : { top: 0.12, bottom: 0.08 } });
    layer.current?.set({ words: { tp: t('Take-profit'), sl: t('Stop-loss') }, colours: { up: c.up, down: c.down, ink, bg: c.bg, font: css('--num') },
      open: positions.map((p) => ({ id: p.id, side: p.side, entry: p.entry, sl: p.sl, tp: p.tp, tps: p.care?.tps, steps: p.care?.steps, at: Date.parse(p.openedAt) || 0, label: `${p.side === 'buy' ? t('Buy') : t('Sell')} ${p.lots}`, result: signed(p.profit), win: p.profit >= 0 })),
      past: past.flatMap((r) => (r.openedAt && r.closedAt && r.entry && r.closePrice ? [{ id: r.id, side: r.side, from: Date.parse(r.openedAt), entry: r.entry, to: Date.parse(r.closedAt), exit: r.closePrice, win: (r.profit ?? 0) >= 0 }] : [])) });
  }, [positions, past, symbol, frame, state, themed]);   // eslint-disable-line react-hooks/exhaustive-deps

  const o = read || (state === 'ready' ? bars.current[bars.current.length - 1] : null); const f = (n: number) => n.toFixed(digits);
  return (
    <div className="ck-plot" data-noswipe data-state={state}>
      {o && <p className={cx('ck-ohlc', o[4] >= o[1] ? 'up' : 'dn')}><span>O <b>{f(o[1])}</b></span><span>H <b>{f(o[2])}</b></span><span>L <b>{f(o[3])}</b></span><span>C <b>{f(o[4])}</b></span></p>}
      <div className="ck-canvas" ref={box} role="img" aria-label={t('{pair} candle chart, {frame}', { pair: symbol, frame })} />
      {state === 'loading' && <div className="ck-over" role="status" aria-label={t('Loading')}><span className="spin big" /></div>}
      {state === 'failed' && <div className="ck-over"><p>{msg}</p><button type="button" className="btn" onClick={() => setAgain((n) => n + 1)}>{t('Try again')}</button></div>}
    </div>
  );
}
