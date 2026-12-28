// The pairs that are ON for a new bot. The owner edits this list in the admin panel. A pair switched off there is closed to everyone. Every other pair a
// user's broker offers (instruments.js recognises them) is there too, but off until the user switches it on. Brokers add endings (EURUSDm, XAUUSD.r...), so a
// name is mapped to the broker's own symbol when an account connects.
'use strict';

const DEFAULT_SYMBOLS = [
  { name: 'XAUUSD', label: 'Gold', kind: 'metal', enabled: true },
  { name: 'EURUSD', label: 'Euro / US Dollar', kind: 'forex', enabled: true },
  { name: 'GBPUSD', label: 'British Pound / US Dollar', kind: 'forex', enabled: true },
  { name: 'USDJPY', label: 'US Dollar / Japanese Yen', kind: 'forex', enabled: true },
  { name: 'GBPJPY', label: 'British Pound / Japanese Yen', kind: 'forex', enabled: true },
  { name: 'AUDUSD', label: 'Australian Dollar / US Dollar', kind: 'forex', enabled: true },
  { name: 'USDCAD', label: 'US Dollar / Canadian Dollar', kind: 'forex', enabled: true },
  { name: 'EURJPY', label: 'Euro / Japanese Yen', kind: 'forex', enabled: true },
  { name: 'US30', label: 'Dow Jones 30', kind: 'index', enabled: true },
  { name: 'NAS100', label: 'Nasdaq 100', kind: 'index', enabled: true },
  { name: 'BTCUSD', label: 'Bitcoin / US Dollar', kind: 'crypto', enabled: true },
  { name: 'ETHUSD', label: 'Ethereum / US Dollar', kind: 'crypto', enabled: true },
];
const KINDS = ['forex', 'metal', 'index', 'crypto', 'energy', 'other'];
const FIRST_EIGHT = 'XAUUSD,EURUSD,GBPUSD,USDJPY,GBPJPY,US30,NAS100,BTCUSD';   // the list until 2026-12-28
const MAX_ON = 30;   // pairs one bot may watch at once: each one costs memory and time in the user's MT5

function symbolList(settings) {
  const l = settings.symbols; if (!Array.isArray(l) || !l.length) return DEFAULT_SYMBOLS;
  // The old eight, untouched and saved along with other settings, were never a choice: they grow to the new list. A list saved since then (symbolsSet) stays.
  return !settings.symbolsSet && l.every((x) => x.enabled !== false) && l.map((x) => x.name).join() === FIRST_EIGHT ? DEFAULT_SYMBOLS : l;
}
const enabledSymbols = (settings) => symbolList(settings).filter((s) => s.enabled !== false);

// Returns { ok, symbols } with a clean list, or { ok:false, message }.
function cleanSymbols(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 60) return { ok: false, message: 'Keep between 1 and 60 symbols' };
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    const name = String((raw && raw.name) || '').trim().toUpperCase();
    if (!/^[A-Z0-9._-]{2,14}$/.test(name)) return { ok: false, message: `"${String((raw && raw.name) || '').slice(0, 20)}" is not a valid symbol name (letters and numbers, like EURUSD)` };
    if (seen.has(name)) return { ok: false, message: `${name} is in the list twice` };
    seen.add(name);
    const kind = KINDS.includes(raw.kind) ? raw.kind : 'other';
    out.push({ name, label: String(raw.label || '').trim().slice(0, 40), kind, enabled: raw.enabled !== false });
  }
  if (!out.some((s) => s.enabled)) return { ok: false, message: 'Keep at least one symbol switched on' };
  return { ok: true, symbols: out };
}
module.exports = { MAX_ON, DEFAULT_SYMBOLS, KINDS, symbolList, enabledSymbols, cleanSymbols };
