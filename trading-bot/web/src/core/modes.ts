// The five trading styles, in the order they are shown (backend/modes.js, engine/fast.js).
import type { BotSettings, BrokerAccount, BrokerLimits } from './types';
export type ModeId = BotSettings['mode'];
export interface Mode { id: ModeId; name: string; every: number; risk: number; hold: string; pace: string; text: string; tip: string }   // every: seconds between two looks; risk: the most it risks on one trade; plans: its strategies, null = all
export const MODES: Mode[] = [
  { id: 'scalp', name: 'Scalping', every: 5, risk: 0.2, hold: 'Seconds to minutes', pace: 'Non-stop', text: 'Reads the market, then picks its strategy.', tip: 'Winners close within 30 minutes. Every trade pays the costs, so gold and indices suit it best.' },
  { id: 'day', name: 'Day Trading', every: 60, risk: 0.5, hold: 'Minutes to hours', pace: 'Several a day', text: 'Moves within one day. Winners close before night.', tip: 'Accounts with limits open trades from 10 AM to 10 PM East African time.' },
  { id: 'swing', name: 'Swing Trading', every: 900, risk: 1, hold: 'Days to weeks', pace: 'Fewest trades', text: 'Bigger moves between two turning points.', tip: 'Some days have no trade at all. Trades stay open over nights and weekends.' },
  { id: 'reversion', name: 'Mean Reversion', every: 300, risk: 0.5, hold: 'Hours to days', pace: 'Some trades', text: 'Sideways markets, back to the middle.', tip: 'It never adds to a losing trade.' },
  { id: 'follow', name: 'Trend Following', every: 900, risk: 1, hold: 'Days to months', pace: 'Few trades', text: 'Joins strong trends and stays for the big part.', tip: 'TP3 can take days or weeks to reach.' },
];
// On a demo without limits Scalping trades without stop-loss and take-profit, many trades at once (backend/rapid.js).
export const RAPID = { each: 3, seconds: 10, tip: 'Joins strong trends for a few seconds. No stop-loss and no take-profit: the bot closes every trade itself. Every trade pays the costs, so the balance can fall fast.' };
const MOVED: Record<string, ModeId> = { auto: 'day', conservative: 'day', aggressive: 'day', turbo: 'day', rapid: 'day', scalper: 'scalp' };   // the modes from before the styles
export const modeInfo = (id: string) => MODES.find((m) => m.id === (MOVED[id] || id)) || MODES[1];
// What the bot really runs: a style the admin switched off falls back to Day Trading.
export function modeNow(a: BrokerAccount, lim?: BrokerLimits): ModeId {
  const m = modeInfo(a.botSettings?.mode ?? lim?.mode ?? 'day').id;
  return lim?.modes && !lim.modes.includes(m) ? 'day' : m;
}
