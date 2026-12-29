// Learning from the account's own latest results: which strategy keeps losing on which pair. Such a strategy is left out on that pair for a while, and the
// engine uses its other strategies there. Works from the first days on and on every account; the nightly study (learner.js) is slower and looks much further back.
// It only ever leaves a strategy out. A few losses are bad luck, not proof, so it needs enough trades and a clear average loss (t of -2).
'use strict';
const HOUR = 3600000; const DAYS = 3 * 24 * HOUR; const FRESH = 60000;
const RULE = { fast: { trades: 40, restMs: HOUR }, slow: { trades: 15, restMs: 6 * HOUR }, last: 60, t: -2 };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tOf = (l) => { const n = l.length; const m = l.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)); return sd > 0 ? m / (sd / Math.sqrt(n)) : m < 0 ? -Infinity : 0; };

/** rows: closed trades. Returns Map 'mode|pair' -> { strategy: rests until (ms) }. */
function judge(rows, now) {
  const groups = new Map(); const out = new Map();
  for (const x of rows) { const s = x.rapid ? x.by : x.strategy; if (!s || x.folded || !isNum(x.profit) || !isNum(x.closedAt)) continue; const k = `${x.mode}|${x.symbol}`; const id = `${k}|${s}|${x.rapid ? 1 : 0}`; if (!groups.has(id)) groups.set(id, { k, s, rapid: !!x.rapid, l: [] }); groups.get(id).l.push(x); }
  for (const g of groups.values()) {
    const rule = g.rapid ? RULE.fast : RULE.slow; let l = g.l.sort((a, b) => a.closedAt - b.closedAt);
    if (g.rapid) { let i = l.length - 1; while (i > 0 && l[i].closedAt - l[i - 1].closedAt < rule.restMs) i -= 1; l = l.slice(i); }   // after a rest it starts with a clean sheet
    l = l.slice(-RULE.last); if (l.length < rule.trades) continue; const until = l[l.length - 1].closedAt + rule.restMs;
    if (until > now && tOf(l.map((x) => (x.lots > 0 ? x.profit / x.lots : x.profit))) <= RULE.t) out.set(g.k, { ...(out.get(g.k) || {}), [g.s]: until });
  }
  return out;
}
function createForm({ col, now }) {
  const mem = new Map();
  return async function resting(uid, acct, mode, symbol) {
    const t = now(); const key = `${uid}|${acct}`; let c = mem.get(key);
    if (!c || t - c.at > FRESH) { if (mem.size > 2000) mem.clear(); c = { at: t, by: judge(await col('botTrades').find({ userId: uid, acct, status: 'closed', closedAt: { $gte: t - DAYS } }).toArray(), t) }; mem.set(key, c); }
    return Object.keys(c.by.get(`${mode}|${symbol}`) || {});
  };
}
module.exports = { createForm, judge, RULE };
