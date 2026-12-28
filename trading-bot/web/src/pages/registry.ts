// Every page is its own downloadable chunk. This is the one list of them: React.lazy uses it to draw a page, and prefetch() uses it to
// download a page's code a moment BEFORE it is needed (finger down on a tab, pointer over it, or idle time after the first paint).
import { lazy } from 'react';

export const loaders = {
  auth: () => import('./Auth'),
  dashboard: () => import('../features/dashboard/Dashboard'),
  home: () => import('./Home'),
  bot: () => import('./Bot'),
  charts: () => import('./Charts'),
  mt5: () => import('./Mt5'),
  history: () => import('./History'),
  me: () => import('./Profile'),
  notifications: () => import('./Notifications'),
  plan: () => import('./Plan'),
  security: () => import('./Security'),
  support: () => import('./Support'),
  legal: () => import('./Legal'),
  about: () => import('./About'),
} as const;
export type PageKey = keyof typeof loaders;

const started = new Set<PageKey>();
export function prefetch(k: PageKey) {
  if (started.has(k)) return; started.add(k);
  loaders[k]().catch(() => { started.delete(k); });   // a failed download is simply tried again when the page is really needed
}
// After the first paint, fetch the other tabs while the browser is idle, so the first tap on them is instant.
export function prefetchTabsWhenIdle() {
  const run = () => (['home', 'charts', 'bot', 'history', 'me', 'mt5'] as const).forEach((k, i) => window.setTimeout(() => prefetch(k), i * 250));
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  ric ? ric(run, { timeout: 4000 }) : window.setTimeout(run, 2000);
}

export const AuthCard = lazy(() => loaders.auth().then((m) => ({ default: m.AuthCard })));
export const LegalPage = lazy(() => loaders.legal().then((m) => ({ default: m.LegalPage })));
export const AboutPage = lazy(() => loaders.about().then((m) => ({ default: m.AboutPage })));
export const Dashboard = lazy(() => loaders.dashboard().then((m) => ({ default: m.Dashboard })));
export const Pages = {
  home: lazy(loaders.home), bot: lazy(loaders.bot), charts: lazy(loaders.charts), mt5: lazy(loaders.mt5), history: lazy(loaders.history), me: lazy(loaders.me),
  notifications: lazy(loaders.notifications), plan: lazy(loaders.plan), security: lazy(loaders.security), support: lazy(loaders.support), legal: lazy(loaders.legal), about: lazy(loaders.about),
};
