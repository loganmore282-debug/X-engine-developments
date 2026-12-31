// What the broker charges per lot, opening and closing together. MT5 does not tell this in advance, so it is read from trades already made.
// Matters most for small targets: a commission can be larger than the spread.
'use strict';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** deals (connector.getDeals) -> { BROKERSYMBOL: commission per lot, a positive number }. Pairs that were not traded are absent. */
function commissionBySymbol(deals) {
  const byPos = new Map(); for (const d of deals || []) if (d && d.positionId != null && d.symbol && isNum(d.volume) && d.volume > 0) { const k = String(d.positionId); if (!byPos.has(k)) byPos.set(k, []); byPos.get(k).push(d); }
  const sums = {};
  for (const list of byPos.values()) {
    const ins = list.filter((d) => d.entryType === 'DEAL_ENTRY_IN'); if (!ins.length) continue; const lots = ins.reduce((n, d) => n + d.volume, 0); const outs = list.filter((d) => d.entryType !== 'DEAL_ENTRY_IN');
    const cost = (l) => -l.reduce((n, d) => n + (isNum(d.commission) ? d.commission : 0), 0); const closed = outs.reduce((n, d) => n + d.volume, 0) >= lots - 1e-6;
    // Still open: until a trade has closed we assume that closing costs as much as opening did.
    const per = Math.max(0, closed ? cost(list) : 2 * cost(ins)) / lots; const s = sums[ins[0].symbol] || (sums[ins[0].symbol] = { open: [], closed: [] }); s[closed ? 'closed' : 'open'].push(per);
  }
  const mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
  return Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, mean(v.closed.length ? v.closed : v.open)]));
}
/** For a pair without trades of its own: what the other ordinary currency pairs (contracts of 100,000) cost, the dearest of them. Anything else: unknown. */
const commissionFor = (known, symbol, contractSize, contracts = {}) => {
  if (!known) return null; if (isNum(known[symbol])) return known[symbol]; if (contractSize !== 100000) return null;
  const like = Object.keys(known).filter((k) => contracts[k] === 100000).map((k) => known[k]); return like.length ? Math.max(...like) : null;
};
module.exports = { commissionBySymbol, commissionFor };
