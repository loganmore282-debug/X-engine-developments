import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken, hasToken, setToken } from './api';
import { onLive, startLive, stopLive, useLive } from './live';
import { Logo } from './components/Logo';
import { Landing } from './Landing';
import { AuthCard } from './Auth';
import { Dashboard } from './Dashboard';
import { Footer } from './Footer';
import { reducedMotion } from './util';
import { Icon } from './components/Icon';
import { useTheme } from './theme';
import { initI18n, LanguagePicker, useT } from './i18n';
import { Bell } from './Notifications';
import { refreshNotices, startNotices } from './notify';
import { refreshSupport, startSupport } from './supportStore';
import { useMedia } from './ui';
import type { AuthMode, Config, Plan, Symbol, User } from './types';

const routeOf = (): AuthMode | null => (location.hash === '#/signup' ? 'up' : location.hash === '#/signin' ? 'in' : null);
const FALLBACK: Config = { brandName: 'Pip Pilot', paymentsEnabled: false, signupsOpen: true, cryptoAssets: [], support: { phone: '', whatsapp: '', email: '', hours: '' } };

export default function App() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]); const [symbols, setSymbols] = useState<Symbol[]>([]);
  const [user, setUser] = useState<User | null>(null); const [ready, setReady] = useState(!hasToken());
  const [route, setRoute] = useState<AuthMode | null>(routeOf); const [flash, setFlash] = useState('');
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setSlow(true), 4000); return () => window.clearTimeout(t); }, []);

  useEffect(() => {
    api<{ config: Config }>('/config', undefined, false).then((r) => { setCfg(r.config); initI18n(r.config.i18n); document.title = `${r.config.brandName} | Automated forex bot for MT5`; }).catch(() => { initI18n(null); setCfg(FALLBACK); });
    api<{ plans: Plan[] }>('/plans', undefined, false).then((r) => setPlans(r.plans)).catch(() => {});
    api<{ symbols: Symbol[] }>('/symbols', undefined, false).then((r) => setSymbols(r.symbols)).catch(() => {});
    if (hasToken()) api<{ user: User }>('/me').then((r) => setUser(r.user)).catch((e) => { if (e && e.status === 401) setToken(null); }).finally(() => setReady(true));   // only a refused token ends the session; a slow or busy server must not sign anyone out
  }, []);
  useEffect(() => {
    const onHash = () => setRoute(routeOf());
    window.addEventListener('hashchange', onHash); window.addEventListener('popstate', onHash);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('popstate', onHash); };
  }, []);
  const toRoute = useCallback((m: AuthMode | null) => {
    if (m) { location.hash = m === 'up' ? '#/signup' : '#/signin'; } else { history.pushState(null, '', location.pathname + location.search); setRoute(null); }
    window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    const onExpired = (e: Event) => { setToken(null); setUser(null); setFlash((e as CustomEvent<string>).detail || 'Please sign in again.'); toRoute('in'); };
    window.addEventListener('tb:expired', onExpired);
    return () => window.removeEventListener('tb:expired', onExpired);
  }, [toRoute]);

  // The live line: open while signed in, closed on sign-out. The server tells us at once about plan changes and sign-outs.
  const userId = user?.id || null;
  useEffect(() => {
    if (!userId) { stopLive(); return; }
    startLive(getToken);
    const offs = [startNotices(), startSupport(),
      onLive('subscription', (d) => setUser((u) => (u ? { ...u, subscribed: d && d.removed ? false : d && typeof d.subscribed === 'boolean' ? d.subscribed : u.subscribed, subscriptionUntil: d && d.removed ? null : d && d.until ? d.until : u.subscriptionUntil } : u))),
      onLive('signed_out', (d) => { setToken(null); setUser(null); setFlash((d && d.message) || 'You were signed out. Please sign in again.'); toRoute('in'); }),
    ];
    return () => { offs.forEach((f) => f()); };
  }, [userId, toRoute]);
  const live = useLive();
  const th = useTheme(); const t = useT(); const desktop = useMedia('(min-width: 1024px)');
  // After the live line comes back, anything that happened while it was down is read again (the bell and the support chat).
  const dropped = useRef(false);
  useEffect(() => { if (!userId) { dropped.current = false; return; } if (!live) { dropped.current = true; return; } if (dropped.current) { dropped.current = false; refreshNotices(); refreshSupport(); } }, [live, userId]);

  const go = useCallback((id: string) => {
    const scroll = () => document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    if (routeOf()) { toRoute(null); window.setTimeout(scroll, 60); } else scroll();
  }, [toRoute]);
  function logout() { stopLive(); api('/auth/logout', {}).catch(() => {}); setToken(null); setUser(null); setFlash(''); toRoute(null); }
  function signedIn(u: User) { setUser(u); setFlash(''); history.replaceState(null, '', location.pathname + location.search); setRoute(null); window.scrollTo({ top: 0 }); }

  if (!cfg || !ready) return <div className="splash" role="status" aria-label="Loading"><Logo name="" size={48} />{slow && <p className="splash-note">Still loading. Your connection looks slow, so this can take a moment.</p>}</div>;
  const visitor = !user; const onLanding = visitor && !route;
  return (
    <div className={`app${user ? ' has-tabs' : ''}`}>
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
        {user ? <Dashboard cfg={cfg} user={user} setUser={setUser} plans={plans} symbols={symbols} onLogout={logout} />
          : route ? <AuthCard mode={route} setMode={(m) => toRoute(m)} cfg={cfg} plans={plans} flash={flash} onDone={signedIn} />
            : <Landing cfg={cfg} plans={plans} symbols={symbols} onStart={(m) => toRoute(m)} />}
      </main>
      <Footer cfg={cfg} visitor={visitor} go={go} onAuth={(m) => toRoute(m)} />
    </div>
  );
}
