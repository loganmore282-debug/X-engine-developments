// The app shell: header, the current screen (visitor pages or the signed-in dashboard), footer, and the always-on helpers
// (top progress bar, offline banner, toasts, live line, idle sign-out). Server data comes through the query cache (core/query), so a reload paints at once.
import { Suspense, useCallback, useEffect, useState } from 'react';
import { api, getToken, hasToken, setToken, useHasToken } from './core/api';
import { startIdle } from './core/idle';
import { onLive, startLive, stopLive, useLive } from './core/live';
import { clearUserCache, setCachedUser, setQueryData, useQuery } from './core/query';
import { Logo } from './components/Logo';
import { Footer } from './components/Footer';
import { Icon } from './components/Icon';
import { LanguagePicker } from './components/LanguagePicker';
import { OfflineBanner } from './components/OfflineBanner';
import { PageSkeleton } from './components/Skeleton';
import { ToastHost } from './components/Toast';
import { TopProgress } from './components/TopProgress';
import { useMedia } from './components/ui';
import { reducedMotion } from './core/util';
import { useTheme } from './core/theme';
import { initI18n, useT } from './core/i18n';
import { Bell } from './features/notifications/Bell';
import { startNotices } from './features/notifications/notify';
import { startSupport } from './features/support/supportStore';
import { AuthCard, Dashboard, Landing } from './pages/registry';
import type { AuthMode, Config, Plan, Symbol, User } from './core/types';

const routeOf = (): AuthMode | null => (location.hash === '#/signup' ? 'up' : location.hash === '#/signin' ? 'in' : null);
const FALLBACK: Config = { brandName: 'Pip Pilot', paymentsEnabled: false, signupsOpen: true, cryptoAssets: [], support: { phone: '', whatsapp: '', email: '', hours: '' } };
const IDLE_MESSAGE = 'You were signed out after 60 minutes idle.';
const ME = 'me';

export default function App() {
  const t = useT(); const signedToken = useHasToken();
  const [route, setRoute] = useState<AuthMode | null>(routeOf); const [flash, setFlash] = useState('');
  const [slow, setSlow] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setSlow(true), 4000); return () => window.clearTimeout(id); }, []);

  // Site data. Public answers are kept between visits for everyone, so the landing page and the sign-in screen paint at once too.
  // A busy server (429) or a failed answer never blocks the app: the built-in defaults are used until the real answer arrives (it is retried by itself).
  const pub = { scope: 'public' as const, staleMs: 5 * 60 * 1000 };
  const cfgQ = useQuery<{ config: Config }>('config', () => api('/config', undefined, false, false, { retries: 1 }), pub);
  const plansQ = useQuery<{ plans: Plan[] }>('plans', () => api('/plans', undefined, false), pub);
  const symbolsQ = useQuery<{ symbols: Symbol[] }>('symbols', () => api('/symbols', undefined, false), { ...pub, staleMs: 30 * 60 * 1000 });
  const cfg: Config | null = cfgQ.data ? cfgQ.data.config : cfgQ.error ? FALLBACK : null;
  const plans = plansQ.data?.plans ?? []; const symbols = symbolsQ.data?.symbols ?? [];
  const i18nKey = cfgQ.data ? JSON.stringify(cfgQ.data.config.i18n || null) : cfgQ.error ? 'off' : '';
  useEffect(() => { if (i18nKey) initI18n(cfgQ.data ? cfgQ.data.config.i18n : null); }, [i18nKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cfg) document.title = `${cfg.brandName} | Automated forex bot for MT5`; }, [cfg?.brandName]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Who is signed in. The last answer is kept on this device, so a returning person sees their dashboard while the server confirms it.
  // Only a refused token (401) ends the session; a slow or busy server must not sign anyone out, and never shows the landing page to a signed-in user.
  const meQ = useQuery<{ user: User }>(ME, () => api('/me'), { enabled: signedToken, staleMs: 60 * 1000, retryMs: [2000, 5000, 10000, 20000, 30000] });
  const user: User | null = signedToken && meQ.data ? meQ.data.user : null;
  const userId = user?.id || null;
  useEffect(() => { if (userId) setCachedUser(userId); }, [userId]);
  const setUser = useCallback((u: User) => { setQueryData<{ user: User }>(ME, { user: u }); }, []);

  useEffect(() => {
    const onHash = () => setRoute(routeOf());
    window.addEventListener('hashchange', onHash); window.addEventListener('popstate', onHash);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('popstate', onHash); };
  }, []);
  const toRoute = useCallback((m: AuthMode | null) => {
    if (m) { location.hash = m === 'up' ? '#/signup' : '#/signin'; } else { history.pushState(null, '', location.pathname + location.search); setRoute(null); }
    window.scrollTo({ top: 0 });
  }, []);
  // The session is over (expired, signed out elsewhere, idle): forget the token, every saved per-user answer, and the live line.
  const endSession = useCallback((message: string) => { stopLive(); setToken(null); clearUserCache(); setFlash(message); toRoute('in'); }, [toRoute]);
  useEffect(() => {
    const onExpired = (e: Event) => endSession((e as CustomEvent<string>).detail || 'Please sign in again.');
    window.addEventListener('tb:expired', onExpired);
    return () => window.removeEventListener('tb:expired', onExpired);
  }, [endSession]);

  // The live line: open while signed in, closed on sign-out. The server tells us at once about plan changes and sign-outs.
  useEffect(() => {
    if (!userId) { stopLive(); return; }
    startLive(getToken);
    const offs = [startNotices(), startSupport(),
      onLive('subscription', (d) => setQueryData<{ user: User }>(ME, (m) => (m ? { user: { ...m.user, subscribed: d && d.removed ? false : d && typeof d.subscribed === 'boolean' ? d.subscribed : m.user.subscribed, subscriptionUntil: d && d.removed ? null : d && d.until ? d.until : m.user.subscriptionUntil } } : (m as unknown as { user: User })))),
      onLive('signed_out', (d) => endSession((d && d.message) || 'You were signed out. Please sign in again.')),
    ];
    return () => { offs.forEach((f) => f()); };
  }, [userId, endSession]);
  // 60 minutes without touching the screen: signed out (after a warning). A waiting payment holds this off (see core/idle).
  useEffect(() => {
    if (!userId) return;
    return startIdle({ onExpire: () => { api('/auth/logout', {}).catch(() => {}); endSession(IDLE_MESSAGE); }, texts: () => ({ warn: t('You will be signed out in 2 minutes because you have been idle.'), stay: t('Stay signed in') }) });   // translated only when the warning really shows
  }, [userId, endSession]);   // eslint-disable-line react-hooks/exhaustive-deps

  const live = useLive();
  const th = useTheme(); const desktop = useMedia('(min-width: 1024px)');
  const go = useCallback((id: string) => {
    const scroll = () => document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    if (routeOf()) { toRoute(null); window.setTimeout(scroll, 60); } else scroll();
  }, [toRoute]);
  function logout() { stopLive(); api('/auth/logout', {}).catch(() => {}); setToken(null); clearUserCache(); setFlash(''); toRoute(null); }
  function signedIn(u: User) { setCachedUser(u.id); setQueryData<{ user: User }>(ME, { user: u }); setFlash(''); history.replaceState(null, '', location.pathname + location.search); setRoute(null); window.scrollTo({ top: 0 }); }

  const helpers = <><TopProgress /><div className="sys-stack"><OfflineBanner signedIn={!!user} /><ToastHost /></div></>;
  if (!cfg || (hasToken() && !user && !meQ.error)) {
    return <>{helpers}<div className="splash" role="status" aria-label="Loading"><Logo name="" size={48} />{slow && <p className="splash-note">Still loading. Your connection looks slow, so this can take a moment.</p>}</div></>;
  }
  // A token is saved but the server could not be asked (busy, offline): never the landing page. Say so, keep trying, and offer a way out.
  if (signedToken && !user) {
    return (
      <>{helpers}
        <div className="splash" role="status">
          <Logo name="" size={48} />
          <p className="splash-note">{t('We could not reach your account just now. We are trying again.')}</p>
          <div className="row-actions"><button className="btn primary" onClick={() => { meQ.refetch(); }}><Icon name="refresh" size={16} />{t('Try again')}</button><button className="btn ghost" onClick={logout}>{t('Log out')}</button></div>
        </div>
      </>
    );
  }
  const visitor = !user; const onLanding = visitor && !route;
  return (
    <div className={`app${user ? ' has-tabs' : ''}`}>
      {helpers}
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="top">
        <div className="wrap top-in">
          <button className="brand-btn" onClick={() => toRoute(null)} aria-label={`${cfg.brandName}, home`}><Logo name={cfg.brandName} /></button>
          {onLanding && (
            <nav className="top-links" aria-label="Sections">
              <a href="#how" onClick={(e) => { e.preventDefault(); go('how'); }}>How it works</a>
              <a href="#safety" onClick={(e) => { e.preventDefault(); go('safety'); }}>Safety</a>
              <a href="#pricing" onClick={(e) => { e.preventDefault(); go('pricing'); }}>Price</a>
              <a href="#faq" onClick={(e) => { e.preventDefault(); go('faq'); }}>Questions</a>
            </nav>
          )}
          <div className="top-actions">
            <button type="button" className="theme-btn" aria-label={th.theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'} title={th.theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); th.set(th.theme === 'dark' ? 'light' : 'dark', { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}><Icon name={th.theme === 'dark' ? 'sun' : 'moon'} size={20} /></button>
            {user ? <><LanguagePicker /><Bell /><span className={`live-dot ${live ? 'on' : 'off'}`} role="status" aria-label={live ? 'Live updates: connected' : 'Live updates: reconnecting'} title={live ? 'Live updates: connected' : 'Reconnecting…'}><i aria-hidden="true" /><em aria-hidden="true">{live ? 'Live' : 'Offline'}</em></span><span className="who">{user.name.split(' ')[0]}</span>{desktop && <button className="btn ghost sm" onClick={logout}>{t('Log out')}</button>}</>
              : <><button className="btn ghost sm" onClick={() => toRoute('in')}>Sign in</button><button className="btn primary sm" onClick={() => toRoute('up')}><span className="long">Create account</span><span className="short">Sign up</span></button></>}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap">
        {user ? <Suspense fallback={<PageSkeleton kind="home" />}><Dashboard cfg={cfg} user={user} setUser={setUser} plans={plans} symbols={symbols} onLogout={logout} /></Suspense>
          : <Suspense fallback={<PageSkeleton kind="landing" />}>
            {route ? <AuthCard mode={route} setMode={(m) => toRoute(m)} cfg={cfg} plans={plans} flash={flash} onDone={signedIn} />
              : <Landing cfg={cfg} plans={plans} symbols={symbols} onStart={(m) => toRoute(m)} />}
          </Suspense>}
      </main>
      <Footer cfg={cfg} visitor={visitor} go={go} onAuth={(m) => toRoute(m)} />
    </div>
  );
}
