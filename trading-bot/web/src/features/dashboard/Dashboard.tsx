// The signed-in app: loads what every tab shares (payments, MT5 link, trading figures), draws the current tab inside an error boundary and a
// loading shape, animates between tabs, restores each tab's scroll, and lets a phone swipe sideways between tabs.
import { useNotices } from '../notifications/notify';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../core/api';
import { holdIdle, releaseIdle } from '../../core/idle';
import { useT } from '../../core/i18n';
import { useScrollRestore, useSwipe } from '../../core/nav';
import { useQuery } from '../../core/query';
import { navigate, navKind, parseHash, TAB_ORDER, useHash, viewKey, viewRank, type Tab } from '../../core/route';
import { cx } from '../../core/util';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { FirstOpen, PageLoader } from '../../components/Loader';
import { Pages, prefetchTabsWhenIdle } from '../../pages/registry';
import { supportUnread, useSupport } from '../support/supportStore';
import { useBroker } from '../broker/Broker';
import { useTrading } from '../trading/Trading';
import { DashContext, type DashCtx, type StepKey } from './context';
import { STEPS } from './parts';
import { TabBar, type Flag } from './TabBar';
import type { Config, Payment, Plan, Symbol, User } from '../../core/types';

// Which page a screen is.
function pageOf(loc: ReturnType<typeof parseHash>): (typeof Pages)[keyof typeof Pages] {
  if (loc.page === 'notifications') return Pages.notifications;
  if (loc.tab === 'me' && loc.sub) return loc.sub === 'plan' ? Pages.plan : loc.sub === 'mt5' ? Pages.mt5 : loc.sub === 'security' ? Pages.security : loc.sub === 'support' ? Pages.support : loc.sub === 'about' ? Pages.about : /^(terms|privacy|cookies)$/.test(loc.sub) ? Pages.legal : Pages.me;
  return Pages[(loc.tab || 'home') as Tab];
}

export function Dashboard({ cfg, user, setUser, plans, symbols: starters, onLogout }: { cfg: Config; user: User; setUser: (u: User) => void; plans: Plan[]; symbols: Symbol[]; onLogout: () => void }) {
  const t = useT();
  const [view, setView] = useState<StepKey | null>(null);
  const hash = useHash(); const loc = parseHash(hash); const tab: Tab | null = loc.tab; const support = useSupport();
  const goTab = useCallback((x: Tab | 'mt5') => { navigate(`#/${x}`); }, []);

  // Payments: shared by Home, the account and the idle guard. Refreshed by the live `payment` and `subscription` events.
  const pq = useQuery<{ payments: Payment[] }>('payments:mine', () => api('/payments/mine'), { staleMs: 30000, live: ['payment', 'subscription'] });
  const history: Payment[] | null = pq.data ? pq.data.payments : pq.error ? [] : null;
  const reloadHistory = useCallback(() => { pq.refetch(); }, [pq.refetch]);   // eslint-disable-line react-hooks/exhaustive-deps
  const open = history?.find((p) => (p.method === 'mobile' && p.status === 'pending' && Date.now() - new Date(p.createdAt).getTime() < 16 * 60000) || (p.method === 'crypto' && (p.status === 'pending' || p.status === 'confirming') && (p.txid || (p.expiresAt && new Date(p.expiresAt).getTime() > Date.now())))) || null;
  // A payment that is waiting must never be cut short by the idle sign-out.
  const waiting = !!open;
  useEffect(() => { if (!waiting) return; holdIdle('payment'); return () => releaseIdle('payment'); }, [waiting]);

  const broker = useBroker(user.subscribed);
  // A link that is reconnecting still counts as linked: the user is on step 5 and must be able to reach Stop.
  const linkedOk = !!broker.data && broker.data.account.hasAccount && (broker.data.account.status === 'connected' || broker.data.account.status === 'reconnecting');
  // The account became connected while the MT5 page was open (it can take minutes): go on to the bot. On Home the dashboard simply takes the place of the steps.
  const wasLink = useRef<string | undefined>(undefined); const link = broker.data?.account.status;
  useEffect(() => {
    const before = wasLink.current; wasLink.current = link;
    if (link === 'connected' && before && before !== 'connected' && before !== 'reconnecting' && loc.sub === 'mt5') { setView(null); goTab('bot'); }
  }, [link]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tr = useTrading(user.subscribed && linkedOk);
  // The pairs this person's bot watches. Before an account is linked: the ones every new bot starts with. Kept as one object until the list really changes.
  const map = linkedOk ? broker.data!.account.mapping : null; const pairKey = map ? Object.keys(map).filter((k) => map[k].on !== false).join() : '';
  const symbols = useMemo(() => (map && pairKey ? pairKey.split(',').map((name) => ({ name, label: map[name].label || starters.find((x) => x.name === name)?.label || '', kind: map[name].kind || '' })) : starters), [pairKey, starters]);   // eslint-disable-line react-hooks/exhaustive-deps
  const stepIndex = user.subscribed ? (linkedOk ? 4 : 3) : 1;
  const shown: StepKey = view || STEPS[stepIndex].key;
  const lastPaid = history?.find((p) => p.status === 'paid') || null;
  const endedOn = !user.subscribed && user.subscriptionUntil ? user.subscriptionUntil : null;
  const acct = broker.data?.account;
  const { unread } = useNotices();   // with the support answers, the number on the Account tab
  const flags: Partial<Record<Tab, Flag>> = {
    ...(acct?.botRunning ? { bot: 'on' as const } : {}),
    ...(user.subscribed && acct && acct.hasAccount && (acct.status === 'error' || acct.status === 'reconnecting') ? { me: 'warn' as const } : {}),
    ...(!user.subscribed ? { me: 'warn' as const } : {}),
  };

  // Moving between screens: which way to slide, and where to scroll.
  const key = viewKey(loc); const rank = viewRank(loc);
  const last = useRef({ key, rank, dir: 'none' as 'fwd' | 'back' | 'none' });
  if (last.current.key !== key) last.current = { key, rank, dir: rank === last.current.rank ? 'fwd' : rank > last.current.rank ? 'fwd' : 'back' };
  const dir = navKind() === 'init' ? 'none' : last.current.dir;
  useScrollRestore(key);
  useEffect(() => { prefetchTabsWhenIdle(); }, []);
  const swipeable = loc.page === 'tab' && !loc.sub;
  const at = TAB_ORDER.indexOf(tab || 'home');
  useSwipe({ enabled: swipeable, onLeft: () => { if (at < TAB_ORDER.length - 1) goTab(TAB_ORDER[at + 1]); }, onRight: () => { if (at > 0) goTab(TAB_ORDER[at - 1]); } });

  const ctx: DashCtx = useMemo(() => ({ cfg, user, setUser, plans, symbols, onLogout, history, reloadHistory, open, lastPaid, endedOn, broker, tr, linkedOk, shown, stepIndex, setView, goTab }),
    [cfg, user, setUser, plans, symbols, onLogout, history, reloadHistory, open, lastPaid, endedOn, broker, tr, linkedOk, shown, stepIndex, goTab]);
  const Page = pageOf(loc);
  return (
    <DashContext.Provider value={ctx}>
      <div className="dash">
        <div className={cx('view', `view-${dir}`)} key={key} data-view={key} onAnimationEnd={(e) => { if (e.target === e.currentTarget) e.currentTarget.classList.remove('view-fwd', 'view-back'); }}>
          <ErrorBoundary resetKey={key}>
            <Suspense fallback={<PageLoader />}><Page /></Suspense>
          </ErrorBoundary>
        </div>
        {loc.page === 'tab' && !loc.sub && <FirstOpen key={`first-${key}`} id={key} />}
        <TabBar tab={tab} go={goTab} flags={flags} count={unread + supportUnread(support)} brand={cfg.brandName} user={user} />
      </div>
    </DashContext.Provider>
  );
}
