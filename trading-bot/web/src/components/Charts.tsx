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
