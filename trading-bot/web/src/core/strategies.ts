// The names people see for the engine's strategies (engine/strategies/index.js), in the order they are shown.
export const STRATEGIES: [string, string][] = [
  ['trend', 'Trend pullback'], ['range', 'Range edges'], ['breakout', 'Breakout'], ['session', 'London breakout'],
  ['pattern', 'Chart patterns'], ['sweep', 'Liquidity sweep'], ['zone', 'Supply and demand'], ['divergence', 'Divergence'], ['quick', 'Quick moves'], ['burst', 'Momentum bursts'],
  ['trend_scalp', 'Trend scalping'], ['liquidity_scalp', 'Liquidity scalping'], ['momentum_scalp', 'Momentum scalping'],
];
export const strategyName = (id?: string | null) => id === 'early' ? 'Early entry' : id === 'rapid' ? 'Rapid scalps' : STRATEGIES.find((x) => x[0] === id)?.[1] || '';
