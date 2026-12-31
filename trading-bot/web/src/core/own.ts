// What the person set for each trading style (backend/own-size.js keeps it), and the colours of the signal percentage.
import type { BotSettings, StyleSettings } from './types';
import type { ModeId } from './modes';
export function styleSaved(b: BotSettings | null | undefined, mode: ModeId): StyleSettings {
  const old: StyleSettings = b ? { lots: b.lots, ...(mode === 'scalp' ? { buys: b.buys, sells: b.sells } : {}) } : {};
  return { ...old, ...(b?.styles?.[mode] || {}) };
}
/** Red below 35, yellow below 70, green from 70: from there the style's own signal is complete. */
export const zone = (percent: number) => (percent >= 70 ? 'hi' : percent >= 35 ? 'mid' : 'lo');
export type Unit = 'seconds' | 'minutes' | 'hours';
export const UNITS: Record<Unit, number> = { seconds: 1, minutes: 60, hours: 3600 };
export function splitTime(s?: number | null): { n: string; unit: Unit } {
  if (!s) return { n: '', unit: 'seconds' };
  const unit: Unit = s >= 3600 && s % 3600 === 0 ? 'hours' : s > 90 && s % 60 === 0 ? 'minutes' : 'seconds'; return { n: String(s / UNITS[unit]), unit };
}
