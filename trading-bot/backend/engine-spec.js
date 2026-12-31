// Turns what the broker says about a pair into what the engine needs. Used by the runner and by the strategy test, so both size trades the same way.
'use strict';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// tickValue comes from the LIVE price (it moves with exchange rates) and is the value for a LOSING trade, the cautious one.
// If it is not there, there is no trade: guessing a tick value would mis-size the order.
function engineSpec({ s, price, info, brokerSym, currencies, commission }) {
  if (s.tradeMode && s.tradeMode !== 'SYMBOL_TRADE_MODE_FULL') return { problem: `your broker only allows ${String(s.tradeMode).replace('SYMBOL_TRADE_MODE_', '').toLowerCase()} on ${brokerSym}` };
  const tickValue = isNum(price.lossTickValue) && price.lossTickValue > 0 ? price.lossTickValue : isNum(price.profitTickValue) && price.profitTickValue > 0 ? price.profitTickValue : null;
  if (!tickValue) return { problem: `the broker did not give a tick value for ${brokerSym}, so a safe trade size cannot be worked out` };
  if (![s.digits, s.tickSize, s.contractSize, s.minVolume, s.maxVolume, s.volumeStep].every(isNum)) return { problem: `the broker's details for ${brokerSym} are incomplete` };
  const point = isNum(s.point) ? s.point : s.tickSize;
  const spec = { digits: s.digits, tickSize: s.tickSize, tickValue, contractSize: s.contractSize, minLot: s.minVolume, maxLot: s.maxVolume, lotStep: s.volumeStep, accountCurrency: info.currency, leverage: info.leverage, currencies };
  if (isNum(price.marginPerLot) && price.marginPerLot > 0) spec.marginPerLot = price.marginPerLot;   // the broker's own answer beats any sum with the leverage
  if (isNum(commission) && commission > 0) spec.commissionPerLot = commission;   // what earlier trades really paid, opening and closing together (trade-costs.js)
  if (isNum(s.stopsLevel) && s.stopsLevel > 0) spec.minStopDistance = s.stopsLevel * point;
  return { spec, point };
}
module.exports = { engineSpec };
