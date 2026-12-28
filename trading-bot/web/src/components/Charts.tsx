// Small charts drawn as plain SVG (no library): a sparkline for trends and a round gauge. Both are decorative summaries; the numbers beside them carry the meaning.
import type { ReactNode } from 'react';

export function Sparkline({ points, stroke = '#fff', fill = 'rgba(255,255,255,0.18)', label }: { points: number[]; stroke?: string; fill?: string; label?: string }) {
  const v = points.filter((n) => Number.isFinite(n));
  if (v.length < 2) return null;
  const w = 300, h = 54, pad = 4;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const x = (i: number) => (i / (v.length - 1)) * w;
  const y = (n: number) => h - pad - ((n - lo) / span) * (h - pad * 2);
  const line = v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      <path d={`${line} L${w} ${h} L0 ${h} Z`} fill={fill} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Ring({ value, size = 96, stroke = 9, label, children }: { value: number; size?: number; stroke?: number; label: string; children?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
        <circle className="t" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className="v" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} />
      </svg>
      <div className="ring-in">{children}</div>
    </div>
  );
}

// A filled line for a running total. Plain SVG; the numbers around it carry the meaning, so it is hidden from screen readers unless a label is given.
// `level`: the figures are an amount (equity), not a result, so the line fills the height instead of being pressed flat by a zero line far below it.
export function AreaLine({ values, height = 120, label, level }: { values: number[]; height?: number; label?: string; level?: boolean }) {
  const v = values.filter((n) => Number.isFinite(n));
  if (v.length < 2) return <div className="x-chart-empty" style={{ height }}>Not enough data yet</div>;
  const w = 600, pad = 8; const lo = level ? Math.min(...v) : Math.min(...v, 0), hi = level ? Math.max(...v) : Math.max(...v, 0), span = hi - lo || 1;
  const x = (i: number) => (i / (v.length - 1)) * w; const y = (n: number) => height - pad - ((n - lo) / span) * (height - pad * 2);
  const line = v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join(' ');
  const up = v[v.length - 1] >= (level ? v[0] : 0);
  return (
    <svg className={`x-area ${up ? 'up' : 'down'}`} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false" style={{ height }}>
      <line className="zero" x1="0" x2={w} y1={y(level ? v[0] : 0)} y2={y(level ? v[0] : 0)} />
      <path className="fill" d={`${line} L${w} ${height} L0 ${height} Z`} />
      <path className="stroke" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// One bar per day: blue above the line for a profit, red below it for a loss.
export function DayBars({ days, height = 110, label }: { days: { date: string; profit: number }[]; height?: number; label?: string }) {
  if (!days.length) return <div className="x-chart-empty" style={{ height }}>No closed trades in this period</div>;
  const w = 600; const max = Math.max(...days.map((d) => Math.abs(d.profit)), 0.01); const mid = height / 2; const bw = Math.min(26, (w / days.length) * 0.62);
  return (
    <svg className="x-bars" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false" style={{ height }}>
      <line className="zero" x1="0" x2={w} y1={mid} y2={mid} />
      {days.map((d, i) => { const h = Math.max(2, (Math.abs(d.profit) / max) * (mid - 6)); const cx = ((i + 0.5) / days.length) * w; return <rect key={d.date} className={d.profit >= 0 ? 'p' : 'l'} x={cx - bw / 2} width={bw} y={d.profit >= 0 ? mid - h : mid} height={h} rx="2" />; })}
    </svg>
  );
}
