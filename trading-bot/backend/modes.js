// The five modes people can choose, in the order they are shown. The ids are older than the names: `aggressive` is shown as "Active" and `turbo` as "Aggressive".
// "Careful" (`conservative`) is no longer offered; whoever had chosen it trades on Auto.
'use strict';
const { profileOf } = require('../engine/fast');
const MIN = 60000;
const MODES = [
  { id: 'auto', name: 'Auto' }, { id: 'aggressive', name: 'Active' },
  // the admin can switch each quick mode off; `calmer` is what its users then trade on
  { id: 'turbo', name: 'Aggressive', flag: 'turboEnabled', calmer: 'aggressive' },
  { id: 'rapid', name: 'Turbo', flag: 'rapidEnabled', calmer: 'turbo', bell: 'closed' },
  { id: 'scalper', name: 'Scalper', flag: 'scalperEnabled', calmer: 'rapid', bell: 'none' },   // dozens of trades: they are in History and Activity, the bell would never stop
];
const find = (id) => MODES.find((m) => m.id === id);
const isOn = (m, s) => !m.flag || (s || {})[m.flag] !== false;
const modesOn = (s) => MODES.filter((m) => isOn(m, s)).map((m) => m.id);
/** The mode that counts for this user, after the admin's switches. */
function modeOf(botSettings, s) {
  let m = find((botSettings || {}).mode || (s || {}).engineMode || 'auto') || MODES[0];
  while (!isOn(m, s)) m = find(m.calmer);
  return m.id;
}
/** How often the bot looks for a trade in this mode. */
const stepOf = (mode) => { const p = profileOf(mode); return p ? p.everyMs : 5 * MIN; };
const nameOf = (id) => (find(id) || MODES[0]).name;
const bellOf = (id) => (find(id) || {}).bell || 'all';
const NAMES = 'Choose Auto, Active, Aggressive, Turbo or Scalper.';
module.exports = { MODES, modesOn, modeOf, stepOf, nameOf, bellOf, NAMES };
