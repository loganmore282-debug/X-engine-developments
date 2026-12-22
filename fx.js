'use strict';
// COUNTRIES AND CURRENCIES. Everything is stored and paid in UGX (the base). A member of another country sees their own currency: the owner sets, for each country, how many UGX
// one unit of that currency is worth (Admin > Countries), and the server converts every amount it sends to that member (and every amount that member types) with the functions here.
// Whole numbers only: a converted amount is rounded to the nearest whole unit, and prices, prizes and bonuses to a "best fit" (3 significant digits, e.g. 11,538 -> 11,540).
// The same rounding is copied into the member app (user-src/original_module.js, "FX" block) for the few figures it works out itself; test-fx.js keeps the two identical.

const COUNTRIES = [
  { key: 'ug', iso: 'UG', name: 'Uganda', dial: '256', code: 'UGX', symbol: 'UGX', tzMin: 180, min: 9, max: 9, base: true },
  { key: 'ng', iso: 'NG', name: 'Nigeria', dial: '234', code: 'NGN', symbol: '₦', tzMin: 60, min: 10, max: 10 },
  { key: 'et', iso: 'ET', name: 'Ethiopia', dial: '251', code: 'ETB', symbol: 'Br', tzMin: 180, min: 9, max: 9 },
  { key: 'rw', iso: 'RW', name: 'Rwanda', dial: '250', code: 'RWF', symbol: 'FRw', tzMin: 120, min: 9, max: 9 },
  { key: 'ke', iso: 'KE', name: 'Kenya', dial: '254', code: 'KES', symbol: 'KSh', tzMin: 180, min: 9, max: 9 },
  { key: 'tz', iso: 'TZ', name: 'Tanzania', dial: '255', code: 'TZS', symbol: 'TSh', tzMin: 180, min: 9, max: 9 },
  { key: 'za', iso: 'ZA', name: 'South Africa', dial: '27', code: 'ZAR', symbol: 'R', tzMin: 120, min: 9, max: 9 },
  { key: 'zm', iso: 'ZM', name: 'Zambia', dial: '260', code: 'ZMW', symbol: 'ZK', tzMin: 120, min: 9, max: 9 },
  { key: 'tg', iso: 'TG', name: 'Togo', dial: '228', code: 'XOF', symbol: 'CFA', tzMin: 0, min: 8, max: 8 },
  { key: 'sn', iso: 'SN', name: 'Senegal', dial: '221', code: 'XOF', symbol: 'CFA', tzMin: 0, min: 9, max: 9 },
  { key: 'ci', iso: 'CI', name: "Cote d'Ivoire", dial: '225', code: 'XOF', symbol: 'CFA', tzMin: 0, min: 10, max: 10 },
  { key: 'bf', iso: 'BF', name: 'Burkina Faso', dial: '226', code: 'XOF', symbol: 'CFA', tzMin: 0, min: 8, max: 8 },
  { key: 'cm', iso: 'CM', name: 'Cameroon', dial: '237', code: 'XAF', symbol: 'CFA', tzMin: 60, min: 9, max: 9 },
  { key: 'bj', iso: 'BJ', name: 'Benin', dial: '229', code: 'XOF', symbol: 'CFA', tzMin: 60, min: 8, max: 10 },
];

// ---- ACCOUNT NUMBERS (sign-up and sign-in) -----------------------------------------------------------------------------------------------------------------------------------
// For each offered country: the national number's length, the digits a MOBILE number may start with (so a landline or a typo is refused), and what to do with the leading 0 people type
// locally. 'strip' = it is only the dialling habit (0803... is +234 803...), 'keep' = it belongs to the number (Cote d'Ivoire's 10-digit numbers all start 0: 07 12 34 56 78).
// Benin moved to 10 digits in 2024 (01 + the old 8): a member may still type the old 8 digits, and the stored number always has the 01. Uganda is handled by the region's own cleanPhone().
// The member app carries the same table (ACCOUNT_RULES) and test-account-numbers.js keeps the two equal.
const PHONE_RULES = {
  NG: { len: [10, 10], lead: '^[789]', zero: 'strip', ex: '803 123 4567' },
  ET: { len: [9, 9], lead: '^[79]', zero: 'strip', ex: '911 234 567' },
  RW: { len: [9, 9], lead: '^7', zero: 'strip', ex: '788 123 456' },
  KE: { len: [9, 9], lead: '^(7|1[01])', zero: 'strip', ex: '712 345 678' },
  TZ: { len: [9, 9], lead: '^[67]', zero: 'strip', ex: '754 123 456' },
  ZA: { len: [9, 9], lead: '^[678]', zero: 'strip', ex: '82 123 4567' },
  ZM: { len: [9, 9], lead: '^[79]', zero: 'strip', ex: '97 123 4567' },
  TG: { len: [8, 8], lead: '^[79]', zero: 'strip', ex: '90 12 34 56' },
  SN: { len: [9, 9], lead: '^7', zero: 'strip', ex: '77 123 45 67' },
  CI: { len: [10, 10], lead: '^0[157]', zero: 'keep', ex: '07 12 34 56 78' },
  BF: { len: [8, 8], lead: '^[567]', zero: 'strip', ex: '70 12 34 56' },
  CM: { len: [9, 9], lead: '^6', zero: 'strip', ex: '6 71 23 45 67' },
  BJ: { len: [10, 10], lead: '^01', zero: 'keep', legacy8: '^[4569]', ex: '01 97 12 34 56' },
};
// What a member typed after the dialling code, as the national digits of the stored number, or null. `raw` may carry spaces, dashes, a leading 0 or (for a country that keeps it) the zero.
function nationalOf(iso, raw) {
  const r = PHONE_RULES[iso];
  if (!r) return null;
  let d = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (r.zero === 'strip') d = d.replace(/^0+/, '');
  else { d = d.replace(/^0{2,}/, '0'); if (r.legacy8 && d.length === 8 && new RegExp(r.legacy8).test(d)) d = '01' + d; }
  if (d.length < r.len[0] || d.length > r.len[1]) return null;
  return new RegExp(r.lead).test(d) ? d : null;
}

const BY_KEY = new Map(COUNTRIES.map(c => [c.key, c]));
const BY_DIAL = COUNTRIES.slice().sort((a, b) => b.dial.length - a.dial.length);
function countryByKey(k) { return BY_KEY.get(String(k || '').toLowerCase()) || null; }
// The country a stored account number belongs to: its dialling code, or Uganda (numbers kept in Uganda's own shapes, and numbers of a country no longer offered).
function countryOfPhone(phone) {
  if (String(phone == null ? '' : phone).indexOf('@') >= 0) return BY_KEY.get('ug');   // an email login: Uganda (the base country), whatever digits the email holds
  const d = String(phone == null ? '' : phone).replace(/\D/g, '');
  if (!d || /^0/.test(String(phone || '').trim()) || !/^\+|^\d{8,}/.test(String(phone || '').trim())) return BY_KEY.get('ug');
  const hit = BY_DIAL.find(c => d.startsWith(c.dial));
  return hit || BY_KEY.get('ug');
}
// A country's rate: UGX per 1 unit of its currency, a positive number, or 0 when the owner has not set one (the member then simply sees UGX).
function rateOf(rates, key) {
  const n = Number(rates && rates[key]);
  return Number.isFinite(n) && n > 0 && n <= 1e7 ? n : 0;
}
// The conversion record for one member: null for Uganda (nothing to convert) or a country with no rate.
function fxFor(phone, rates) {
  const c = countryOfPhone(phone);
  if (!c || c.base) return null;
  const rate = rateOf(rates, c.key);
  return rate > 0 ? { country: c.key, code: c.code, symbol: c.symbol, rate, tzMin: c.tzMin } : null;
}
// Local amount from UGX. mode: 'exact' nearest whole unit, 'nice' best fit (3 significant digits, never below 1 for a positive amount), 'ceil' best fit rounded UP (a minimum must
// never be converted to something a member can satisfy with less than the real minimum).
function niceStep(v) { const digits = Math.floor(Math.log10(Math.max(1, v))) + 1; return digits > 3 ? Math.pow(10, digits - 3) : 1; }
function toLocal(ugx, rate, mode) {
  const u = Number(ugx);
  if (!Number.isFinite(u) || !(rate > 0)) return 0;
  const neg = u < 0, v = Math.abs(u) / rate;
  let out;
  if (mode === 'nice' || mode === 'ceil') {
    const step = niceStep(v);
    out = mode === 'ceil' ? Math.ceil(v / step - 1e-9) * step : Math.round(v / step) * step;
    if (v > 0 && out < 1) out = 1;
  } else out = Math.round(v);
  return neg ? -out : out;
}
// UGX from a local amount a member typed: a whole number of UGX.
function toUGX(local, rate) {
  const l = Number(local);
  if (!Number.isFinite(l) || !(rate > 0)) return NaN;
  return Math.round(l * rate);
}
function group(n) { return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

// ---- which numbers in a response are money -------------------------------------------------------------------------------------------------------------------------------
// Matched on the key's own name. Every other number (counts, days, percentages, times, ids) is left alone. test-fx.js walks the real answers of every member route and fails on
// a number whose key is in neither list, so a new money field cannot be forgotten.
const MONEY_KEYS = new Set(['walletBalance', 'totalDeposited', 'totalEarned', 'totalInvested', 'totalWithdrawn', 'commission', 'teamCommission', 'teamDeposits', 'deposited', 'invested', 'withdrawn',
  'amount', 'principal', 'dailyPayout', 'hourlyPayout', 'earnings', 'expectedReturn', 'paidOut', 'displayAmount', 'amountPaid', 'net', 'earnedProfit', 'remaining', 'balance', 'newBalance', 'fee', 'price',
  'reward', 'target', 'minDeposit', 'minWithdraw', 'maxWithdraw', 'withdrawMultiple', 'welcomeBonus', 'dailyCheckin', 'turntableDailyMin', 'turntableDailyMax', 'usdtRate', 'rate', 'prize', 'payout', 'earned', 'bonus', 'refund', 'refunded',
  'stake', 'win', 'current', 'dailyMin', 'dailyMax', 'nextMin', 'nextMax', 'slices', 'prizes']);
// Figures that are prices, prizes and rules: the "best fit" rounding. Minimums round UP.
const NICE_ROUTES = [/^\/public\/products/, /^\/public\/settings/, /^\/bonus\//, /^\/wheel\//, /^\/duel\/config/, /^\/turntable\//, /^\/invest\//];
const CEIL_KEYS = new Set(['minDeposit', 'minWithdraw', 'withdrawMultiple']);
// Numbers that look like money by name but are not (kept so the test can tell "known" from "forgotten").
const NOT_MONEY_KEYS = new Set(['checkinStreak', 'l1', 'l2', 'l3', 'vipLevel', 'localLength', 'utcOffsetMin', 'commissionPaidLevels', 'cycle', 'payoutsMade', 'payoutsTotal', 'periodMs', 'serverNow',
  'buyLimit', 'multiplier', 'order', 'spinCount', 'vip', 'authCardBlur', 'authCardOpacity', 'authHeroBlur', 'authHeroOpacity', 'balanceCountSeconds', 'bannerSlideSeconds', 'commL1', 'commL2', 'commL3',
  'cycleDays', 'innerBgBlur', 'innerBgOpacity', 'loaderBgBlur', 'loaderBgOpacity', 'maintenanceMinutes', 'maxWithdrawalsPerMonth', 'myHeroBlur', 'myHeroOpacity', 'openingCountdownAt', 'returnMultiple',
  'level', 'totalTeam', 'commissionLevel', 'spins', 'expiresAt', 'msLeft', 'usdtAmount', 'perLocked', 'perInvite', 'perDay', 'index', 'tzMin', 'withdrawFeePct', 'weekendFeePct', 'seq', 'count', 'total', 'limit', 'page',
  'rollIndex', 'regionCount', 'earnedSpins', 'totalSpins', 'nextDailyAt', 'n', 'status', 'createdAt', 'updatedAt', 'ts', 'time', 'id', 'days', 'day', 'hours', 'minutes', 'seconds', 'lastCheckinAt', 'nextCheckinAt', 'currentStreak', 'streak', 'tier', 'lengths', 'taps', 'myTaps', 'oppTaps', 'startIn', 'left', 'searchLeft', 'searchTotal', 'online', 'feePct', 'maxTps', 'at', 'v']);
function modeFor(route, key) {
  if (CEIL_KEYS.has(key)) return 'ceil';
  if (key === 'usdtRate' || key === 'rate') return 'exact';   // an exchange rate is not a price: the member's own USDT sums use it as it is
  return NICE_ROUTES.some(re => re.test(route)) ? 'nice' : 'exact';
}
// One response, converted. `fx` is fxFor(...). Returns a new object; the original (which may be shared or cached) is never touched.
function convertValue(v, key, route, fx, stringMode) {
  if (typeof v === 'number') return MONEY_KEYS.has(key) ? toLocal(v, fx.rate, modeFor(route, key)) : v;
  if (typeof v === 'string') return convertString(v, fx, stringMode);
  if (Array.isArray(v)) {
    // a bare list of numbers under a money-ish key (the wheel's prizes)
    if (key === 'slices' || key === 'prizes') return v.map(x => (typeof x === 'number' ? toLocal(x, fx.rate, 'nice') : convertValue(x, key, route, fx, stringMode)));
    return v.map(x => convertValue(x, key, route, fx, stringMode));
  }
  if (v && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) {
    const out = {};
    for (const k of Object.keys(v)) out[k] = convertValue(v[k], k, route, fx, stringMode);
    return out;
  }
  return v;
}
// "UGX 30,000" or "UGX 1,234.50" inside a sentence -> the member's currency.
function convertString(s, fx, mode) {
  if (!s || s.indexOf('UGX') < 0) return s;
  return s.replace(/UGX\s?(-?\d[\d,]*(?:\.\d+)?)/g, (m, num) => {
    const ugx = Number(String(num).replace(/,/g, ''));
    if (!Number.isFinite(ugx)) return m;
    const local = toLocal(ugx, fx.rate, mode || 'nice');
    return fx.symbol + ' ' + (local < 0 ? '-' : '') + group(local);
  });
}
function convertBody(body, route, fx) {
  if (!fx || !body || typeof body !== 'object') return body;
  const isTx = /^\/transactions/.test(route);
  const out = convertValue(body, '', route, fx, isTx ? 'exact' : 'nice');
  if (out && typeof out === 'object' && !Array.isArray(out)) {
    out.fx = { country: fx.country, code: fx.code, symbol: fx.symbol, tzMin: fx.tzMin };
    if (out.region && typeof out.region === 'object') out.region = { ...out.region, currency: fx.symbol, utcOffsetMin: fx.tzMin };
  }
  return out;
}

module.exports = { PHONE_RULES, nationalOf, COUNTRIES, countryByKey, countryOfPhone, rateOf, fxFor, toLocal, toUGX, group, niceStep, convertBody, convertString, MONEY_KEYS, NOT_MONEY_KEYS, NICE_ROUTES, CEIL_KEYS };
