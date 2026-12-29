// The five trading styles, in the order they are shown (backend/modes.js, engine/fast.js).
import type { BotSettings, BrokerAccount, BrokerLimits } from './types';
export type ModeId = BotSettings['mode'];
export interface Mode { id: ModeId; name: string; every: number; risk: number; hold: string; pace: string; text: string; tip: string; plans: string[] | null }   // every: seconds between two looks; risk: the most it risks on one trade; plans: its strategies, null = all
export const MODES: Mode[] = [
  { id: 'scalp', name: 'Scalping', every: 5, risk: 0.2, hold: 'Minutes to hours', pace: 'Most trades', text: 'Small moves in busy hours.', tip: 'Winners close within about 15 minutes, losers get time until the evening. Every trade pays the costs, so gold and indices suit it best.', plans: null },
  { id: 'day', name: 'Day Trading', every: 60, risk: 0.5, hold: 'Minutes to hours', pace: 'Several a day', text: 'London and New York hours. Closed before night.', tip: 'It opens trades from 10 AM to 10 PM East African time on weekdays.', plans: null },
  { id: 'swing', name: 'Swing Trading', every: 900, risk: 1, hold: 'Days to weeks', pace: 'Fewest trades', text: 'Bigger moves between two turning points.', tip: 'Some days have no trade at all. Trades stay open over nights and weekends.', plans: ['trend', 'breakout', 'pattern', 'sweep', 'zone', 'divergence'] },
  { id: 'reversion', name: 'Mean Reversion', every: 300, risk: 0.5, hold: 'Hours to days', pace: 'Some trades', text: 'Sideways markets, back to the middle.', tip: 'It never adds to a losing trade.', plans: ['range', 'sweep', 'zone', 'divergence'] },
  { id: 'follow', name: 'Trend Following', every: 900, risk: 1, hold: 'Days to months', pace: 'Few trades', text: 'Stays with a strong trend until it ends.', tip: 'Most trades end in a small loss. A few long trends must pay for them.', plans: ['trend', 'breakout', 'pattern'] },
];
const MOVED: Record<string, ModeId> = { auto: 'day', conservative: 'day', aggressive: 'day', turbo: 'day', rapid: 'day', scalper: 'scalp' };   // the modes from before the styles
export const modeInfo = (id: string) => MODES.find((m) => m.id === (MOVED[id] || id)) || MODES[1];
// What the bot really runs: a style the admin switched off falls back to Day Trading.
export function modeNow(a: BrokerAccount, lim?: BrokerLimits): ModeId {
  const m = modeInfo(a.botSettings?.mode ?? lim?.mode ?? 'day').id;
  return lim?.modes && !lim.modes.includes(m) ? 'day' : m;
}
