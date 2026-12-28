// What every tab page needs, gathered once by the Dashboard shell and handed down (so a page never loads the same thing twice and tabs share their data).
import { createContext, useContext } from 'react';
import type { Tab } from '../../core/route';
import type { Config, Payment, Plan, Symbol, User } from '../../core/types';
import type { useBroker } from '../broker/Broker';
import type { Trading } from '../trading/Trading';

export type StepKey = 'account' | 'activate' | 'confirmed' | 'connect' | 'run';
export interface DashCtx {
  cfg: Config; user: User; setUser: (u: User) => void; plans: Plan[]; symbols: Symbol[]; onLogout: () => void;
  history: Payment[] | null; reloadHistory: () => void; open: Payment | null; lastPaid: Payment | null; endedOn: string | null;
  broker: ReturnType<typeof useBroker>; tr: Trading; linkedOk: boolean;
  shown: StepKey; stepIndex: number; setView: (v: StepKey | null) => void; goTab: (t: Tab | 'mt5') => void;
}
export const DashContext = createContext<DashCtx | null>(null);
export function useDash(): DashCtx { const c = useContext(DashContext); if (!c) throw new Error('useDash outside the dashboard'); return c; }
