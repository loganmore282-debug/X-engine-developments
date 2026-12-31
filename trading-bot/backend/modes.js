// The five trading styles people can choose, in the order they are shown. The rules of each one are in engine/fast.js.
// Before 2026-12-30 there were other modes (Auto, Active, Aggressive, Turbo, Scalper); whoever had chosen one trades on the style in MOVED.
'use strict';
const { profileOf } = require('../engine/fast');
const MODES = [
  { id: 'scalp', name: 'Scalping', flag: 'scalpEnabled', bell: 'none' },   // dozens of trades: they are in History and Activity, the bell would never stop
  { id: 'day', name: 'Day Trading', bell: 'closed' },
  { id: 'swing', name: 'Swing Trading', flag: 'swingEnabled' },
  { id: 'reversion', name: 'Mean Reversion', flag: 'reversionEnabled' },
  { id: 'follow', name: 'Trend Following', flag: 'followEnabled' },
];
const BASE = 'day';   // cannot be switched off: people whose style the admin switches off trade on this one
const MOVED = { auto: 'day', conservative: 'day', aggressive: 'day', turbo: 'day', rapid: 'day', scalper: 'scalp' };
const now = (id) => (Object.hasOwn(MOVED, id || '') ? MOVED[id] : id);
const find = (id) => MODES.find((m) => m.id === now(id));
const isOn = (m, s) => !m.flag || (s || {})[m.flag] !== false;
const modesOn = (s) => MODES.filter((m) => isOn(m, s)).map((m) => m.id);
/** The style that counts for this user, after the admin's switches. */
function modeOf(botSettings, s) { const m = find((botSettings || {}).mode) || find((s || {}).engineMode); return m && isOn(m, s) ? m.id : BASE; }
/** How often the bot looks for a trade in this style. */
const stepOf = (mode) => { const p = profileOf(now(mode)); return p ? p.everyMs : 300000; };
const nameOf = (id) => (find(id) || find(BASE)).name;
const bellOf = (id) => (find(id) || {}).bell || 'all';
const NAMES = 'Choose Scalping, Day Trading, Swing Trading, Mean Reversion or Trend Following.';
module.exports = { MODES, MOVED, modesOn, modeOf, stepOf, nameOf, bellOf, NAMES };
