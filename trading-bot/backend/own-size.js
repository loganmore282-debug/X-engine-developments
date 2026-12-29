// The person's own trade size (Bot settings): lots per trade, the most the account may lose, and for Scalping how many buys or sells open on one signal.
// The arithmetic is in engine/ownsize.js. A demo without limits may lose up to 30 percent; every other account 5 percent at most.
'use strict';
const { OWN } = require('../engine/ownsize');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const lossMax = (free) => (free ? OWN.loss : OWN.lossLimited);
function ownOf(botSettings, mode, free) {
  const b = botSettings || {}; const n = (v) => (Number.isInteger(v) && v >= 0 && v <= OWN.entries ? v : 1); const many = mode === 'scalp';
  return { lots: isNum(b.lots) && b.lots > 0 ? b.lots : null, loss: Math.min(isNum(b.maxLoss) ? b.maxLoss : OWN.lossDefault, lossMax(free)), buy: many ? n(b.buys) : 1, sell: many ? n(b.sells) : 1 };
}
// Checks what was typed. Returns { set } with the clean values, or { message }.
function readOwn(input, cur, free) {
  const set = {}; const had = cur || {};
  for (const k of ['lots', 'buys', 'sells', 'maxLoss']) if (had[k] !== undefined) set[k] = had[k];
  if (input.lots !== undefined) {
    if (input.lots === null) set.lots = null;
    else { const v = Number(input.lots); if (!Number.isFinite(v) || v < 0.01 || v > 500) return { message: 'The lot size must be between 0.01 and 500.' }; set.lots = Math.round(v * 1000) / 1000; }
  }
  for (const [k, word] of [['buys', 'buys'], ['sells', 'sells']]) if (input[k] !== undefined) { if (!Number.isInteger(input[k]) || input[k] < 0 || input[k] > OWN.entries) return { message: `Choose from 0 to ${OWN.entries} ${word}.` }; set[k] = input[k]; }
  if (set.buys === 0 && set.sells === 0) return { message: 'Buys and sells cannot both be 0, or the bot would never trade.' };
  if (input.maxLoss !== undefined) { const v = Number(input.maxLoss); const top = lossMax(free); if (!Number.isFinite(v) || v < 1 || v > top) return { message: `The stop-loss must be between 1 and ${top} percent of your account.` }; set.maxLoss = Math.round(v * 10) / 10; }
  return { set };
}
module.exports = { ownOf, readOwn, lossMax };
