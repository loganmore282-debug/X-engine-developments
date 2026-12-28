// Recognises what a broker sells. Input: a broker's own symbol name ("EURUSDm", "GOLD", "USTEC.cash"); output: which instrument it is, with a readable name,
// its kind and the currencies whose news moves it. Currency pairs, metals, energies, share indices and coins are recognised. Single shares are NOT:
// they trade a few hours a day and jump over night, past any stop-loss. Anything unknown gives null and is left out, never guessed.
'use strict';
const { suffixOf, stableCoinClash, ALIASES } = require('./symbol-mapper');

const MONEY = {
  USD: 'US Dollar', EUR: 'Euro', GBP: 'British Pound', JPY: 'Japanese Yen', CHF: 'Swiss Franc', AUD: 'Australian Dollar', CAD: 'Canadian Dollar', NZD: 'New Zealand Dollar',
  SEK: 'Swedish Krona', NOK: 'Norwegian Krone', DKK: 'Danish Krone', PLN: 'Polish Zloty', HUF: 'Hungarian Forint', CZK: 'Czech Koruna', TRY: 'Turkish Lira', ZAR: 'South African Rand', MXN: 'Mexican Peso',
  SGD: 'Singapore Dollar', HKD: 'Hong Kong Dollar', CNH: 'Chinese Yuan', CNY: 'Chinese Yuan', THB: 'Thai Baht', ILS: 'Israeli Shekel', INR: 'Indian Rupee', KRW: 'South Korean Won', IDR: 'Indonesian Rupiah',
  MYR: 'Malaysian Ringgit', PHP: 'Philippine Peso', TWD: 'Taiwan Dollar', VND: 'Vietnamese Dong', BRL: 'Brazilian Real', CLP: 'Chilean Peso', COP: 'Colombian Peso', RUB: 'Russian Ruble', RON: 'Romanian Leu',
  AED: 'UAE Dirham', SAR: 'Saudi Riyal', QAR: 'Qatari Riyal', KWD: 'Kuwaiti Dinar', BHD: 'Bahraini Dinar', OMR: 'Omani Rial', JOD: 'Jordanian Dinar', EGP: 'Egyptian Pound', MAD: 'Moroccan Dirham', TND: 'Tunisian Dinar',
  NGN: 'Nigerian Naira', KES: 'Kenyan Shilling', UGX: 'Ugandan Shilling', TZS: 'Tanzanian Shilling', GHS: 'Ghanaian Cedi', XOF: 'West African Franc', PKR: 'Pakistani Rupee', BDT: 'Bangladeshi Taka', LKR: 'Sri Lankan Rupee', KZT: 'Kazakh Tenge', UZS: 'Uzbek Som',
};
const COINS = {
  BTC: 'Bitcoin', ETH: 'Ethereum', XRP: 'XRP', BNB: 'BNB', SOL: 'Solana', ADA: 'Cardano', DOGE: 'Dogecoin', LTC: 'Litecoin', BCH: 'Bitcoin Cash', DOT: 'Polkadot', LINK: 'Chainlink', AVAX: 'Avalanche', TRX: 'TRON', TON: 'Toncoin',
  XLM: 'Stellar', UNI: 'Uniswap', ATOM: 'Cosmos', ETC: 'Ethereum Classic', FIL: 'Filecoin', AAVE: 'Aave', MATIC: 'Polygon', POL: 'Polygon', NEAR: 'NEAR', ALGO: 'Algorand', XTZ: 'Tezos', XMR: 'Monero', DASH: 'Dash', ZEC: 'Zcash', NEO: 'Neo', EOS: 'EOS',
  BAT: 'Basic Attention Token', ENJ: 'Enjin', SNX: 'Synthetix', COMP: 'Compound', SUSHI: 'SushiSwap', YFI: 'yearn.finance', CAKE: 'PancakeSwap', '1INCH': '1inch', AXS: 'Axie Infinity', SAND: 'The Sandbox', MANA: 'Decentraland', GRT: 'The Graph', KSM: 'Kusama',
  THETA: 'Theta', IOTA: 'IOTA', IOST: 'IOST', QTUM: 'Qtum', OMG: 'OMG Network', ZRX: '0x', HBAR: 'Hedera', VET: 'VeChain', ICP: 'Internet Computer', INJ: 'Injective', LDO: 'Lido', APT: 'Aptos', ARB: 'Arbitrum', OP: 'Optimism', SUI: 'Sui', SHIB: 'Shiba Inu', PEPE: 'Pepe',
};
const METALS = { XAU: 'Gold', XAG: 'Silver', XPT: 'Platinum', XPD: 'Palladium', XAL: 'Aluminium', XCU: 'Copper', XNI: 'Nickel', XPB: 'Lead', XZN: 'Zinc' };
// Instruments that go by many names: the names themselves are in symbol-mapper.js (ALIASES).
const NAMED = {
  US30: ['Dow Jones 30', 'index', ['USD']], NAS100: ['Nasdaq 100', 'index', ['USD']], US500: ['S&P 500', 'index', ['USD']], US2000: ['Russell 2000', 'index', ['USD']], GER40: ['Germany 40', 'index', ['EUR']], UK100: ['FTSE 100', 'index', ['GBP']],
  FR40: ['France 40', 'index', ['EUR']], EU50: ['Euro Stoxx 50', 'index', ['EUR']], ES35: ['Spain 35', 'index', ['EUR']], IT40: ['Italy 40', 'index', ['EUR']], NL25: ['Netherlands 25', 'index', ['EUR']], CH20: ['Switzerland 20', 'index', ['CHF']],
  JP225: ['Japan 225', 'index', ['JPY']], HK50: ['Hong Kong 50', 'index', ['CNY', 'USD']], CN50: ['China A50', 'index', ['CNY']], AUS200: ['Australia 200', 'index', ['AUD']], IN50: ['India 50', 'index', ['USD']], DXY: ['US Dollar Index', 'index', ['USD']],
  USOIL: ['US Oil', 'energy', ['USD']], UKOIL: ['UK Oil', 'energy', ['USD']], XNGUSD: ['Natural Gas', 'energy', ['USD']], XAUUSD: ['Gold', 'metal', ['USD']], XAGUSD: ['Silver', 'metal', ['USD']],
};
const KIND_ORDER = ['forex', 'metal', 'crypto', 'index', 'energy', 'other']; const MAJORS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD'];
const CCY = Object.keys(MONEY).join('|'); const by = (o) => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const RX = [[new RegExp(`^(${CCY})[/_.-]?(${CCY})`), 'forex'], [new RegExp(`^(${by(METALS)})[/_.-]?(${CCY})`), 'metal'], [new RegExp(`^(${by(COINS)})[/_.-]?(${CCY}|BTC|ETH|XAU|XAG)`), 'crypto']];
const uniq = (a) => [...new Set(a)];

const memo = new Map();
function identify(symbol) {
  const key = String(symbol || '').trim().toUpperCase(); if (memo.has(key)) return memo.get(key);
  if (memo.size > 20000) memo.clear();
  const r = find(key); memo.set(key, r); return r;
}
function find(n) {
  if (!n) return null;
  for (const [name, [label, kind, currencies]] of Object.entries(NAMED)) if ([name, ...(ALIASES[name] || [])].some((a) => suffixOf(n, a) !== null)) return { name, label, kind, currencies };
  for (const [rx, kind] of RX) {
    const m = rx.exec(n); if (!m || m[1] === m[2]) continue;
    const [, a, b] = m; const base = a + b; const suf = suffixOf(n, base); if (suf === null || (kind === 'crypto' && stableCoinClash(base, suf))) continue;
    if (kind === 'forex') return { name: base, label: `${MONEY[a]} / ${MONEY[b]}`, kind, currencies: [a, b] };
    const paid = MONEY[b] || COINS[b] || METALS[b];
    return { name: base, label: `${(kind === 'metal' ? METALS : COINS)[a]} / ${paid}`, kind, currencies: uniq([MONEY[b] ? b : 'USD', 'USD']) };
  }
  return null;
}

// The order people expect: what is best known first.
// the most traded currency pairs, in the order people expect them
const FIRST = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD', 'EURJPY', 'GBPJPY', 'EURGBP'];
function rank(name) {
  const top = FIRST.indexOf(name); if (top >= 0) return [KIND_ORDER.indexOf('forex'), top - FIRST.length, name];
  const i = identify(name); if (!i) return [KIND_ORDER.length, 9, name];
  const [a, b] = [name.slice(0, 3), name.slice(3)]; let r = 5;
  if (i.kind === 'forex') r = MAJORS.includes(a) && MAJORS.includes(b) ? (a === 'USD' || b === 'USD' ? 0 : 1) : MAJORS.includes(a) || MAJORS.includes(b) ? 2 : 3;
  else if (i.kind === 'crypto') { const c = Object.keys(COINS).find((x) => name.startsWith(x)); r = (name.endsWith('USD') ? 0 : 100) + Object.keys(COINS).indexOf(c); }
  else if (i.kind === 'metal') r = name.endsWith('USD') ? 0 : 1; else r = Object.keys(NAMED).indexOf(name);
  return [KIND_ORDER.indexOf(i.kind), r, name];
}
const byRank = (a, b) => { const x = rank(a); const y = rank(b); return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : 1); };
const isCrypto = (name) => { const i = identify(name); return !!i && i.kind === 'crypto'; };

/**
 * The engine settings for a set of pairs. Coins trade around the clock. Trades that are really the same bet count as one:
 * every currency, all coins, all share indices, all metals and both oils each form a group, and the engine allows one trade per group and direction.
 */
function engineConfigFor(base, names) {
  const cfg = { ...(base || {}) }; const list = names.map((n) => [n, identify(n)]).filter(([, i]) => i);
  const over = { BTCUSD: { sessions: { always: true } } }; for (const [n, i] of list) if (i.kind === 'crypto') over[n] = { sessions: { always: true } };
  cfg.symbolOverrides = { ...over, ...(cfg.symbolOverrides || {}) };
  if (!cfg.correlationGroups) {
    const g = {}; const put = (k, n, s) => { (g[k] = g[k] || {})[n] = s; };
    for (const [n, i] of list) if (i.kind === 'forex') { put(i.currencies[0], n, 1); put(i.currencies[1], n, -1); } else put({ index: 'share indices', crypto: 'coins', metal: 'metals', energy: 'oil and gas' }[i.kind], n, 1);
    cfg.correlationGroups = Object.entries(g).map(([name, symbols]) => ({ name, symbols }));
  }
  return cfg;
}
module.exports = { identify, isCrypto, byRank, engineConfigFor, MONEY, COINS, METALS, KIND_ORDER };
