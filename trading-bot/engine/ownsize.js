'use strict';
/**
 * The person's own trade size: they choose the lots, how many trades open at once, and how much of the account may be lost.
 * The stop-loss is then as far away as that loss allows, so the trade has room to wait. The target stays where the chart puts it.
 * A stop is always set. Entries are opened together, on one signal: nothing is ever added to a trade that is already losing.
 */
const { specProblem, roundPrice, isNum } = require('./stops');
const { resolveConfig } = require('./config');
const { marginPerLot, roundLots } = require('./risk');
const OWN = { entries: 10, loss: 30, lossLimited: 5, lossDefault: 10, far: 0.1 };   // loss: percent of the account; lossLimited: on an account that keeps its limits; far: no stop is further from the price than this part of it

function ownOrder({ decision: d, account, spec, lots, count = 1, lossPercent, config } = {}) {
  const out = { ok: false, lots: 0, count: 0, sl: null, riskAmount: 0, riskPercent: 0, blockedBy: [], reasons: [] }; const no = (code, why) => ({ ...out, blockedBy: [code], reasons: [why] });
  if (!d || d.decision !== 'enter' || !isNum(d.entry) || !(d.entry > 0) || !isNum(d.sl) || d.sl === d.entry) return no('no_decision', 'there is no entry to size');
  const bad = specProblem(spec); if (bad) return no('bad_spec', bad);
  if (!account || !isNum(account.balance) || !isNum(account.equity) || !isNum(account.freeMargin) || !(Math.min(account.balance, account.equity) > 0)) return no('bad_account', 'balance, equity or free margin is not known');
  if (account.currency && spec.accountCurrency && String(account.currency).toUpperCase() !== String(spec.accountCurrency).toUpperCase()) return no('currency_mismatch', `tick value is in ${spec.accountCurrency} but the account is in ${account.currency}`);
  if (!isNum(lots) || !(lots > 0) || !Number.isInteger(count) || count < 1 || !isNum(lossPercent) || !(lossPercent > 0)) return no('bad_own', 'the lots, the number of trades or the stop-loss is not valid');
  const each = roundLots(Math.floor(lots / spec.lotStep + 1e-9) * spec.lotStep, spec.lotStep);
  if (each < spec.minLot) return no('lots_too_small', `your lot size is ${lots}, the smallest here is ${spec.minLot}`);
  if (each > spec.maxLot) return no('lots_too_large', `your lot size is ${lots}, the largest here is ${spec.maxLot}`);
  const rc = resolveConfig(config); if (!rc.ok) return no('bad_config', rc.errors[0]);
  const m = marginPerLot(d.entry, spec, account, rc.config).value * each; const n = Math.min(count, OWN.entries, Math.floor(account.freeMargin * rc.config.risk.maxMarginUsePercent / 100 / m + 1e-9));
  if (n < 1) return no('insufficient_margin', `${each} lots need ${m.toFixed(2)} margin, ${account.freeMargin.toFixed(2)} is free`);
  const base = Math.min(account.balance, account.equity); const commission = isNum(spec.commissionPerLot) && spec.commissionPerLot > 0 ? spec.commissionPerLot : 0; const worth = spec.tickValue / spec.tickSize;   // money per lot when price moves by 1
  const s = d.side === 'buy' ? 1 : -1; const chart = Math.abs(d.entry - d.sl); const room = (base * Math.min(lossPercent, OWN.loss) / 100 / (each * n) - commission) / worth;
  if (room < 0.5 * chart || (isNum(spec.minStopDistance) && room < spec.minStopDistance)) return no('lots_too_large', `with ${n > 1 ? n + ' x ' : ''}${each} lots an ordinary move would already cost ${lossPercent} percent of the account`);
  const sl = roundPrice(d.entry - s * Math.min(room, OWN.far * d.entry), spec, s);   // rounded towards the price: never more than the chosen loss
  const risk = (Math.abs(d.entry - sl) * worth + commission) * each * n;
  return { ...out, ok: true, lots: each, count: n, sl, riskAmount: Number(risk.toFixed(2)), riskPercent: Number((100 * risk / base).toFixed(4)) };
}
/** The lots of one signal shared between several trades. Together they are never larger than the one trade would have been. */
function split(lots, count, spec) {
  const n = Math.max(1, Math.min(count, OWN.entries, Math.floor(lots / spec.minLot + 1e-9)));
  return { count: n, lots: n === 1 ? lots : roundLots(Math.floor(lots / n / spec.lotStep + 1e-9) * spec.lotStep, spec.lotStep) };
}
module.exports = { OWN, ownOrder, split };
