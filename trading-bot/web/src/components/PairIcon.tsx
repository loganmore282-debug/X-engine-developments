// The round badge of an instrument: two flags for a currency pair, a coin for gold, silver and crypto, one flag for a share index.
const LAND: Record<string, string> = { USD: 'US', EUR: 'EU', GBP: 'GB', JPY: 'JP', CHF: 'CH', AUD: 'AU', CAD: 'CA', NZD: 'NZ', ZAR: 'ZA', CNH: 'CN', SGD: 'SG', HKD: 'HK', SEK: 'SE', NOK: 'NO', MXN: 'MX', TRY: 'TR' };
const INDEX: [RegExp, string][] = [[/^(US|NAS|SPX|DJ|USTEC)/, 'US'], [/^(DE|GER)/, 'DE'], [/^(UK|FTSE)/, 'GB'], [/^(JP|JPN)/, 'JP'], [/^(FR|FRA)/, 'FR'], [/^(HK|HSI)/, 'HK'], [/^AUS/, 'AU'], [/^(EU|STOXX)/, 'EU']];
const COIN: Record<string, { bg: string; fg: string; d: string }> = {
  XAU: { bg: '#E3B341', fg: '#5B3F00', d: 'M9.2 15.5l1.1-4h3.4l1.1 4zM5 20.5l1.1-4h4.2l1.1 4zM12.600 20.500l1.100-4h4.200l1.100 4z' },
  XAG: { bg: '#C3C8CF', fg: '#3E454E', d: 'M9.2 15.5l1.1-4h3.4l1.1 4zM5 20.5l1.1-4h4.2l1.1 4zM12.600 20.500l1.100-4h4.200l1.100 4z' },
  BTC: { bg: '#F2921D', fg: '#FFFFFF', d: 'M9 6h1.500V4.500h1.500V6h1V4.500h1.500v1.600c1.800.300 2.900 1.400 2.900 3 0 1.200-.600 2.100-1.600 2.600 1.400.400 2.200 1.500 2.200 3 0 1.900-1.400 3.100-3.500 3.300v1.600H13V18h-1v1.600h-1.500V18H8v-1.800h1.200V7.800H8V6zm2.300 1.900v3h2c1.100 0 1.700-.6 1.700-1.500s-.6-1.500-1.700-1.500zm0 4.900v3.300h2.300c1.200 0 1.900-.6 1.900-1.650s-.7-1.650-1.900-1.650z' },
  ETH: { bg: '#6277D6', fg: '#FFFFFF', d: 'M12 3.500l5 8.300-5 3-5-3zM12 16.300l5-3L12 20.500l-5-7.200z' },
};
export const splitPair = (s: string): [string, string] => (/^[A-Z]{6}$/.test(s) ? [s.slice(0, 3), s.slice(3)] : [s, '']);
export const pairName = (s: string) => { const [a, b] = splitPair(s); return b ? `${a}/${b}` : s; };

const FlagDot = ({ iso, className }: { iso: string; className?: string }) => <img className={className} src={`/flags/${iso}.svg`} alt="" loading="lazy" decoding="async" />;
const Coin = ({ k, className }: { k: string; className?: string }) => { const c = COIN[k]; return <svg className={className} viewBox="0 0 24 24"><rect width="24" height="24" fill={c.bg} /><path d={c.d} fill={c.fg} fillRule="evenodd" /></svg>; };

export function PairIcon({ symbol, size = 36 }: { symbol: string; size?: number }) {
  const [a, b] = splitPair(symbol.toUpperCase()); const st = { width: size, height: size };
  if (COIN[a]) return <span className="pi one" style={st} aria-hidden="true"><Coin k={a} /></span>;
  if (LAND[a] && LAND[b]) return <span className="pi two" style={st} aria-hidden="true"><FlagDot iso={LAND[b]} className="q" /><FlagDot iso={LAND[a]} className="b" /></span>;
  const land = INDEX.find(([re]) => re.test(a));
  if (land) return <span className="pi one" style={st} aria-hidden="true"><FlagDot iso={land[1]} /></span>;
  return <span className="pi one txt" style={st} aria-hidden="true">{a.slice(0, 2)}</span>;
}
