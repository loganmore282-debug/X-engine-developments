// The badge of an instrument: two small rounds, what is traded in front and what it is paid in behind it (gold and the US flag, bitcoin and the US flag,
// two flags for a currency pair). A share index is one thing, so it has one flag.
import { COIN_COLOURS, COIN_LOGOS } from '../core/coins';
const LAND: Record<string, string> = { USD: 'US', EUR: 'EU', GBP: 'GB', JPY: 'JP', CHF: 'CH', AUD: 'AU', CAD: 'CA', NZD: 'NZ', SEK: 'SE', NOK: 'NO', DKK: 'DK', PLN: 'PL', HUF: 'HU', CZK: 'CZ', TRY: 'TR', ZAR: 'ZA', MXN: 'MX', SGD: 'SG', HKD: 'HK', CNH: 'CN', CNY: 'CN', THB: 'TH', ILS: 'IL', INR: 'IN', KRW: 'KR', IDR: 'ID', MYR: 'MY', PHP: 'PH', TWD: 'TW', VND: 'VN', BRL: 'BR', CLP: 'CL', COP: 'CO', RUB: 'RU', RON: 'RO', AED: 'AE', SAR: 'SA', QAR: 'QA', KWD: 'KW', BHD: 'BH', OMR: 'OM', JOD: 'JO', EGP: 'EG', MAD: 'MA', TND: 'TN', NGN: 'NG', KES: 'KE', UGX: 'UG', TZS: 'TZ', GHS: 'GH', XOF: 'SN', PKR: 'PK', BDT: 'BD', LKR: 'LK', KZT: 'KZ', UZS: 'UZ' };
const INDEX: [RegExp, string][] = [[/^(US\d|NAS|SPX|DJ|USTEC|DXY)/, 'US'], [/^(DE|GER)\d/, 'DE'], [/^(UK\d|FTSE)/, 'GB'], [/^JPN?\d/, 'JP'], [/^FRA?\d/, 'FR'], [/^(HK\d|HSI)/, 'HK'], [/^AUS?\d/, 'AU'], [/^(EU\d|STOXX)/, 'EU'], [/^ES\d/, 'ES'], [/^IT\d/, 'IT'], [/^NL\d/, 'NL'], [/^CH\d/, 'CH'], [/^CN\d/, 'CN'], [/^IN\d/, 'IN']];
const METAL: Record<string, [string, string, string]> = { XPT: ['#AEB9C4', '#2C353E', 'Pt'], XPD: ['#C9BFB0', '#41382B', 'Pd'], XAL: ['#B9C0C7', '#333B43', 'Al'], XCU: ['#C77B4A', '#FFFFFF', 'Cu'], XNI: ['#8E9B94', '#FFFFFF', 'Ni'], XPB: ['#6B7480', '#FFFFFF', 'Pb'], XZN: ['#9AA7B5', '#26303A', 'Zn'] };
const BARS = 'M9.2 14.2l1.1-4.2h3.4l1.1 4.2zM4.600 19.200l1.100-4.200h4.300l1.100 4.200zM12.900 19.200l1.100-4.200h4.300l1.100 4.200z';
const BAR: Record<string, [string, string]> = { XAU: ['#E3B341', '#5B3F00'], XAG: ['#C3C8CF', '#3E454E'] };
const DROP = 'M12 4.500c3 3.700 5 6.300 5 9a5 5 0 0 1-10 0c0-2.700 2-5.300 5-9z'; const FLAME = 'M12.300 4c.500 3-3.900 4.900-3.900 9.200 0 .900.300 1.700.800 2.400-1.300-.500-2.100-1.700-2.300-3C5.700 14 5.500 15.200 5.500 16c0 0 0 0 0 0 .600 2.600 3.200 4.200 6.500 4.200s6.200-2.200 6.200-5.600c0-4.200-4.400-5.800-5.900-10.600z';

// What a name is made of: [what is traded, what it is paid in]. The second part is empty for things that are not a pair.
export const splitPair = (s: string): [string, string] => {
  const m = /^([A-Z0-9]{2,5})(USD|EUR|GBP|JPY|[A-Z]{3})$/.exec(s); if (!m || INDEX.some(([re]) => re.test(s))) return [s, ''];
  const [, a, b] = m; const known = LAND[a] || BAR[a] || METAL[a] || a === 'XNG' || COIN_COLOURS[a] || COIN_LOGOS.includes(a.toLowerCase());
  return known && (LAND[b] || BAR[b] || COIN_LOGOS.includes(b.toLowerCase())) ? [a, b] : [s, ''];
};
export const pairName = (s: string) => { const [a, b] = splitPair(s); return b ? `${a}/${b}` : s; };

const Img = ({ src, className }: { src: string; className?: string }) => <img className={className} src={src} alt="" loading="lazy" decoding="async" />;
const Draw = ({ bg, fg, d, text, className }: { bg: string; fg: string; d?: string; text?: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24"><rect width="24" height="24" fill={bg} />{d ? <path d={d} fill={fg} /> : <text x="12" y="16.500" textAnchor="middle" fontSize="12.500" fontWeight="700" fill={fg}>{text}</text>}</svg>
);
function Side({ k, className }: { k: string; className?: string }) {
  if (LAND[k]) return <Img src={`/flags/${LAND[k]}.svg`} className={className} />;
  if (BAR[k]) return <Draw bg={BAR[k][0]} fg={BAR[k][1]} d={BARS} className={className} />;
  if (METAL[k]) return <Draw bg={METAL[k][0]} fg={METAL[k][1]} text={METAL[k][2]} className={className} />;
  if (COIN_LOGOS.includes(k.toLowerCase())) return <Img src={`/coins/${k.toLowerCase()}.svg`} className={cx2(className)} />;
  if (k === 'OIL') return <Draw bg="#1F2328" fg="#F2F4F7" d={DROP} className={className} />;
  if (k === 'XNG') return <Draw bg="#1769C2" fg="#FFFFFF" d={FLAME} className={className} />;
  return <Draw bg={COIN_COLOURS[k] || '#5B6470'} fg="#FFFFFF" text={k.slice(0, 1)} className={className} />;
}
const cx2 = (c?: string) => `${c || ''} coin`;

export function PairIcon({ symbol, size = 36 }: { symbol: string; size?: number }) {
  const s = symbol.toUpperCase(); const st = { width: size, height: size };
  const [a, b] = s === 'USOIL' ? ['OIL', 'USD'] : s === 'UKOIL' ? ['OIL', 'GBP'] : splitPair(s);
  if (b) return <span className="pi two" style={st} aria-hidden="true"><Side k={b} className="q" /><Side k={a} className="b" /></span>;
  const land = INDEX.find(([re]) => re.test(s));
  if (land) return <span className="pi one" style={st} aria-hidden="true"><Img src={`/flags/${land[1]}.svg`} /></span>;
  return <span className="pi one txt" style={st} aria-hidden="true">{s.slice(0, 2)}</span>;
}
