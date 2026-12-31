// What the bot does, drawn into the candle chart: for every open trade a tinted zone up to the target and one down to the stop, with a labelled line for
// entry, take-profit and stop-loss; for the last closed trades a thin line from where they opened to where they closed.
// The vertical scale stretches so that these lines are in view, unless that would press the candles flat.
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { AutoscaleInfo, IChartApi, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';

export interface OpenMark { id: string; side: 'buy' | 'sell'; entry: number; sl: number | null; tp: number | null; tps?: number[] | null; steps?: number; at: number; label: string; result: string; win: boolean }
export interface PastMark { id: string; side: 'buy' | 'sell'; from: number; entry: number; to: number; exit: number; win: boolean }
export interface LayerData { open: OpenMark[]; past: PastMark[]; words: { tp: string; sl: string }; colours: { up: string; down: string; ink: string; bg: string; font: string } }
export type Bars = { current: [number, number, number, number, number][] };
const MAX_STRETCH = 4;

/** Index of the candle a moment falls into; -1 before the first one. */
export function barAt(bars: Bars['current'], t: number): number { let a = 0; let b = bars.length; while (a < b) { const m = (a + b) >> 1; if (bars[m][0] <= t) a = m + 1; else b = m; } return a - 1; }

export class TradeLayer implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null; private series: ISeriesApi<'Candlestick'> | null = null; private redraw: (() => void) | null = null; private data: LayerData | null = null;
  constructor(private bars: Bars) {}
  attached(p: SeriesAttachedParameter<Time>) { this.chart = p.chart as unknown as IChartApi; this.series = p.series as ISeriesApi<'Candlestick'>; this.redraw = p.requestUpdate; }
  detached() { this.chart = null; this.series = null; this.redraw = null; }
  set(d: LayerData) { this.data = d; this.redraw?.(); }

  autoscaleInfo(from: Logical, to: Logical): AutoscaleInfo | null {
    const l = this.data?.open; const b = this.bars.current; if (!l?.length || !b.length) return null; let lo = Infinity; let hi = -Infinity;
    for (let i = Math.max(0, Math.floor(from)); i <= Math.min(b.length - 1, Math.ceil(to)); i++) { hi = Math.max(hi, b[i][2]); lo = Math.min(lo, b[i][3]); }
    if (!(hi > lo)) return null; const want = l.flatMap((p) => [p.entry, p.sl, p.tp, ...(p.tps || [])]).filter((v): v is number => !!v).sort((x, y) => Math.max(lo - x, x - hi) - Math.max(lo - y, y - hi)); let minValue = lo; let maxValue = hi;   // the nearest first
    for (const v of want) { const a = Math.min(minValue, v); const z = Math.max(maxValue, v); if (z - a <= MAX_STRETCH * (hi - lo)) { minValue = a; maxValue = z; } }
    return { priceRange: { minValue, maxValue } };
  }
  paneViews() { return [{ zOrder: () => 'bottom' as const, renderer: () => ({ draw: (t: CanvasRenderingTarget2D) => this.zones(t) }) }, { zOrder: () => 'top' as const, renderer: () => ({ draw: (t: CanvasRenderingTarget2D) => this.marks(t) }) }]; }

  private x(t: number, before = 0): number | null { const i = barAt(this.bars.current, t); return i < 0 ? before : (this.chart?.timeScale().logicalToCoordinate(i as Logical) ?? null); }
  private y(p: number): number | null { return this.series?.priceToCoordinate(p) ?? null; }

  private zones(target: CanvasRenderingTarget2D) {
    const d = this.data; if (!d) return;
    target.useMediaCoordinateSpace(({ context: c, mediaSize: { width: w } }) => {
      for (const p of d.open) {
        const x = Math.max(0, this.x(p.at) ?? 0); const e = this.y(p.entry); if (e === null || x >= w) continue;
        const zone = (price: number | null, colour: string, alpha: number) => { const q = price ? this.y(price) : null; if (q === null) return; c.globalAlpha = alpha; c.fillStyle = colour; c.fillRect(x, Math.min(e, q), w - x, Math.abs(q - e)); };
        const safe = !!p.sl && (p.side === 'buy' ? p.sl >= p.entry : p.sl <= p.entry);   // the stop already protects profit
        zone(p.tp, d.colours.up, 0.12); zone(p.sl, safe ? d.colours.up : d.colours.down, safe ? 0.14 : 0.12); c.globalAlpha = 1;
      }
    });
  }

  private marks(target: CanvasRenderingTarget2D) {
    const d = this.data; if (!d) return; const k = d.colours;
    target.useMediaCoordinateSpace(({ context: c, mediaSize: { width: w, height: h } }) => {
      const arrow = (x: number, y: number, side: 'buy' | 'sell', colour: string) => { const s = side === 'buy' ? 1 : -1; c.beginPath(); c.moveTo(x, y + s * 3); c.lineTo(x - 5, y + s * 11); c.lineTo(x + 5, y + s * 11); c.closePath(); c.fillStyle = colour; c.fill(); c.lineWidth = 1.5; c.strokeStyle = k.bg; c.stroke(); };
      for (const p of d.past) {
        const a = this.x(p.from, NaN); const b = this.x(p.to, NaN); const y1 = this.y(p.entry); const y2 = this.y(p.exit); if (a === null || b === null || y1 === null || y2 === null || !(b >= 0) || !(a <= w)) continue;
        const colour = p.win ? k.up : k.down; c.setLineDash([3, 3]); c.lineWidth = 1.5; c.strokeStyle = colour; c.beginPath(); c.moveTo(a, y1); c.lineTo(b, y2); c.stroke(); c.setLineDash([]);
        arrow(a, y1, p.side, p.side === 'buy' ? k.up : k.down); c.beginPath(); c.arc(b, y2, 4, 0, 7); c.fillStyle = colour; c.fill(); c.lineWidth = 1.5; c.strokeStyle = k.bg; c.stroke();
      }
      const tags: { x: number; y: number; text: string; colour: string; solid: boolean }[] = [];
      for (const p of d.open) {
        const x = Math.max(0, this.x(p.at) ?? 0); if (x >= w) continue; const line = (price: number | null, colour: string, dash: number[], text: string, solid: boolean) => { const y = price ? this.y(price) : null; if (y === null || y < 0 || y > h) return; c.setLineDash(dash); c.lineWidth = 1.5; c.strokeStyle = colour; c.beginPath(); c.moveTo(x, y); c.lineTo(w, y); c.stroke(); c.setLineDash([]); if (solid && x > 10) { c.globalAlpha = 0.4; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(10, y); c.lineTo(x, y); c.stroke(); c.setLineDash([]); c.globalAlpha = 1; } tags.push({ x: solid ? 10 : x + 10, y, text, colour, solid }); };   // the names of target and stop sit on their lines, the trade itself at the left edge, away from the newest candles
        (p.tps || []).forEach((v, i) => line(v, k.up, [2, 4], `TP${i + 1}${i < (p.steps || 0) ? ' \u2713' : ''}`, false));
        line(p.tp, k.up, [6, 4], p.tps?.length ? `TP${p.tps.length + 1}` : d.words.tp, false); line(p.sl, k.down, [6, 4], d.words.sl, false); line(p.entry, k.ink, [], `${p.label}  ${p.result}`, true);
        const y = this.y(p.entry); if (y !== null && barAt(this.bars.current, p.at) >= 0) arrow(x, y, p.side, p.side === 'buy' ? k.up : k.down);
      }
      // Labels never lie on top of each other: a stop moved to the entry would otherwise hide its own name.
      tags.sort((a, b) => a.y - b.y); const H = 20; const at = tags.map((q) => Math.min(h - H / 2 - 2, Math.max(H / 2 + 2, q.y))); for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + H + 2); for (let i = at.length - 1, max = h - H / 2 - 2; i >= 0; i--, max -= H + 2) at[i] = Math.min(at[i], max);
      c.font = `600 12px ${k.font}`; c.textBaseline = 'middle';
      tags.forEach((q, i) => { const tw = c.measureText(q.text).width + 16; const tx = Math.max(10, Math.min(q.x, w - tw - 8)); c.beginPath(); c.roundRect(tx, at[i] - H / 2, tw, H, 7); c.fillStyle = q.solid ? k.ink : k.bg; c.fill(); if (!q.solid) { c.lineWidth = 1.25; c.strokeStyle = q.colour; c.stroke(); } c.fillStyle = q.solid ? k.bg : q.colour; c.fillText(q.text, tx + 8, at[i] + 0.5); });
    });
  }
}
