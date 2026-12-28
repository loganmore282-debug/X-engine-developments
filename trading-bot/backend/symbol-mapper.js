// Finds the BROKER's name for each instrument we trade (owner: orders must never fail because the broker calls gold "XAUUSDm" or "GOLD").
//
// Input: the broker's own symbol list (what the MT5 connector returns for the user's account) and our canonical names (the admin's list).
// Output per symbol: { status: 'mapped' | 'ambiguous' | 'missing', broker, candidates[], reason }.
//
// How it decides (safest first; it prefers refusing to guess over trading the wrong instrument):
//  1. Exact name (any case).
//  2. Known aliases (gold = XAUUSD/GOLD, Dow = US30/DJ30/WS30/USA30..., Nasdaq = NAS100/USTEC/US100/NDX100...).
//  3. The canonical name or alias followed ONLY by a recognised broker suffix: m, c, z, i, x, pro, raw, ecn, cash, micro, std, plus a
//     separator tail such as .r  .a  .pro  .cash  _sb  #  +  -  Anything else is a DIFFERENT instrument and is refused: BTCUSDT (Tether)
//     is not BTCUSD, XAUUSDF is a futures contract, EURUSD5 is not EURUSD.
//  4. Symbols the broker has switched off for trading are ignored.
//  5. If several symbols qualify (for example EURUSD and EURUSDm: standard vs micro contract) they are NOT guessed: if their contract sizes
//     differ the result is 'ambiguous' and the account needs one choice (stored per account) before the bot trades that symbol.
//     Exception: all candidates have the same contract size => the plain/most common name wins, deterministically.
'use strict';

const ALIASES = {
  XAUUSD: ['XAUUSD', 'GOLD', 'XAU/USD', 'GOLDUSD'], XAGUSD: ['XAGUSD', 'SILVER', 'XAG/USD'],
  US30: ['US30', 'DJ30', 'DJI30', 'DJI', 'WS30', 'USA30', 'DOW30', 'US30CASH', 'USTEC30'],
  NAS100: ['NAS100', 'USTEC', 'US100', 'NDX100', 'NDX', 'USTECH100', 'NASDAQ100', 'NQ100', 'USA100'],
  US500: ['US500', 'SPX500', 'SP500', 'USA500', 'SPX'], GER40: ['GER40', 'DE40', 'DAX40', 'DE30', 'GER30', 'DAX'], UK100: ['UK100', 'FTSE100', 'UKX100'],
  BTCUSD: ['BTCUSD', 'BTC/USD', 'BITCOIN', 'BTCUSD.'], ETHUSD: ['ETHUSD', 'ETH/USD', 'ETHEREUM'],
  USOIL: ['USOIL', 'WTI', 'XTIUSD', 'CL-OIL'], UKOIL: ['UKOIL', 'BRENT', 'XBRUSD'], XNGUSD: ['XNGUSD', 'NATGAS', 'NGAS', 'NATURALGAS'],
  US2000: ['US2000', 'RUSSELL2000', 'RTY', 'USA2000'], JP225: ['JP225', 'JPN225', 'NIKKEI225', 'NI225', 'NIKKEI'], HK50: ['HK50', 'HSI', 'HKG50', 'HKG33'], CN50: ['CN50', 'CHINA50', 'CHINAA50'], AUS200: ['AUS200', 'AU200', 'ASX200'],
  FR40: ['FR40', 'FRA40', 'CAC40'], EU50: ['EU50', 'STOXX50', 'EUSTX50', 'EURO50', 'ESTX50'], ES35: ['ES35', 'ESP35', 'SPA35', 'IBEX35'], IT40: ['IT40', 'ITA40'], NL25: ['NL25', 'NETH25', 'AEX25'], CH20: ['CH20', 'SWI20', 'SMI20'], IN50: ['IN50', 'NIFTY50'], DXY: ['DXY', 'USDX', 'USDINDEX'],
};
// Suffixes brokers append (compared in upper case, after stripping separators from the tail).
const SUFFIXES = new Set(['M', 'C', 'Z', 'I', 'X', 'R', 'A', 'B', 'S', 'E', 'PRO', 'RAW', 'ECN', 'CASH', 'MICRO', 'STD', 'STP', 'SB', 'MINI', 'PLUS', 'NDD', 'ZERO', 'RAWSPREAD', 'CFD', 'SPOT', 'LOW', 'ULTRA']);
const clean = (s) => String(s || '').toUpperCase().replace(/[\s]/g, '');
const stripSep = (s) => s.replace(/[\/\-_.]/g, '');

// Does `name` equal `base` + a recognised suffix? Returns the suffix ('' for an exact match) or null.
function suffixOf(name, base) {
  const n = clean(name); const b = clean(base);
  if (n === b) return '';
  const nn = stripSep(n); const bb = stripSep(b);
  if (nn === bb) return '';
  if (!nn.startsWith(bb)) return null;
  // The tail is whatever follows the base name in the ORIGINAL text, with leading separators removed (EURUSD.pro -> PRO, XAUUSD#, XAUUSD+).
  let tail = n.startsWith(b) ? n.slice(b.length) : nn.slice(bb.length);
  tail = tail.replace(/^[._\-\/]+/, '');
  if (!tail) return '';
  if (/^[#+!$^~]+$/.test(tail)) return tail;             // pure marker characters
  const parts = tail.split(/[._\-\/]+/).filter(Boolean); // "PRO.CASH", "R_SB"
  if (parts.length && parts.every((p) => SUFFIXES.has(p.replace(/[#+!$^~]+$/, '')))) return tail;
  return null;                                           // BTCUSDT, XAUUSDF, EURUSD5: a different instrument
}

// A trailing C means "cent account" at some brokers (EURUSDc), but after a crypto pair it is the USDC coin: BTCUSDC is a different instrument.
const stableCoinClash = (alias, suffix) => /^(?!X(AU|AG|PT|PD))(BTC|ETH|LTC|XRP|SOL|BNB|ADA|DOGE|BCH|DOT|LINK|AVAX|TRX|TON|XLM|UNI|ATOM|ETC|FIL|AAVE|MATIC|POL|NEAR|ALGO|SUI|SHIB|PEPE|APT|ARB)/.test(alias) && /^C$/i.test(String(suffix).replace(/^[._\-]+/, ''));
const tradable = (s) => !(s && (s.tradeMode === 'SYMBOL_TRADE_MODE_DISABLED' || s.tradeMode === 'SYMBOL_TRADE_MODE_CLOSEONLY' || s.tradable === false || s.disabled === true));

function mapOne(canonical, brokerSymbols, chosen) {
  const base = clean(canonical);
  const aliases = [...new Set([base, ...(ALIASES[base] || [])].map(clean))];
  const found = []; const seen = new Set();
  for (const s of brokerSymbols) {
    const name = typeof s === 'string' ? s : s && s.symbol;
    if (!name || seen.has(name)) continue;
    if (!tradable(s)) continue;
    for (const a of aliases) { const suf = suffixOf(name, a); if (suf !== null && !stableCoinClash(a, suf)) { found.push({ name, suffix: suf, alias: a, contractSize: (s && s.contractSize) || null, exact: clean(name) === base }); seen.add(name); break; } }
  }
  if (chosen) { const hit = found.find((f) => f.name === chosen); if (hit) return { status: 'mapped', broker: hit.name, candidates: found.map((f) => f.name), reason: 'Chosen for this account' }; }
  if (!found.length) return { status: 'missing', broker: null, candidates: [], reason: `${canonical} was not found at this broker` };
  // Best first: exact canonical > exact alias > fewer suffix characters.
  const rank = (f) => (f.exact ? 0 : f.suffix === '' ? 1 : 2) * 100 + f.suffix.length;
  found.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  if (found.length === 1) return { status: 'mapped', broker: found[0].name, candidates: [found[0].name], reason: found[0].suffix ? `${found[0].name} is ${canonical} with the broker's "${found[0].suffix}" ending` : 'Same name at the broker' };
  const sizes = new Set(found.map((f) => f.contractSize).filter((x) => x != null));
  const allKnown = found.every((f) => f.contractSize != null);
  if (allKnown && sizes.size === 1) return { status: 'mapped', broker: found[0].name, candidates: found.map((f) => f.name), reason: 'Several names with the same contract size: used the plainest' };
  // Standard + micro/cent variants have different contract sizes: never guess which one the user meant.
  return { status: 'ambiguous', broker: null, candidates: found.map((f) => f.name), reason: `Several symbols look like ${canonical} (${found.map((f) => f.name).join(', ')}). Choose which one to trade.` };
}

// symbols: our canonical names; brokerSymbols: [{symbol, contractSize?, tradeMode?}] or strings; choices: { XAUUSD: 'XAUUSDm' } saved for this account.
function mapSymbols(canonicalNames, brokerSymbols, choices = {}) {
  const out = {};
  for (const c of canonicalNames) out[c] = mapOne(c, brokerSymbols || [], choices && choices[c]);
  return out;
}
// The name to put on an order. Throws a classified error instead of letting an order go out with a wrong name.
function brokerNameFor(mapping, canonical) {
  const m = mapping && mapping[canonical];
  if (!m || m.status !== 'mapped' || !m.broker) throw Object.assign(new Error(`No broker symbol for ${canonical}${m ? ': ' + m.reason : ''}`), { code: 'symbol_not_found' });
  return m.broker;
}
module.exports = { mapSymbols, mapOne, brokerNameFor, suffixOf, stableCoinClash, ALIASES, SUFFIXES };
