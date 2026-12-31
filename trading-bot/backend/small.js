// Small accounts: on 20 dollars even the smallest lot (0.01) risks more than 2 percent, so without a rule of their own they would never trade.
// Then the bot takes the smallest lot, as long as it can lose at most `perTrade` percent, one or two trades at a time, and stops for the day at `daily` percent.
// Demo accounts have this from the start; on a real account the person must switch it on (botSettings.small), because 5 percent a trade is a lot.
'use strict';
const SMALL = { below: 1000, perTrade: 5, open: 5, daily: 10 };
const LIKE_DOLLARS = new Set(['USD', 'EUR', 'GBP', 'CHF', 'AUD', 'CAD', 'NZD']);   // a cent account (USC) counts in cents and needs none of this
const isSmall = (info) => !!info && typeof info.equity === 'number' && info.equity > 0 && info.equity < SMALL.below && LIKE_DOLLARS.has(String(info.currency || '').toUpperCase());
const smallOn = (botSettings, info, accountType) => isSmall(info) && (typeof (botSettings || {}).small === 'boolean' ? botSettings.small : accountType === 'demo');
// "No limits" (owner's request): only ever on a demo account, and on there unless the person switches it off. Both sources must say demo.
const freeOn = (botSettings, live, saved) => (live || saved) === 'demo' && (saved || live) === 'demo' && (botSettings || {}).free !== false;
/** Rapid scalping (rapid.js: no stop-loss, many trades at once) needs a demo, our own MT5 (its id starts with own-) and an account that can hold buys and sells of one pair together. */
const canRapid = (a) => { const i = (a && a.info) || {}; return i.accountType === 'demo' && i.hedging !== false && String((a && a.connectorAccountId) || '').startsWith('own-'); };
const isRapid = (a) => { const b = (a && a.botSettings) || {}; return ['scalp', 'scalper'].includes(b.mode) && canRapid(a) && b.free !== false; };
module.exports = { canRapid, isRapid, FREE_SMALL: 20, freeOn, SMALL, isSmall, smallOn };
