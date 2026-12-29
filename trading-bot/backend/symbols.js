// The pairs people can trade: the major currency pairs, gold and the two large US indices (the owner's choice, 2026-12-29). The owner edits this list in the
// admin panel; a pair that is not on it, or is switched off there, does not exist for anybody. Brokers add endings (EURUSDm, XAUUSD.r...), so a
// name is mapped to the broker's own symbol when an account connects.
'use strict';

const DEFAULT_SYMBOLS = [
  { name: 'XAUUSD', label: 'Gold', kind: 'metal', enabled: true },
  { name: 'EURUSD', label: 'Euro / US Dollar', kind: 'forex', enabled: true },
  { name: 'GBPUSD', label: 'British Pound / US Dollar', kind: 'forex', enabled: true },
  { name: 'USDJPY', label: 'US Dollar / Japanese Yen', kind: 'forex', enabled: true },
  { name: 'USDCHF', label: 'US Dollar / Swiss Franc', kind: 'forex', enabled: true },
  { name: 'AUDUSD', label: 'Australian Dollar / US Dollar', kind: 'forex', enabled: true },
  { name: 'USDCAD', label: 'US Dollar / Canadian Dollar', kind: 'forex', enabled: true },
  { name: 'NZDUSD', label: 'New Zealand Dollar / US Dollar', kind: 'forex', enabled: true },
  { name: 'US30', label: 'Dow Jones 30', kind: 'index', enabled: true },
  { name: 'NAS100', label: 'Nasdaq 100', kind: 'index', enabled: true },
];
const KINDS = ['forex', 'metal', 'index', 'crypto', 'energy', 'other'];
const LIST = 2;      // settings.symbolsSet: a list saved before the change to major pairs does not count any more
const MAX_ON = 30;   // pairs one bot may watch at once: each one costs memory and time in the user's MT5

function symbolList(settings) {
  const l = settings.symbols; return settings.symbolsSet === LIST && Array.isArray(l) && l.length ? l : DEFAULT_SYMBOLS;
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
module.exports = { LIST, MAX_ON, DEFAULT_SYMBOLS, KINDS, symbolList, enabledSymbols, cleanSymbols };
