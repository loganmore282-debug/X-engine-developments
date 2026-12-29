'use strict';
/**
 * The second look at a signal the engine has already accepted. Seven separate checks, each speaks for the trade (1), against it (-1) or not at all (0):
 *   big     direction of the higher timeframe            room    how much of a usual day's move is already used up
 *   flow    direction of the setup timeframe             candle  who was in charge when the trigger candle ended
 *   path    does price travel, or only jump around       volume  was there more or less activity than usual
 *   others  do other strategies see the same trade, or the opposite one
 * Every mode asks for a minimum (NEED): the patient ones for more, the quick ones for less. A strong setup that goes WITH the move may ride:
 * a target further away and exits that give it more room. A doubtful one keeps the near target and the quick exits.
 * It can only leave a trade out or move the target further away. It never causes a trade, never touches the stop or the risk.
 */
const { TF_MS } = require('./candles');
const TURN = new Set(['range', 'sweep', 'divergence', 'liquidity_scalp']);   // these trade the end of a move, all others join one
const NEED = { scalp: 0, day: 1, swing: 1, reversion: 1, follow: 1, conservative: 2, auto: 2, aggressive: 1, turbo: 1, rapid: 1, scalper: 0 }; const STRONG = 3;
const RIDE = { day: 2, swing: 3, auto: 3, aggressive: 3, turbo: 2.5, rapid: 2.5 };   // the further target, as a multiple of the risk
const PATH = 20; const DAY = 86400000;
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;

/** Typical size of a day (24 hours) and the last one, from the candles there are. null with fewer than three full days. */
function dayMove(frame) {
  const per = Math.round(DAY / TF_MS[frame.tf]); const c = frame.candles; const spans = [];
  for (let end = c.length; end - per >= 0 && spans.length < 10; end -= per) { let hi = -Infinity; let lo = Infinity; for (let i = end - per; i < end; i++) { hi = Math.max(hi, c[i].high); lo = Math.min(lo, c[i].low); } spans.push({ hi, lo }); }
  return spans.length >= 4 ? { usual: avg(spans.slice(1).map((q) => q.hi - q.lo)), hi: spans[0].hi, lo: spans[0].lo } : null;
}

function weigh({ idea, side, bias, setup, trigger, mode, same = false, opposite = false }) {
  const s = side === 'buy' ? 1 : -1; const turn = TURN.has(idea.strategy); const j = trigger.last; const c = trigger.candles[j]; const checks = []; const say = (name, v, detail) => checks.push({ name, v, detail });
  say('big', bias.bias === 'up' ? s : bias.bias === 'down' ? -s : 0, `bigger trend is ${bias.bias}`);

  const e = setup.ema(21); const i = setup.last; const slope = e[i - 5] === null || e[i - 5] === undefined ? 0 : s * (e[i] - e[i - 5]) / setup.atr()[i]; const at = s * (c.close - e[i]);
  const flow = slope > 0.1 && at > 0 ? 1 : slope < -0.1 && at < 0 ? -1 : 0; say('flow', turn && flow < 0 && slope > -0.6 ? 0 : flow, `${setup.tf} ${flow > 0 ? 'moves with' : flow < 0 ? 'moves against' : 'is undecided about'} the ${side}`);

  const p = trigger.closes.slice(-PATH - 1); let way = 0; for (let k = 1; k < p.length; k++) way += Math.abs(p[k] - p[k - 1]); const eff = way > 0 ? s * (p[p.length - 1] - p[0]) / way : 0;   // 1: straight there, 0: only back and forth
  say('path', turn ? (eff < -0.6 ? -1 : 0) : eff >= 0.25 ? 1 : eff <= 0.05 ? -1 : 0, eff >= 0.25 ? 'price travels with it' : eff <= -0.25 ? 'price travels against it' : 'price goes back and forth');

  const d = dayMove(setup); if (!d || !(d.usual > 0)) say('room', 0, 'not enough days to compare'); else {
    const used = (s > 0 ? c.close - d.lo : d.hi - c.close) / d.usual; const came = (s > 0 ? d.hi - c.close : c.close - d.lo) / d.usual;
    say('room', turn ? (came >= 0.8 ? 1 : came < 0.3 ? -1 : 0) : used >= 1 ? -1 : used <= 0.6 ? 1 : 0, `${Math.round(100 * (turn ? came : used))} percent of a usual day's move is behind it`);
  }
  const range = c.high - c.low; const end = range > 0 ? (s > 0 ? c.close - c.low : c.high - c.close) / range : 0.5; say('candle', end >= 0.7 ? 1 : end <= 0.4 ? -1 : 0, end >= 0.7 ? 'the candle ended strong' : end <= 0.4 ? 'the candle ended weak' : 'the candle ended in the middle');
  const v = trigger.candles.slice(-21).map((q) => q.volume || 0); const usual = avg(v.slice(0, -1)); const rel = usual > 0 ? v[v.length - 1] / usual : null; const flat = usual > 0 && v.every((x) => x === v[0]);
  say('volume', rel === null || flat ? 0 : rel >= 1.3 ? 1 : rel <= 0.6 ? -1 : 0, rel === null || flat ? 'no activity figures' : `activity is ${rel.toFixed(1)} times the usual`);

  say('others', opposite ? -1 : same ? 1 : 0, opposite ? 'another strategy wants the opposite' : same ? 'another strategy sees it too' : 'no other strategy has an opinion');

  const points = checks.reduce((n, q) => n + q.v, 0); const need = NEED[mode] === undefined ? 1 : NEED[mode];
  return { points, need, ok: points >= need, strong: points >= STRONG, turn, ride: points >= STRONG && !turn && mode in RIDE, checks };
}

/** The far target for a trade that may ride: further away, but still in front of the next zone. plan = what buildStops says for the larger multiple. */
const farTarget = (d, plan) => (plan && plan.ok && plan.sl === d.sl && Math.abs(plan.tp - d.entry) > Math.abs(d.tp - d.entry) ? plan.tp : null);

/** Lets the second look decide. Returns the same decision, a wait, or the decision with its far target. */
function applyEvidence(d) {
  const e = d && d.evidence; if (!e || d.decision !== 'enter') return d;
  if (!e.ok) return { ...d, decision: 'wait', signalId: null, blockedBy: ['weak_evidence'], reasons: [`second look: ${e.points} points, ${e.need} needed`, ...e.checks.filter((c) => c.v < 0).map((c) => c.detail), ...d.reasons] };
  if (!e.ride) return d;
  const tp = d.tpFar || d.tp; return { ...d, ride: true, tp, rr: Number((Math.abs(tp - d.entry) / Math.abs(d.entry - d.sl)).toFixed(4)) };
}

/** Was the second look worth it? base and deep: the same history without and with it. It is given up only when the trades it left out did clearly better, or the ride clearly worse. */
function compareLook(base, deep, care) {
  const stat = (l) => { const n = l.length; const m = n ? avg(l) : 0; return { n, m, e: n > 1 ? Math.sqrt(l.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n) : 0 }; }; const out = base.filter((t) => t.ok === false).map((t) => t.r); const kept = base.filter((t) => t.ok !== false).map((t) => t.r);
  const o = stat(out); const k = stat(kept); const ride = care(deep.filter((t) => t.ride), base); const worse = o.n >= 40 && k.n >= 40 && o.m - k.m > 1.3 * Math.hypot(o.e, k.e);
  return { use: worse || ride.use === 'simple' ? 'off' : 'on', left: o.n, leftAverage: o.n ? Number(o.m.toFixed(4)) : null, kept: k.n, keptAverage: k.n ? Number(k.m.toFixed(4)) : null, rides: ride.trades, rideDifference: ride.difference };
}

module.exports = { compareLook, weigh, applyEvidence, farTarget, RIDE, NEED };
