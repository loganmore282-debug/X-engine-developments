// The five modes of the bot, in the order they are shown. The ids are older than the names (backend/modes.js, engine/fast.js).
import type { BotSettings, BrokerAccount, BrokerLimits } from './types';
export type ModeId = BotSettings['mode'];
export interface Mode { id: ModeId; name: string; look: string; every: number; risk?: number; line: string; text: string }   // every: seconds between two looks; risk: the most it risks on one trade
export const MODES: Mode[] = [
  { id: 'auto', name: 'Auto', every: 300, look: 'Every 5 minutes', line: 'Smart default', text: '3 of 4 signals in clean markets, all 4 in messy ones.' },
  { id: 'aggressive', name: 'Active', every: 300, look: 'Every 5 minutes', line: 'More daily trades', text: '3 of 4 signals, whatever the market is doing.' },
  { id: 'turbo', name: 'Aggressive', every: 60, risk: 0.5, look: 'Every minute', line: 'Small, quick profits', text: '2 of 4 signals in almost any market.' },
  { id: 'rapid', name: 'Turbo', every: 15, risk: 0.3, look: 'Every 15 seconds', line: 'Early on fast moves', text: '2 of 4 signals. Joins breakouts and bursts as they start.' },
  { id: 'scalper', name: 'Scalper', every: 5, risk: 0.2, look: 'Every 5 seconds', line: 'The most trades', text: '1 or 2 signals are enough. In and out in under a minute.' },
];
export const modeInfo = (id: ModeId) => MODES.find((m) => m.id === id) || MODES[0];
const calmer: Partial<Record<ModeId, ModeId>> = { scalper: 'rapid', rapid: 'turbo', turbo: 'aggressive' };
// What the bot really runs: a mode the admin switched off falls back to the next calmer one.
export function modeNow(a: BrokerAccount, lim?: BrokerLimits): ModeId {
  let m = modeInfo(a.botSettings?.mode ?? ((lim?.mode as ModeId) || 'auto')).id;
  while (lim?.modes && !lim.modes.includes(m) && calmer[m]) m = calmer[m] as ModeId;
  return m;
}
