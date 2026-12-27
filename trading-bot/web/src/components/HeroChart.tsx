import { useMemo } from 'react';

// A decorative candlestick picture. The prices are made up by a fixed formula, so it is the same every time; it is an
// illustration only and says so. Motion is transform/opacity only (candles grow in, the last one breathes).
export function HeroChart() {
  const { candles, line, tip } = useMemo(() => {
    const W = 520, H = 250, n = 24, step = W / n;
    const price = (i: number) => 150 - i * 2.2 + 30 * Math.sin(i * 0.5 + 0.4) + 13 * Math.sin(i * 1.35 + 1);
    const out: { x: number; o: number; c: number; h: number; l: number }[] = []; const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const o = price(i - 1) + Math.sin(i * 7.3) * 4, c = price(i); const j = Math.abs(Math.sin(i * 12.9898)) ;
      out.push({ x: step * i + step / 2, o, c, h: Math.min(o, c) - 6 - j * 12, l: Math.max(o, c) + 6 + Math.abs(Math.sin(i * 3.1)) * 12 }); pts.push([step * i + step / 2, (o + c) / 2]);
    }
    // a smooth gold line through the candle middles
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) { const [px, py] = pts[i - 1], [x, y] = pts[i]; const mx = (px + x) / 2; d += ` C${mx},${py} ${mx},${y} ${x},${y}`; }
    return { candles: out, line: d, tip: pts[pts.length - 1] };
  }, []);
  const step = 520 / 24;
  return (
    <svg className="hero-chart" viewBox="0 30 520 200" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="hcFade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#F2B84B" stopOpacity="0" /><stop offset=".35" stopColor="#F2B84B" stopOpacity=".9" /><stop offset="1" stopColor="#F6C564" /></linearGradient>
      </defs>
      {[50, 100, 150, 200].map((y) => <line key={y} x1="0" x2="520" y1={y} y2={y} className="grid-line" />)}
      {candles.map((c, i) => {
        const up = c.c <= c.o; const top = Math.min(c.o, c.c); const hgt = Math.max(5, Math.abs(c.o - c.c)); const col = up ? '#3DDC97' : '#FF6B6B';
        return (
          <g key={i} className={i === candles.length - 1 ? 'candle last' : 'candle'} style={{ animationDelay: `${120 + i * 38}ms` }}>
            <line x1={c.x} x2={c.x} y1={c.h} y2={c.l} stroke={col} strokeWidth="1.6" strokeOpacity=".7" strokeLinecap="round" />
            <rect x={c.x - step * 0.3} y={top} width={step * 0.6} height={hgt} rx="2.2" fill={col} fillOpacity=".85" />
          </g>
        );
      })}
      <path d={line} className="trend" fill="none" stroke="url(#hcFade)" strokeWidth="2.4" strokeLinecap="round" pathLength={1} />
      <circle cx={tip[0]} cy={tip[1]} r="9" className="tip-halo" /><circle cx={tip[0]} cy={tip[1]} r="4" fill="#F6C564" className="tip" />
    </svg>
  );
}
