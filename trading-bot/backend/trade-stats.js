// Numbers for the dashboard, worked out from the bot's own trade records (botTrades) and the equity snapshots. Pure functions.
// Rule: never invent a number. Anything that cannot be known from the data is null (no trades -> no win rate, no losses -> no profit factor).
// Only trades whose result is KNOWN (status 'closed' and a numeric profit) count in the money figures.
'use strict';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (v) => (isNum(v) ? Math.round(v * 100) / 100 : null);
const DAY = 86400000;
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
// Monday (UTC) of the week a time falls in, as YYYY-MM-DD.
const weekKey = (ms) => { const d = new Date(Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate())); const back = (d.getUTCDay() + 6) % 7; return dayKey(d.getTime() - back * DAY); };
const startOfUtcDay = (ms) => Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate());

// Thousands of old scalps are kept as one row per day, pair, side and won or lost (rapid.js): `folded` = how many trades it stands for.
const nOf = (t) => (t.folded > 0 ? t.folded : 1); const count = (list) => list.reduce((n, t) => n + nOf(t), 0);
const known = (t) => t && t.status === 'closed' && isNum(t.profit);
const closedMs = (t) => (isNum(t.closedAt) ? t.closedAt : t.closedAt ? new Date(t.closedAt).getTime() : null);

// Largest fall from a peak, in percent, over snapshots [{t, equity}] in time order. null when fewer than 2 usable points.
function maxDrawdownPct(snaps) {
  const pts = (snaps || []).filter((s) => s && isNum(s.equity)); if (pts.length < 2) return null;
  let peak = -Infinity; let worst = 0;
  for (const p of pts) { if (p.equity > peak) peak = p.equity; if (peak > 0) worst = Math.max(worst, (peak - p.equity) / peak * 100); }
  return r2(worst);
}

function byPair(trades) {
  const m = new Map();
  for (const t of trades.filter(known)) { const r = m.get(t.symbol) || { symbol: t.symbol, trades: 0, wins: 0, profit: 0 }; r.trades += nOf(t); if (t.profit > 0) r.wins += nOf(t); r.profit += t.profit; m.set(t.symbol, r); }
  return [...m.values()].map((r) => ({ symbol: r.symbol, trades: r.trades, wins: r.wins, profit: r2(r.profit), winRate: r.trades ? Math.round(r.wins / r.trades * 10000) / 10000 : null })).sort((a, b) => b.profit - a.profit || a.symbol.localeCompare(b.symbol));
}

/** The same per strategy, best first. Trades from before strategies were recorded are left out. */
function byStrategy(trades) { return byPair(trades.filter((t) => t.strategy).map((t) => ({ ...t, symbol: t.strategy }))).map(({ symbol, ...r }) => ({ strategy: symbol, ...r })); }

/**
 * totals(trades, { snapshots, open }) -> the `totals` / `summary` object of the API.
 *   closed   = trades with status 'closed' (also those whose result is still being looked up)
 *   wins / losses = closed trades with profit > 0 / < 0 (a profit of exactly 0 is neither); winRate = wins / closed trades with a known profit
 *   avgWin (positive) / avgLoss (NEGATIVE number) / profitFactor = gross wins / |gross losses| / riskReward = avgWin / |avgLoss|; null when undefined
 *   bestPair / worstPair = {symbol, profit}; worstPair is null when only one pair has traded
 */
function totals(trades, { snapshots = [], open = 0 } = {}) {
  const closedAll = trades.filter((t) => t && t.status === 'closed'); const k = closedAll.filter(known);
  const wins = k.filter((t) => t.profit > 0); const losses = k.filter((t) => t.profit < 0);
  const grossWin = wins.reduce((n, t) => n + t.profit, 0); const grossLoss = losses.reduce((n, t) => n + t.profit, 0);
  const avgWin = wins.length ? grossWin / count(wins) : null; const avgLoss = losses.length ? grossLoss / count(losses) : null;
  const pairs = byPair(trades);
  return {
    closedProfit: r2(k.reduce((n, t) => n + t.profit, 0)), open, closed: count(closedAll), wins: count(wins), losses: count(losses),
    winRate: k.length ? Math.round(count(wins) / count(k) * 10000) / 10000 : null,
    avgWin: r2(avgWin), avgLoss: r2(avgLoss),
    profitFactor: losses.length && wins.length ? r2(grossWin / Math.abs(grossLoss)) : null,
    riskReward: avgWin != null && avgLoss != null ? r2(avgWin / Math.abs(avgLoss)) : null,
    maxDrawdownPct: maxDrawdownPct(snapshots),
    bestPair: pairs.length ? { symbol: pairs[0].symbol, profit: pairs[0].profit } : null,
    worstPair: pairs.length > 1 ? { symbol: pairs[pairs.length - 1].symbol, profit: pairs[pairs.length - 1].profit } : null,
  };
}

// Sum of net results of trades closed since `sinceMs` (known results only).
const closedSince = (trades, sinceMs) => r2(trades.filter((t) => known(t) && closedMs(t) >= sinceMs).reduce((n, t) => n + t.profit, 0));

function bucket(trades, keyFn, field) {
  const m = new Map();
  for (const t of trades.filter(known)) { const ms = closedMs(t); if (!isNum(ms)) continue; const key = keyFn(ms); const r = m.get(key) || { [field]: key, profit: 0, trades: 0 }; r.profit += t.profit; r.trades += nOf(t); m.set(key, r); }
  return [...m.values()].map((r) => ({ ...r, profit: r2(r.profit) })).sort((a, b) => (a[field] < b[field] ? -1 : 1));
}
const daily = (trades) => bucket(trades, dayKey, 'date');
const weekly = (trades) => bucket(trades, weekKey, 'week');
const monthly = (trades) => bucket(trades, monthKey, 'month');
const cumulative = (dailyRows) => { let run = 0; return dailyRows.map((d) => { run += d.profit; return { date: d.date, value: r2(run) }; }); };

// At most `max` points, evenly spread, always keeping the first and the last.
function downsample(list, max = 200) {
  if (list.length <= max) return list;
  const out = []; const step = (list.length - 1) / (max - 1);
  for (let i = 0; i < max; i += 1) out.push(list[Math.round(i * step)]);
  return out;
}

module.exports = { totals, daily, weekly, monthly, cumulative, byPair, byStrategy, maxDrawdownPct, downsample, closedSince, startOfUtcDay, dayKey, weekKey, monthKey, known, closedMs, r2, isNum };
