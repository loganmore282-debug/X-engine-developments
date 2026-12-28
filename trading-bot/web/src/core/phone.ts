// Phone numbers for every country. The table holds the calling code, how long a number may be and an example; the server does the exact check.
import { COUNTRY_ROWS } from './countryData';

export interface Country { iso: string; code: string; min: number; max: number; example: string }
export const COUNTRIES: Country[] = COUNTRY_ROWS.split('|').map((r) => { const [iso, code, min, max, ...e] = r.split(','); return { iso, code, min: +min, max: +max, example: e.join(',') }; });
const byIso = new Map(COUNTRIES.map((c) => [c.iso, c]));
export const countryOf = (iso: string | null | undefined): Country => byIso.get(iso || '') || byIso.get('UG')!;

// Several countries share one calling code (1, 7, 44 ...): this is the one meant when only the code is known.
const MAIN: Record<string, string> = { 1: 'US', 7: 'RU', 39: 'IT', 44: 'GB', 47: 'NO', 61: 'AU', 212: 'MA', 262: 'RE', 290: 'SH', 358: 'FI', 590: 'GP', 599: 'CW' };
const byCode = new Map<string, Country>();
for (const c of COUNTRIES) if (!byCode.has(c.code) || MAIN[c.code] === c.iso) byCode.set(c.code, c);

// "+256772..." or "00256772..." typed, pasted or filled in by the browser: which country, and the rest. No calling code is the start of another, so the match is certain.
export function splitInternational(raw: string, current: Country): { country: Country; rest: string } | null {
  const v = raw.trim(); if (!/^(\+|00)/.test(v)) return null;
  const d = v.replace(/\D/g, '').replace(/^00/, '');
  for (let n = 1; n <= 3; n++) { const hit = byCode.get(d.slice(0, n)); if (hit && d.length >= n) return { country: hit.code === current.code ? current : hit, rest: d.slice(n) }; }
  return null;
}
export function phoneProblem(national: string, c: Country): 'empty' | 'letters' | 'length' | null {
  const v = national.trim(); if (!v) return 'empty';
  if (!/^[\d\s()./-]+$/.test(v)) return 'letters';
  const n = v.replace(/\D/g, '').length;
  return n < c.min || n > c.max + 1 ? 'length' : null;   // one more than the longest: people write the leading 0
}

// The first guess: the country used last on this device, else the one the clock is set to, else Uganda.
const ZONES: Record<string, string> = {
  'Africa/Kampala': 'UG', 'Africa/Nairobi': 'KE', 'Africa/Dar_es_Salaam': 'TZ', 'Africa/Kigali': 'RW', 'Africa/Bujumbura': 'BI', 'Africa/Juba': 'SS', 'Africa/Addis_Ababa': 'ET', 'Africa/Lubumbashi': 'CD', 'Africa/Kinshasa': 'CD', 'Africa/Lagos': 'NG', 'Africa/Accra': 'GH',
  'Africa/Johannesburg': 'ZA', 'Africa/Lusaka': 'ZM', 'Africa/Harare': 'ZW', 'Africa/Blantyre': 'MW', 'Africa/Maputo': 'MZ', 'Africa/Gaborone': 'BW', 'Africa/Windhoek': 'NA', 'Africa/Luanda': 'AO', 'Africa/Douala': 'CM', 'Africa/Abidjan': 'CI', 'Africa/Dakar': 'SN', 'Africa/Porto-Novo': 'BJ',
  'Africa/Lome': 'TG', 'Africa/Cairo': 'EG', 'Africa/Casablanca': 'MA', 'Africa/Algiers': 'DZ', 'Africa/Tunis': 'TN', 'Africa/Khartoum': 'SD', 'Africa/Mogadishu': 'SO', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN',
  'Asia/Karachi': 'PK', 'Asia/Dhaka': 'BD', 'Asia/Manila': 'PH', 'Asia/Jakarta': 'ID', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Singapore': 'SG', 'Asia/Shanghai': 'CN', 'Asia/Tokyo': 'JP', 'Asia/Bangkok': 'TH', 'Asia/Ho_Chi_Minh': 'VN', 'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE', 'Europe/Madrid': 'ES', 'Europe/Rome': 'IT', 'Europe/Lisbon': 'PT', 'Europe/Amsterdam': 'NL', 'Europe/Brussels': 'BE', 'Europe/Zurich': 'CH', 'Europe/Stockholm': 'SE', 'Europe/Oslo': 'NO', 'Europe/Istanbul': 'TR', 'Europe/Moscow': 'RU', 'America/New_York': 'US',
  'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US', 'America/Toronto': 'CA', 'America/Sao_Paulo': 'BR', 'America/Mexico_City': 'MX', 'America/Bogota': 'CO', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Pacific/Auckland': 'NZ',
};
const KEY = 'tb_country';
export function guessCountry(): Country {
  try { const s = localStorage.getItem(KEY); if (s && byIso.has(s)) return byIso.get(s)!; } catch { /* private mode */ }
  try { return countryOf(ZONES[Intl.DateTimeFormat().resolvedOptions().timeZone]); } catch { return countryOf('UG'); }
}
export function rememberCountry(iso: string) { try { localStorage.setItem(KEY, iso); } catch { /* private mode */ } }

const names = new Map<string, (iso: string) => string>();
export function countryName(iso: string, lang = 'en'): string {
  let f = names.get(lang);
  if (!f) { try { const d = new Intl.DisplayNames([lang, 'en'], { type: 'region' }); f = (x) => d.of(x) || x; } catch { f = (x) => x; } names.set(lang, f); }
  return f(iso);
}
export const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) && v.trim().length <= 120;
