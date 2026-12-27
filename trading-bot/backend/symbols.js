// The instruments the bot may trade. The owner edits this list in the admin panel (Symbols); users only ever see the
// ENABLED ones. `name` is the instrument as the broker calls it; brokers add suffixes (EURUSDm, XAUUSD.r...), so the
// bot later maps a name to the broker's own symbol when it connects.
'use strict';

const DEFAULT_SYMBOLS = [
  { name: 'XAUUSD', label: 'Gold', kind: 'metal', enabled: true },
  { name: 'EURUSD', label: 'Euro / US Dollar', kind: 'forex', enabled: true },
  { name: 'GBPUSD', label: 'British Pound / US Dollar', kind: 'forex', enabled: true },
  { name: 'USDJPY', label: 'US Dollar / Japanese Yen', kind: 'forex', enabled: true },
  { name: 'GBPJPY', label: 'British Pound / Japanese Yen', kind: 'forex', enabled: true },
  { name: 'US30', label: 'Dow Jones 30', kind: 'index', enabled: true },
  { name: 'NAS100', label: 'Nasdaq 100', kind: 'index', enabled: true },
  { name: 'BTCUSD', label: 'Bitcoin / US Dollar', kind: 'crypto', enabled: true },
];
const KINDS = ['forex', 'metal', 'index', 'crypto', 'other'];

function symbolList(settings) { return Array.isArray(settings.symbols) && settings.symbols.length ? settings.symbols : DEFAULT_SYMBOLS; }
const enabledSymbols = (settings) => symbolList(settings).filter((s) => s.enabled !== false);

// Returns { ok, symbols } with a clean list, or { ok:false, message }.
function cleanSymbols(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 40) return { ok: false, message: 'Keep between 1 and 40 symbols' };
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
module.exports = { DEFAULT_SYMBOLS, KINDS, symbolList, enabledSymbols, cleanSymbols };
