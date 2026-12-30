// What the person sets for the bot's trades (Bot settings), remembered for each trading style: lots, how many buys and sells open on one signal, how long
// a trade lasts, whether a losing trade may wait, and from which signal strength a trade is taken. For the whole account: the loss and the profit at which
// the bot closes its trades and stops. The arithmetic of own lots is in engine/ownsize.js, signal strength in engine/strength.js.
// A demo without limits may lose up to 30 percent and enter early; every other account 5 percent at most and full signals only.
'use strict';
const { OWN } = require('../engine/ownsize'); const { FULL, LEAN } = require('../engine/strength'); const { RAPID } = require('../engine/rapid');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const SECONDS = { min: 5, max: 30 * 86400 }; const PROFIT = { min: 1, max: 1000 };
// Protecting the profit: once the bot is `from` percent ahead, at most a part of its best result may be lost again; then it closes everything. Scalping
// stops there; the other styles rest for an hour and carry on from the new balance (runner.js accountLimit).
// `room` is the least it may fall back, so that one ordinary loss does not end a run. Small accounts move more with every trade, so they get more room. On real past prices of
// Scalping, 45 days were at least 1 percent ahead at some point: 22 of them ended ahead without this, all 45 with it.
const KEEP = { parts: [0, 50, 70, 80], usual: 70, from: 1, room: 0.5, small: { from: 1.5, room: 1 },
  // Trades that last days: with four of them open, a few percent up and down is an ordinary day, and each trade has its own stop that follows. Closing all of them for that
  // ended the style itself (the owner's demo: best +2.4 percent, stopped at +1.5). So it begins later and lets the result breathe.
  days: { from: 5, room: 3 }, daysSmall: { from: 6, room: 4 } };
const keepRule = (small, days) => (days ? (small ? KEEP.daysSmall : KEEP.days) : small ? KEEP.small : KEEP);
/** The result (percent) at which the bot stops to keep its profit, or null while there is not enough yet. */
const floorOf = (best, keep, small, days) => { const k = keepRule(small, days); return keep > 0 && best >= k.from ? best - Math.max(k.room, best * (1 - keep / 100)) : null; };
const lossMax = (free) => (free ? OWN.loss : OWN.lossLimited);
const FIELDS = ['lots', 'buys', 'sells', 'seconds', 'wait', 'from', 'rapid'];
/** One style's settings as saved. Before 2026-12-29 lots counted for every style, buys and sells for Scalping only. */
function saved(b, mode) { const x = ((b || {}).styles || {})[mode] || {}; const old = b || {}; return { ...(old.lots !== undefined ? { lots: old.lots } : {}), ...(mode === 'scalp' ? Object.fromEntries(['buys', 'sells'].filter((k) => old[k] !== undefined).map((k) => [k, old[k]])) : {}), ...x }; }
function ownOf(botSettings, mode, free) {
  const all = botSettings || {}; const b = saved(all, mode); const n = (v) => (Number.isInteger(v) && v >= 0 && v <= OWN.entries ? v : 1); const lots = isNum(b.lots) && b.lots > 0 ? b.lots : null; const top = lossMax(free);
  return {
    lots, loss: Math.min(isNum(all.maxLoss) ? all.maxLoss : OWN.lossDefault, top), buy: n(b.buys), sell: n(b.sells), seconds: isNum(b.seconds) && b.seconds >= (b.rapid ? 1 : SECONDS.min) ? b.seconds : null, wait: b.wait !== false,
    from: free ? (isNum(b.from) ? b.from : LEAN) : Math.max(FULL, isNum(b.from) ? b.from : 0),
    lossLimit: isNum(all.maxLoss) ? Math.min(all.maxLoss, top) : lots ? Math.min(OWN.lossDefault, top) : null, profitLimit: isNum(all.maxProfit) ? all.maxProfit : null, keep: KEEP.parts.includes(all.keepProfit) ? all.keepProfit : KEEP.usual,
  };
}
// Checks what was typed. Returns { set } with the clean values, or { message }.
function readOwn(input, cur, free, mode, now = Date.now()) {
  const had = cur || {}; const set = {}; for (const k of ['lots', 'buys', 'sells', 'maxLoss', 'maxProfit', 'keepProfit', 'limitsAt', 'styles']) if (had[k] !== undefined) set[k] = had[k];
  const x = { ...saved(had, mode) }; const no = (message) => ({ message });
  if (input.lots !== undefined) {
    if (input.lots === null) x.lots = null;
    else { const v = Number(input.lots); if (!Number.isFinite(v) || v < 0.01 || v > 500) return no('The lot size must be between 0.01 and 500.'); x.lots = Math.round(v * 1000) / 1000; }
  }
  for (const k of ['buys', 'sells']) if (input[k] !== undefined) { if (!Number.isInteger(input[k]) || input[k] < 0 || input[k] > OWN.entries) return no(`Choose from 0 to ${OWN.entries} ${k}.`); x[k] = input[k]; }
  if (x.buys === 0 && x.sells === 0) return no('Buys and sells cannot both be 0, or the bot would never trade.');
  if (input.seconds !== undefined) { if (input.seconds === null) x.seconds = null; else { const v = Number(input.seconds); if (!Number.isInteger(v) || v < (input.rapid ? 1 : SECONDS.min) || v > (input.rapid ? RAPID.holdMs / 1000 : SECONDS.max)) return no(input.rapid ? `The time must be between 1 and ${RAPID.holdMs / 1000} seconds.` : 'The time must be between 5 seconds and 30 days.'); x.seconds = v; } }
  if (input.wait !== undefined) { if (typeof input.wait !== 'boolean') return no('Choose on or off for waiting.'); x.wait = input.wait; }
  if (input.from !== undefined) { const v = Number(input.from); if (!Number.isInteger(v) || v < 5 || v > 100) return no('The signal must be between 5 and 100 percent.'); x.from = v; }
  if (input.rapid !== undefined) x.rapid = input.rapid === true;   // buys, sells and time were chosen for rapid scalping (rapid.js), where they mean something else
  if (FIELDS.some((k) => input[k] !== undefined)) set.styles = { ...(had.styles || {}), [mode]: x };
  if (input.maxLoss !== undefined) { if (input.maxLoss === null) set.maxLoss = null; else { const v = Number(input.maxLoss); const top = lossMax(free); if (!Number.isFinite(v) || v < 1 || v > top) return no(`The loss limit must be between 1 and ${top} percent of your account.`); set.maxLoss = Math.round(v * 10) / 10; } }
  if (input.maxProfit !== undefined) { if (input.maxProfit === null) set.maxProfit = null; else { const v = Number(input.maxProfit); if (!Number.isFinite(v) || v < PROFIT.min || v > PROFIT.max) return no(`The profit limit must be between ${PROFIT.min} and ${PROFIT.max} percent of your account.`); set.maxProfit = Math.round(v * 10) / 10; } }
  if (input.keepProfit !== undefined) { if (!KEEP.parts.includes(input.keepProfit)) return no('Choose how much of the profit to protect: 50, 70 or 80 percent, or off.'); set.keepProfit = input.keepProfit; }
  if ((set.maxLoss ?? null) !== (had.maxLoss ?? null) || (set.maxProfit ?? null) !== (had.maxProfit ?? null)) set.limitsAt = now;   // a new limit counts from the moment it is set
  return { set };
}
module.exports = { KEEP, keepRule, floorOf, ownOf, readOwn, lossMax, saved };
