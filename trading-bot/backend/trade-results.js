// What a closed trade earned, worked out from the broker's DEAL HISTORY (connector.getDeals). Pure functions, no database, no network.
//
// A position that vanished from the positions list has one opening deal (entryType DEAL_ENTRY_IN) and one or more closing deals
// (DEAL_ENTRY_OUT / OUT_BY / INOUT), all sharing its positionId. Net result = sum of (profit + swap + commission) of ALL its deals
// (many brokers charge the commission on the opening deal). Nothing is guessed:
//   * no closing deal yet                            -> null (the caller retries for a while)
//   * closing volume smaller than the opened volume   -> null (a partial close is visible but the rest is not synced yet)
//   * a closing deal without a numeric profit         -> null
// NOT VERIFIED against the real MetaApi: field names come from its documentation (see metaapi-connector.js getDeals).
'use strict';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const OUT = new Set(['DEAL_ENTRY_OUT', 'DEAL_ENTRY_OUT_BY', 'DEAL_ENTRY_INOUT']);
const RETRY_WINDOW_MS = 30 * 60 * 1000;   // how long a closed trade without a result is looked up again
const REASONS = ['stop_loss', 'take_profit', 'engine', 'manual', 'unknown'];
const round2 = (v) => Math.round(v * 100) / 100;

// Why was this position closed? From the deal's own `reason` (MT5 DEAL_REASON_*) first, then from the comment MT5 brokers add ("[sl 1.0850]", "[tp 1.0950]").
// Returns 'stop_loss' | 'take_profit' | 'manual' | null. 'engine' is decided by the runner itself (it knows when it closed a trade), never guessed from a deal.
function reasonOf(deal) {
  if (!deal) return null;
  const r = String(deal.reason || '').toUpperCase();
  if (/(^|_)SL$/.test(r)) return 'stop_loss';
  if (/(^|_)TP$/.test(r)) return 'take_profit';
  if (/(^|_)(CLIENT|MOBILE|WEB)$/.test(r)) return 'manual';
  const c = String(deal.comment || '').trim();
  if (/^\[?\s*sl\b/i.test(c)) return 'stop_loss';
  if (/^\[?\s*tp\b/i.test(c)) return 'take_profit';
  return null;
}

/**
 * summarize(deals, trade) -> { profit, closePrice, closedAt, closeReason } or null when the result cannot be known yet.
 * `trade` needs positionId (and lots, used as the expected volume when the opening deal is not in the list).
 */
function summarize(deals, trade) {
  if (!trade || !trade.positionId || !Array.isArray(deals)) return null;
  const mine = deals.filter((d) => d && d.positionId != null && String(d.positionId) === String(trade.positionId));
  const outs = mine.filter((d) => OUT.has(String(d.entryType || '')));
  if (!outs.length) return null;
  if (outs.some((d) => !isNum(d.profit))) return null;
  const ins = mine.filter((d) => String(d.entryType || '') === 'DEAL_ENTRY_IN');
  const opened = ins.length && ins.every((d) => isNum(d.volume)) ? ins.reduce((n, d) => n + d.volume, 0) : (isNum(trade.lots) ? trade.lots : null);
  if (outs.every((d) => isNum(d.volume)) && isNum(opened) && opened > 0) {
    const closed = outs.reduce((n, d) => n + d.volume, 0);
    if (closed < opened - Math.max(1e-9, opened * 1e-6)) return null;
  }
  const net = mine.reduce((n, d) => n + (isNum(d.profit) ? d.profit : 0) + (isNum(d.swap) ? d.swap : 0) + (isNum(d.commission) ? d.commission : 0), 0);
  const timed = outs.filter((d) => isNum(d.time)).sort((a, b) => a.time - b.time);
  const last = timed.length ? timed[timed.length - 1] : outs[outs.length - 1];
  const priced = outs.filter((d) => isNum(d.price) && isNum(d.volume) && d.volume > 0);
  const closePrice = priced.length === outs.length && priced.length ? priced.reduce((n, d) => n + d.price * d.volume, 0) / priced.reduce((n, d) => n + d.volume, 0) : (isNum(last.price) ? last.price : null);
  return { profit: round2(net), closePrice: closePrice == null ? null : Number(closePrice.toFixed(8)), closedAt: isNum(last.time) ? last.time : null, closeReason: reasonOf(last) || outs.map(reasonOf).find(Boolean) || null };
}

module.exports = { summarize, reasonOf, RETRY_WINDOW_MS, REASONS, round2 };
