import type { tr } from './i18n';
// Number and time formatting shared by the trading screens. A missing number is always "—", never 0.
export const n2 = (n: number | null | undefined, d = 2) => (n == null || !Number.isFinite(n) ? '—' : n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
export const signed = (n: number | null | undefined, d = 2) => (n == null || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${n2(Math.abs(n), d)}`);
export const pct = (v: number | null | undefined, d = 0) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`);
export const tone = (n: number | null | undefined) => (n == null || !Number.isFinite(n) || n === 0 ? '' : n > 0 ? 'pos' : 'neg');
export const price = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : String(Number(n.toFixed(5))));
// A price with the digits a broker shows: 3 for yen pairs, 2 for gold, indices and bitcoin, 5 for the other currency pairs.
export const priceOf = (symbol: string, n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = symbol.toUpperCase(); const d = /^[A-Z]{3}JPY/.test(s) ? 3 : /^(XAU|XAG|BTC|ETH|US|NAS|DE|UK|JP|GER|SPX)/.test(s) && !/^USD/.test(s) ? 2 : n >= 200 ? 2 : 5;
  return n.toFixed(d);
};
export const dt = (iso: string | number | null | undefined) => (iso == null ? '' : new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
export const ago = (iso: string | number | null | undefined) => {
  if (iso == null) return ''; const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
// A stop that was moved into profit and then hit is not a loss, so it gets its own words.
const EXITS: Record<string, string> = { scalp_win: 'Profit taken', scalp_cut: 'Loss cut', scalp_time: 'Time was up', scalp_turn: 'Trend turned', scalp_stop: 'Bot stopped', cut_early: 'Cut early', own_stop: 'Your loss limit', own_profit: 'Your profit limit', kept_profit: 'Profit protected', day_end: 'Closed for the night', no_life: 'No life left', target_unlikely: 'Profit taken', weekend: 'Weekend close', time_stop: 'Went nowhere', max_time: 'Time was up', gave_back: 'Profit taken', turned: 'Profit taken', together: 'Profit taken' };
export const reasonOf = (r: string | null | undefined, profit?: number | null, code?: string | null) => (r === 'engine' && code === 'kept_profit' && (profit || 0) < 0 ? 'Closed with the rest' : r === 'engine' && code && EXITS[code] ? EXITS[code] : r === 'stop_loss' ? ((profit || 0) > 0 ? 'Profit locked' : 'Stop-loss') : r === 'take_profit' ? 'Take-profit' : r === 'engine' ? 'Bot exit' : r === 'manual' ? 'Closed by hand' : '');
export function agoT(t: typeof tr, iso: string | null | undefined): string {
  if (!iso) return ''; const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? t('just now') : s < 3600 ? t('{n} min ago', { n: Math.floor(s / 60) }) : s < 86400 ? t('{n} h ago', { n: Math.floor(s / 3600) }) : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

