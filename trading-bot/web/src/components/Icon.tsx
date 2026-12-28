// One small icon set, drawn for this site: 24px grid, 1.75 round strokes, no fills. Decorative unless a label is given.
const P: Record<string, string> = {
  userPlus: '<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20c.6-3.8 3.1-6 6.5-6s5.9 2.2 6.5 6"/><path d="M19 6.5v6M16 9.5h6"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3"/><path d="M4 7.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 1 4 7.5Z"/><circle cx="16" cy="13.5" r=".9"/>',
  shieldCheck: '<path d="M12 3l7 3v5.5c0 4.2-2.8 7.5-7 9.5-4.2-2-7-5.3-7-9.5V6l7-3Z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>',
  shieldLine: '<path d="M12 3l7 3v5.5c0 4.2-2.8 7.5-7 9.5-4.2-2-7-5.3-7-9.5V6l7-3Z"/><path d="M8.5 12.5h7"/>',
  plug: '<path d="M9 3v4M15 3v4"/><path d="M6.5 7h11v3.5a5.5 5.5 0 0 1-11 0V7Z"/><path d="M12 16v5"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10.2 8.6l5.2 3.4-5.2 3.4V8.6Z"/>',
  gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l3.8-5"/><circle cx="12" cy="17" r=".9"/>',
  power: '<path d="M12 3v8"/><path d="M6.8 6.8a8 8 0 1 0 10.4 0"/>',
  vault: '<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M12 9v1.2M12 13.8V15M9 12h1.2M13.8 12H15"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',
  chain: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8 14l3-3.2 3 2.2 5-6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 9V6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15H9"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  paste: '<rect x="6" y="5" width="12" height="16" rx="2.5"/><path d="M9 5v-.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V5"/><path d="M9.5 12h5M9.5 15.5h3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  warn: '<path d="M12 4l9 16H3L12 4Z"/><path d="M12 10v4M12 17.2v.1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  metal: '<path d="M3 18l2.2-6h13.6L21 18H3Z"/><path d="M8.2 12l1.4-4.5h4.8L15.8 12"/>',
  forex: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.2 3.2 14.8 0 18M12 3c-3.2 3.2-3.2 14.8 0 18"/>',
  index: '<path d="M5 20v-7M10 20V6M15 20v-9M20 20V9"/>',
  btc: '<circle cx="12" cy="12" r="9"/><path d="M10 7.5v9M10 7.5h3a2.25 2.25 0 0 1 0 4.5h-3m0 0h3.4a2.25 2.25 0 0 1 0 4.5H10M11.5 6v1.5M11.5 16.5V18"/>',
  headset: '<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="6" rx="1.6"/><rect x="17" y="13" width="4" height="6" rx="1.6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9.5 8h5M9.5 12h5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  candles: '<path d="M7 3v3M7 14v4M17 6v3M17 17v3"/><rect x="4.5" y="6" width="5" height="8" rx="1"/><rect x="14.5" y="9" width="5" height="8" rx="1"/>',
  trade: '<path d="M4.5 17.5l5-6 3.5 3.5 6-7.5"/><circle cx="4.5" cy="17.5" r="1.7" fill="currentColor"/><circle cx="9.5" cy="11.5" r="1.7" fill="currentColor"/><circle cx="13" cy="15" r="1.7" fill="currentColor"/><circle cx="19" cy="7.5" r="1.7" fill="currentColor"/>',
  quotes: '<path d="M7 20V5M3.5 8.5L7 5l3.5 3.5"/><path d="M17 4v15M13.5 15.5L17 19l3.5-3.5"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 4v4.5H8"/><path d="M12 7.5V12l3 2"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c.7-4 3.6-6.2 7.5-6.2s6.8 2.2 7.5 6.2"/>',
  logout: '<path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10"/><path d="M15 8l4 4-4 4M19 12H9"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  monitor: '<rect x="3.5" y="4.5" width="17" height="12" rx="2.5"/><path d="M8.5 20h7M12 16.5V20"/>',
  sparkLine: '<path d="M3 15l4-4 3 3 5-7 6 6"/>',
};
export type IconName = keyof typeof P;
export function Icon({ name, size = 22, label, className }: { name: IconName; size?: number; label?: string; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false" dangerouslySetInnerHTML={{ __html: P[name] }} />
  );
}
export const kindIcon = (kind: string): IconName => (kind === 'metal' ? 'metal' : kind === 'index' ? 'index' : kind === 'crypto' ? 'btc' : 'forex');
