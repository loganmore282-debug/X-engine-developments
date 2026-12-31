'use strict';
/**
 * EXAMPLE symbol specs for tests and backtests only. The engine itself never reads this table: the live runner must
 * pass the real figures of the user's own broker, because digits, contract size and tick value differ per broker.
 * tickValue = value in ACCOUNT currency (USD here) of one tick for one lot. JPY pairs assume USDJPY at 150.
 */
const fx = (currencies, digits, tickValue) => ({ digits, tickSize: Number((10 ** -digits).toFixed(digits)), tickValue, contractSize: 100000, minLot: 0.01, maxLot: 100, lotStep: 0.01, accountCurrency: 'USD', currencies });
const cfd = (currencies, digits, contractSize, minLot = 0.01) => { const tickSize = Number((10 ** -digits).toFixed(digits)); return { digits, tickSize, tickValue: Number((tickSize * contractSize).toFixed(6)), contractSize, minLot, maxLot: 100, lotStep: 0.01, accountCurrency: 'USD', currencies }; };

const EXAMPLE_SPECS = {
  EURUSD: fx(['EUR', 'USD'], 5, 1), GBPUSD: fx(['GBP', 'USD'], 5, 1), USDJPY: fx(['USD', 'JPY'], 3, 100 / 150), GBPJPY: fx(['GBP', 'JPY'], 3, 100 / 150),
  XAUUSD: cfd(['XAU', 'USD'], 2, 100), US30: cfd(['USD'], 1, 1), NAS100: cfd(['USD'], 1, 1), BTCUSD: cfd(['BTC', 'USD'], 2, 1),
};
module.exports = { EXAMPLE_SPECS };
